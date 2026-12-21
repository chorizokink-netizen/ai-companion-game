#!/usr/bin/env python3
"""Compare archived source with candidate in display order; report all frame pairs.

Uses FFmpeg/ffprobe, NumPy and Pillow. No face generation, model weights, or network.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import itertools
import io
import json
import math
import subprocess as sp
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROIS = {
    # Conservative fixed boxes, calibrated on 240x427 source images; these are
    # lower-face analysis regions, not teeth segmentation masks.
    "marko-1": (88, 130, 161, 197),
    "marko-2": (87, 130, 159, 197),
    "marko-3": (86, 126, 158, 194),
    "mira-1": (88, 131, 160, 194),
    "mira-2": (88, 126, 161, 189),
    "mira-3": (84, 125, 160, 188),
}
PRETTY = {"marko-1": "Марко 1", "marko-2": "Марко 2", "marko-3": "Марко 3",
          "mira-1": "Міра 1", "mira-2": "Міра 2", "mira-3": "Міра 3"}
BG, FG, MUTED = "#191d24", "#f7f6f1", "#afb9c8"
FRAME_COLUMNS = [
    "frame", "pts_s", "mouth_mae_luma", "outside_mae_luma", "outside_pct_delta_gt12",
    "skin_ring_mae_luma", "skin_ring_pct_delta_gt10", "mouth_luma_delta",
    "mouth_edge_rms_before", "mouth_edge_rms_after", "mouth_edge_to_skin_before",
    "mouth_edge_to_skin_after", "mouth_dark_delta_pp", "mouth_bright_delta_pp",
    "mouth_residual_flicker", "skin_residual_flicker", "inner_edge_rms_before",
    "inner_edge_rms_after", "inner_dark_delta_pp", "inner_bright_delta_pp",
    "new_strong_mouth_edges_pct", "outside_tracked_lips_pct_delta_gt12",
    "outside_rgb_channel_mae", "mouth_color_chroma_change",
]

@dataclass(frozen=True)
class Media:
    portrait: str
    phrase: str
    state: bool
    before: Path
    after: Path
    before_row: dict
    after_row: dict
    lip_shapes: Path | None
    filmstrips: Path | None = None

def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def cmd(*args):
    return sp.check_output(args)

def probe(path):
    j = json.loads(cmd(
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_frames", "-show_streams",
        "-show_entries",
        "stream=width,height,time_base,duration_ts,sample_aspect_ratio,pix_fmt,color_range,color_space,color_transfer,color_primaries:frame=best_effort_timestamp,pkt_duration,duration",
        "-of", "json", str(path),
    ))
    if len(j["streams"]) != 1 or not j.get("frames"):
        raise ValueError(f"{path}: missing video frames")
    s = j["streams"][0]
    time_base = Fraction(s["time_base"])
    times = [int(f["best_effort_timestamp"]) * time_base for f in j["frames"]]
    if times != sorted(set(times)):
        raise ValueError(f"{path}: nonmonotone/duplicate frame PTS")
    duration = int(s["duration_ts"]) * time_base if "duration_ts" in s else None
    packet_durations = [int(f.get("duration", f.get("pkt_duration", 0))) * time_base for f in j["frames"]]
    return s, times, duration, packet_durations

def decoder(path):
    return sp.Popen([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-threads", "1",
        "-i", str(path), "-map", "0:v:0", "-an", "-sn", "-dn", "-fps_mode", "passthrough",
        "-threads", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ], stdout=sp.PIPE, stderr=sp.PIPE)

def pair_frames(media, size, nframes, same):
    w, h = size
    nbytes = w * h * 3
    a = decoder(media.before)
    b = None if same else decoder(media.after)
    procs = [a] if b is None else [a, b]
    try:
        for i in range(nframes):
            da = a.stdout.read(nbytes)
            db = da if same else b.stdout.read(nbytes)
            if len(da) != nbytes or len(db) != nbytes:
                raise ValueError(f"short decoded stream at frame {i}")
            yield np.frombuffer(da, dtype=np.uint8).reshape((h, w, 3)), np.frombuffer(db, dtype=np.uint8).reshape((h, w, 3))
        for p in procs:
            if p.stdout.read(1):
                raise ValueError("more decoded frames than probed timestamps")
            err = p.stderr.read().decode()
            if p.wait() or err:
                raise RuntimeError(f"FFmpeg did not decode cleanly: {err}")
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
            p.communicate()

def gray(rgb):
    rgb = rgb.astype(np.float32)
    return 0.2126*rgb[:,:,0] + 0.7152*rgb[:,:,1] + 0.0722*rgb[:,:,2]

def edge(a):
    # Unitless luminance high-pass in code values; a diagnostic, not clinical or perceptual validation.
    return np.abs(4*a[1:-1,1:-1] - a[:-2,1:-1] - a[2:,1:-1] - a[1:-1,:-2] - a[1:-1,2:]) * 0.25

def rms(a):
    return float(np.sqrt(np.mean(np.square(a)))) if a.size else None

def avg(a):
    return float(np.mean(a)) if a.size else None

def fraction(a):
    return 100 * avg(a) if a.size else None

def snap(rgb, box, k):
    x0,y0,x1,y1=box
    a = Image.fromarray(rgb)
    mouth = a.crop((x0,y0,x1,y1))
    # No enhancer on review crops: identical Lanczos scale for both sides.
    mouth.thumbnail((154, 118), Image.Resampling.LANCZOS)
    if mouth.width < 154 and mouth.height < 118:
        scale = min(154/mouth.width, 118/mouth.height)
        mouth = mouth.resize((round(mouth.width*scale),round(mouth.height*scale)), Image.Resampling.LANCZOS)
    a.thumbnail((80, 148),Image.Resampling.LANCZOS)
    return a, mouth

def lm_mask(shape, shape_row, key, zbox):
    if not shape_row or not shape_row.get(key):
        return None
    x0,y0,_,_=zbox
    im = Image.new("1", (shape[1],shape[0]), 0)
    ImageDraw.Draw(im).polygon([(float(x)-x0,float(y)-y0) for x,y in shape_row[key]], fill=1)
    mask=np.array(im,dtype=bool)
    return mask if mask.sum()>=15 else None

def read_shapes(path, pts):
    n=len(pts)
    if path is None:
        return [None] * n
    doc=json.loads(path.read_text())
    rows = doc["frames"] if isinstance(doc,dict) else doc
    if len(rows) != n:
        raise ValueError(f"{path}: {len(rows)} polygon rows != {n} probed frames")
    for idx, row in enumerate(rows):
        if row and row.get("frame",row.get("i")) not in (None,idx):
            raise ValueError(f"{path}: out-of-order polygon row {idx}")
        if row and row.get("tMs") is not None and abs(float(row["tMs"])-float(1000*pts[idx]))>1.0:
            raise ValueError(f"{path}: polygon PTS differs at row {idx}")
    return rows

class Filmstrips:
    """Optional A/B visual-review apertures for every URL-relevant frame."""
    columns=4
    per_page=20
    cell_w=238
    cell_h=128

    def __init__(self,out,info,pts,rect):
        self.out=out
        self.title=info
        self.pts=pts
        self.rect=rect
        self.count=len(pts)
        self.pages=[]
        self.page=None
        self.font=ImageFont.truetype("DejaVuSans.ttf",13)
        self.large=ImageFont.truetype("DejaVuSans-Bold.ttf",20)

    def push(self,idx,a,b):
        mod=idx%self.per_page
        if mod==0:
            rest=min(self.per_page,self.count-idx)
            self.page=Image.new("RGB",(self.columns*self.cell_w+32,66+math.ceil(rest/self.columns)*self.cell_h),BG)
            self.d=ImageDraw.Draw(self.page)
            self.d.text((14,8),self.title,fill=FG,font=self.large)
            self.d.text((14,37),"Ліворуч ДО / праворуч ПІСЛЯ  •  Усі кадри по порядку, без пропусків",fill=MUTED,font=self.font)
        x=14+(mod%self.columns)*self.cell_w
        y=65+(mod//self.columns)*self.cell_h
        self.d.text((x+4,y),f"#{idx:03d}  ·  {float(self.pts[idx]):.3f} с",fill=MUTED,font=self.font)
        for k,rgb in enumerate((a,b)):
            view=Image.fromarray(rgb).crop(self.rect)
            ratio=min(114/view.width,95/view.height)
            view=view.resize((round(view.width*ratio),round(view.height*ratio)),Image.Resampling.LANCZOS)
            self.page.paste(view,(x+k*115+(114-view.width)//2,y+22))
        if mod==self.per_page-1 or idx==self.count-1:
            self.out.mkdir(parents=True,exist_ok=True)
            page_no=idx//self.per_page+1
            name=f"frames-{page_no:02d}.webp"
            self.page.save(self.out/name,format="WEBP",quality=90,method=4)
            self.pages.append(name)
            self.page=None

def compare(media):
    label = f"{media.portrait}/{('state-' if media.state else '') + media.phrase}"
    sha0, sha1 = digest(media.before), digest(media.after)
    for expected, observed in [(media.before_row, sha0), (media.after_row, sha1)]:
        if expected.get("sha256") != observed:
            raise ValueError(f"{label}: manifest hash does not match actual MP4")
    same = sha0 == sha1
    s0, t0, d0, frame_durations0 = probe(media.before)
    s1, t1, d1, frame_durations1 = (s0,t0,d0,frame_durations0) if same else probe(media.after)
    if (t0, d0, frame_durations0) != (t1, d1, frame_durations1):
        raise ValueError(f"{label}: frame presentation timeline or duration differs")
    w, h = s0["width"], s0["height"]
    if (w, h) != (s1["width"], s1["height"]):
        raise ValueError(f"{label}: frame dimensions differ")
    meta_keys = ["sample_aspect_ratio","pix_fmt","color_range","color_space","color_transfer","color_primaries"]
    meta_delta = {k:[s0.get(k),s1.get(k)] for k in meta_keys if s0.get(k)!=s1.get(k)}
    a0 = media.before.with_suffix(".m4a")
    a1 = media.after.with_suffix(".m4a")
    aud = None
    audio_streams = [
        json.loads(cmd("ffprobe","-v","error","-select_streams","a","-show_entries",
                       "stream=index","-of","json",str(p)))["streams"]
        for p in ([media.before] if same else [media.before,media.after])
    ]
    if any(audio_streams):
        raise ValueError(f"{label}: unexpected embedded audio; expect split-sidecar layout")
    if a0.exists() or a1.exists():
        if not (a0.exists() and a1.exists()):
            raise ValueError(f"{label}: missing matching AAC sidecar")
        aud = digest(a0)
        if aud != digest(a1):
            raise ValueError(f"{label}: AAC bytes differ")
        for r in (media.before_row, media.after_row):
            if r.get("audio",{}).get("sha256", aud) != aud:
                raise ValueError(f"{label}: AAC manifest hash differs")
    if media.state and aud:
        raise ValueError(f"{label}: silent state unexpectedly has AAC")
    if not media.state and not aud and media.before_row.get("voiced"):
        raise ValueError(f"{label}: voiced clip is missing AAC")
    box=tuple(round(v*w/240) for v in ROIS[media.portrait])
    x0,y0,x1,y1=box
    collar=tuple(round(v*w/240) for v in (13,13,13,11))
    zx0,zy0,zx1,zy1=x0-collar[0],y0-collar[1],x1+collar[2],y1+collar[3]
    zbox=(zx0,zy0,zx1,zy1)
    mouth=np.zeros((zy1-zy0,zx1-zx0), dtype=bool)
    mouth[y0-zy0:y1-zy0,x0-zx0:x1-zx0]=True
    # The collar includes cheek/chin/nose, not just classified skin.
    ring=~mouth
    mouth_core=mouth[1:-1,1:-1]
    ring_core=ring[1:-1,1:-1]
    # Compute full image preservation with pixel-wise luma and RGB channel mean;
    # dynamic subset explicit in exact mouth polygon manifest if supplied.
    shape_rows=read_shapes(media.lip_shapes,t0)
    n=len(t0)
    rows=[]
    snaps={}
    target={round(p*(n-1)) for p in (.2,.5,.8)}
    worst_value=-1
    worst_i=None
    prev=np.zeros(mouth.shape,dtype=np.float32)
    strips=None
    if media.filmstrips and (not same or (media.state and media.phrase=="listen")):
        strips=Filmstrips(media.filmstrips/media.portrait/(("state-" if media.state else "")+media.phrase),
                          f"{PRETTY[media.portrait]}: {media.phrase}",t0,box)
    for i, (a,b) in enumerate(pair_frames(media,(w,h),n,same)):
        if strips: strips.push(i,a,b)
        z0=gray(a[zy0:zy1,zx0:zx1])
        z1=z0 if same else gray(b[zy0:zy1,zx0:zx1])
        change=z1-z0
        delta=np.abs(change)
        residual=np.abs(change-prev)
        if i==0: residual[:]=0
        if same:
            scratch_out_mae = 0.0
            scratch_out_pct = 0.0
            scratch_out_rgb = 0.0
        else:
            outside_n=w*h-int(mouth.sum())
            fd=np.abs(gray(b)-gray(a))
            fd[y0:y1,x0:x1]=0
            scratch_out_mae=float(fd.sum()/outside_n)
            scratch_out_pct=100*float(np.count_nonzero(fd>12)/outside_n)
            fd_rgb=np.abs(b.astype(np.int16)-a.astype(np.int16))
            fd_rgb[y0:y1,x0:x1,:]=0
            scratch_out_rgb=float(fd_rgb.sum()/(3*outside_n))
        ed0=edge(z0)
        ed1=ed0 if same else edge(z1)
        m_before,m_after=rms(ed0[mouth_core]),rms(ed1[mouth_core])
        s_before,s_after=rms(ed0[ring_core]),rms(ed1[ring_core])
        outer = lm_mask(z0.shape,shape_rows[i],"outer",zbox)
        inner = lm_mask(z0.shape,shape_rows[i],"inner",zbox)
        innerstats = [None]*4
        if inner is not None and inner[1:-1,1:-1].sum()>=15:
            im = inner[1:-1,1:-1]
            innerstats=[rms(ed0[im]),rms(ed1[im]),fraction(z1[inner]<16)-fraction(z0[inner]<16),
                        fraction(z1[inner]>245)-fraction(z0[inner]>245)]
        novel = fraction((ed0[mouth_core] < 2) & (ed1[mouth_core] > 9))
        duv = (b[zy0:zy1,zx0:zx1].astype(np.int16)-a[zy0:zy1,zx0:zx1].astype(np.int16))
        chroma_change = avg(abs(duv[:,:,0][mouth]-duv[:,:,1][mouth])+abs(duv[:,:,2][mouth]-duv[:,:,1][mouth]))/2
        outer_drift = fraction(delta[~outer]>12) if outer is not None else None
        r=[
           i, float(t0[i]), avg(delta[mouth]), scratch_out_mae, scratch_out_pct,
           avg(delta[ring]), fraction(delta[ring]>10), avg(change[mouth]),
           m_before,m_after,m_before/max(s_before,.01), m_after/max(s_after,.01),
           fraction(z1[mouth]<16)-fraction(z0[mouth]<16),
           fraction(z1[mouth]>245)-fraction(z0[mouth]>245),
           avg(residual[mouth]), avg(residual[ring]), *innerstats,
           novel, outer_drift, scratch_out_rgb, chroma_change,
        ]
        rows.append(r)
        # Relative ranking; the selected worst exemplar is not a pass/fail predictor.
        rank=6*r[4]+r[5]+0.5*r[6]+1.5*r[14]+3*r[15]+abs(r[7])+0.75*abs(r[12]+r[13])
        if i in target:
            snaps[i]=(snap(a,box,i),snap(b,box,i))
        if rank>worst_value:
            if worst_i is not None and worst_i not in target: snaps.pop(worst_i,None)
            worst_i=i
            worst_value=rank
            snaps[i]=(snap(a,box,i),snap(b,box,i))
        prev=change
    stats={}
    for col,name in enumerate(FRAME_COLUMNS[2:],2):
        vec=[r[col] for r in rows if r[col] is not None]
        if vec:
            stats[name]={"median":round(float(np.median(vec)),5),
                         "p95":round(float(np.quantile(vec,.95)),5),
                         "max":round(float(max(vec)),5),
                         "min":round(float(min(vec)),5)}
    comments=[]
    if meta_delta: comments.append("metadata")
    if stats['outside_pct_delta_gt12']['p95']>.65: comments.append("outside_scope")
    if stats['skin_ring_mae_luma']['p95']>4: comments.append("lower_face_tone")
    if max(stats['mouth_bright_delta_pp']['max'],-stats['mouth_dark_delta_pp']['min'])>2.5:
        comments.append("local_clipping_or_shadow_loss")
    if stats['new_strong_mouth_edges_pct']['p95']>2.2:
        comments.append("new_strong_mouth_edges_not_present_at_same_coordinates")
    if stats['mouth_residual_flicker']['p95']>3.5: comments.append("temporal_mouth_residual")
    if stats['skin_residual_flicker']['p95']>1.5: comments.append("temporal_skin_residual")
    ratio_before=stats['mouth_edge_to_skin_before']['median']
    ratio_after=stats['mouth_edge_to_skin_after']['median']
    if ratio_after > max(1.30 * ratio_before,ratio_before+.25): comments.append("mouth_edge_gain_vs_skin")
    if ratio_after < min(.80 * ratio_before,ratio_before-.15): comments.append("mouth_edge_drop_vs_skin")
    picks=sorted(snaps)
    info={
        "portrait":media.portrait,"clip":media.phrase,"kind":"silent" if media.state else "speaking",
        "frames":n,"size":[w,h],"before_sha256":sha0,"after_sha256":sha1,"same_video_bytes":same,
        "audio_sidecar_sha256":aud,"duration_s":float(d0) if d0 is not None else None,
        "first_pts_s":float(t0[0]),"last_pts_s":float(t0[-1]),"metadata_differences":meta_delta,
        "fixed_mouth_rect_px":[x0,y0,x1,y1],"numeric_flags_review_required":comments,
        "frames_with_inner_polygons":sum(r[16] is not None for r in rows),
        "sheet_frame_indexes":picks,"sheet_frame_pts_s":[float(t0[j]) for j in picks],
        "highest_residual_frame_index":worst_i,"frame_metric_summaries":stats,
        "optional_all_frame_strip_pages":strips.pages if strips else [],
    }
    return info, rows, snaps

def resolve_masks(root, portrait, item):
    if root is None:
        return None
    f=root/portrait/(item+".json")
    return f if f.exists() else None

def manifest(root, portrait):
    doc=json.loads((root/portrait/"manifest.json").read_text())
    if doc.get("portraitId")!=portrait:
        raise ValueError(f"incorrect portrait in {root/portrait}")
    return doc

def iter_media(before, after, *, all_speech, mask_root, states_before, states_after, filmstrips):
    for portrait in sorted(ROIS):
        x,y=manifest(before,portrait),manifest(after,portrait)
        px={r["id"]:r for r in x["phrases"]}; py={r["id"]:r for r in y["phrases"]}
        sb,sa=states_before or before,states_after or after
        sx=(manifest(sb,portrait) if states_before else x)["assets"]
        sy=(manifest(sa,portrait) if states_after else y)["assets"]
        if px.keys()!=py.keys() or sx.keys()!=sy.keys():
            raise ValueError(f"{portrait}: manifest membership changed")
        voiced_changed=[k for k in sorted(px) if px[k]["sha256"]!=py[k]["sha256"]]
        voiced_keep=set(px) if all_speech else set(voiced_changed)
        # Even if this face needs no edit, show a representative speaking control.
        if not voiced_keep:
            voiced_keep.add(next(k for k in sorted(px) if k.startswith("rich-")))
        for state, keys, a, b in [(False, sorted(voiced_keep),px,py),(True,sorted(sx),sx,sy)]:
            for k in keys:
                if Path(a[k]["file"]).name!=a[k]["file"] or Path(b[k]["file"]).name!=b[k]["file"]:
                    raise ValueError("unexpected nested manifest path")
                f0=(sb if state else before)/portrait/a[k]["file"]
                f1=(sa if state else after)/portrait/b[k]["file"]
                yield Media(portrait,k,state,f0,f1,a[k],b[k],resolve_masks(mask_root,portrait,k),filmstrips)

def draw_sheet(portrait, row_infos, output):
    normal=ImageFont.truetype("DejaVuSans.ttf",15)
    small=ImageFont.truetype("DejaVuSans.ttf",12)
    header=ImageFont.truetype("DejaVuSans-Bold.ttf",25)
    titlefont=ImageFont.truetype("DejaVuSans-Bold.ttf",16)
    widest=max(len(r[2]) for r in row_infos)
    w=32+widest*330
    h=106+len(row_infos)*328
    page=Image.new("RGB",(w,h),BG)
    d=ImageDraw.Draw(page)
    d.text((16,12),f"{PRETTY[portrait]}  /  Ліпсинк V4", fill=FG,font=header)
    d.text((16,49),"Однакові кадри: ДО ліворуч, ПІСЛЯ праворуч; під міткою часу — рот і нижня частина обличчя.",fill=MUTED,font=normal)
    d.text((16,73),"Повні кадри нижче вирізок. Підкреслено кадр із найбільшою виміряною різницею.",fill=MUTED,font=small)
    for j,(info,rows,snaps) in enumerate(row_infos):
        y=105+j*328
        d.line((16,y,w-16,y),fill="#424854")
        label=("СЛУХАЄ / тиша" if info["clip"]=="listen" else "ТИХИЙ СТАН") if info["kind"]=="silent" else "РЕПЛІКА"
        label += f"  ·  {info['clip']}  ·  {info['frames']} кадрів"
        if info["same_video_bytes"]: label+="  ·  без змін"
        d.text((16,y+7),label,fill=FG,font=titlefont)
        for k,idx in enumerate(info["sheet_frame_indexes"]):
            bx=20+k*330
            flagged=idx==info["highest_residual_frame_index"] and not info["same_video_bytes"]
            cap=f"#{idx:03d}  ·  {rows[idx][1]:.3f} с"
            d.text((bx,y+30),cap,fill="#f7be78" if flagged else MUTED,font=small)
            if flagged: d.line((bx,y+45,bx+121,y+45),fill="#f7be78",width=1)
            for s,(full,mouth) in enumerate(snaps[idx]):
                x=bx+s*160
                page.paste(mouth,(x+(154-mouth.width)//2,y+52))
                page.paste(full,(x+(154-full.width)//2,y+170))
    # Full frames bottom out at 312; canvas row stride/group clamp below.
    page.save(output,format="WEBP",quality=91,method=4)

def round_csv(x):
    return round(x,6) if isinstance(x,float) else x

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before",required=True,type=Path,help="frozen pack root with six portrait subdirectories")
    parser.add_argument("--after",required=True,type=Path,help="candidate pack root with same layouts")
    parser.add_argument("--out",required=True,type=Path)
    parser.add_argument("--before-state-pack",type=Path,help="resolve silent states from external fully staged baseline")
    parser.add_argument("--after-state-pack",type=Path,help="resolve silent states from external fully staged candidate")
    parser.add_argument("--masks",type=Path,help="optional portrait/clip.json with ordered frame shapes")
    parser.add_argument("--full-frame-sheets",type=Path,help="optional exact all-frame mouth filmstrips for changed clips and each listening control")
    parser.add_argument("--all-speech",action="store_true",help="also decode all unchanged speaking controls")
    parser.add_argument("--workers",type=int,default=3)
    parser.add_argument("--sheet-max-speech",type=int,default=6)
    parser.add_argument("--strict-advisory",action="store_true",help="nonzero on advisory flags, in addition to hard invariants")
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    if (args.out/"frame-qa.json").exists():
        parser.error("Use a new --out so results cannot be mistaken for an earlier successful run")
    if bool(args.before_state_pack) != bool(args.after_state_pack):
        parser.error("Provide both external state pack paths or neither")
    found=list(iter_media(args.before,args.after,all_speech=args.all_speech,mask_root=args.masks,
                           states_before=args.before_state_pack,states_after=args.after_state_pack,filmstrips=args.full_frame_sheets))
    version=cmd("ffmpeg","-version").decode().splitlines()[0]
    summary={
        "protocol":"exact presentation-order RGB24 frame pairs; CPU thresholds are advisory and do not certify natural texture",
        "tool_version":version,
        "threshold_notes":"Full-frame luma delta >12, ring tone/flicker, luminance tails and mouth-to-ring high frequency ratios are diagnostic; fixed crops are not teeth segmentation.",
        "scope":"all silent states + changed speech and one unchanged speech control for faces without changes" if not args.all_speech else "all speech and all silent states",
        "portraits":sorted(ROIS),"clips":[],"before_after_sheets":[],
        "human_review":"not performed by this script",
    }
    with (ThreadPoolExecutor(max_workers=args.workers) as pool,
          gzip.GzipFile(args.out/"paired-frames.csv.gz","w",mtime=0) as cfile,
          io.TextIOWrapper(cfile,encoding="utf-8",newline="") as f):
        c=csv.writer(f)
        c.writerow(["portrait","kind","clip",*FRAME_COLUMNS])
        for portrait,items in itertools.groupby(pool.map(compare,found),key=lambda work:work[0]["portrait"]):
            sheets_sp=[]; sheets_si=[]
            for info,rows,snaps in items:
                summary["clips"].append(info)
                print(f"{info['portrait']}/{info['kind']}/{info['clip']}: {info['frames']} pairs",flush=True)
                for row in rows:
                    c.writerow([portrait,info["kind"],info["clip"],*(round_csv(x) for x in row)])
                if info["kind"]=="silent":
                    if info["clip"]=="listen" or not info["same_video_bytes"]: sheets_si.append((info,rows,snaps))
                elif not info["same_video_bytes"] or not sheets_sp:
                    sheets_sp.append((info,rows,snaps))
            # Each changed utterance is present across pages; listen control on each page.
            for page_no, start in enumerate(range(0,len(sheets_sp),args.sheet_max_speech),1):
                fname=portrait+(f"-{page_no}" if page_no>1 else "")+"-before-after.webp"
                draw_sheet(portrait,sheets_sp[start:start+args.sheet_max_speech]+sheets_si,args.out/fname)
                summary["before_after_sheets"].append(fname)
    summary["paired_frames"]=sum(c["frames"] for c in summary["clips"])
    summary["per_portrait"]={
        p:{
            k:sum(r["frames"] for r in summary["clips"] if r["portrait"]==p and r["kind"]==k)
            for k in ["silent","speaking"]
        }
        for p in ROIS
    }
    summary["advisory_review_count"]=sum(bool(r["numeric_flags_review_required"]) for r in summary["clips"])
    (args.out/"frame-qa.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n")
    print(f"{len(summary['clips'])} clips across {len(ROIS)} portraits; {summary['paired_frames']} frame pairs; {summary['advisory_review_count']} advisory clips")
    return bool(args.strict_advisory and summary["advisory_review_count"])

if __name__ == "__main__":
    raise SystemExit(main())
