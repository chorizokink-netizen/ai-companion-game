"""Frame-aligned SD/HD comparison plates; no upscaling beyond comparison display."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from statistics import median

import av
import cv2 as cv
import mediapipe as mp
import numpy as np
from PIL import Image, ImageDraw, ImageFont

PORTRAITS = [f"{person}-{i}" for person in ("mira", "marko") for i in range(1, 4)]
BICUBIC = Image.Resampling.BICUBIC
LANCZOS = Image.Resampling.LANCZOS


def get_clip(folder: Path, identifier: str, phrase: bool):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    entry = (next(x for x in manifest["phrases"] if x["id"] == identifier)
             if phrase else manifest["assets"][identifier])
    return folder / entry["file"]


def get_frames(filename: Path):
    with av.open(str(filename)) as container:
        frames = [(float(f.pts * f.time_base), f.to_ndarray(format="rgb24")) for f in container.decode(video=0)]
    if not frames:
        raise ValueError(f"No video: {filename}")
    return frames


def get_points(detector, rgb):
    detected = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not detected.face_landmarks:
        return None
    h, w = rgb.shape[:2]
    return np.array([(p.x * w, p.y * h) for p in detected.face_landmarks[0]], dtype=np.float32)


def box(center, width, height):
    w, h = int(round(width)), int(round(height))
    x, y = np.round(center - np.array([w, h]) / 2).astype(int)
    return int(x), int(y), int(x+w), int(y+h)


def roi_for(points, section):
    face_width = float(np.linalg.norm(points[454] - points[234]))
    if section == "eyes":
        eyes = points[[33, 133, 362, 263]]
        center = eyes.mean(axis=0) + np.array([0, -face_width*.035])
        return box(center, face_width*1.03, face_width*.39)
    mouth = points[[13, 14, 61, 291]]
    center = mouth.mean(axis=0) + np.array([0, face_width*.015])
    return box(center, face_width*.80, face_width*.38)


def crop(rgb, bounds, scale=1):
    x, y, x1, y1 = [v*scale for v in bounds]
    if x < 0 or y < 0 or x1 > rgb.shape[1] or y1 > rgb.shape[0]:
        raise ValueError(f"Comparison ROI over clip boundary: {bounds}")
    return Image.fromarray(rgb[y:y1, x:x1])


def choose_frame(frames, detector, roi):
    middle = len(frames) // 2
    best = None
    for i in range(max(2, len(frames)//8), min(len(frames)-2, len(frames)*7//8)):
        pts, rgb = frames[i]
        points = get_points(detector, rgb)
        if points is None:
            continue
        def dist(a,b): return float(np.linalg.norm(points[a]-points[b]))
        score = (dist(13,14)/max(1.,dist(61,291)) if roi=="mouth" else
            (dist(159,145)+dist(386,374))/max(1.,dist(33,133)+dist(362,263)) -
            .09*abs(i-middle)/len(frames))
        if best is None or score > best[0]:
            best = (score, i, pts, roi_for(points,roi))
    if best is None:
        raise ValueError(f"No face detected for {roi}")
    return best[1:]


def edge_energy(img):
    gray = cv.cvtColor(np.asarray(img), cv.COLOR_RGB2GRAY).astype(np.float32)
    return float(np.sqrt(np.mean(cv.Laplacian(gray, cv.CV_32F)**2)))


def normalized_temporal_residual(before, after, box2, frames=30):
    """p95 motion-compensated high-frequency temporal residual, same SD-derived flow."""
    x,y,x1,y1=box2
    pad=8; xa,ya=max(0,x-pad),max(0,y-pad)
    xb,yb=min(360,x1+pad),min(640,y1+pad)
    if xb-xa<20 or yb-ya<20:return None
    ys,xs=np.mgrid[0:(yb-ya)*2,0:(xb-xa)*2].astype(np.float32)
    def high(gray):
        gray=gray.astype(np.float32)
        return gray-cv.GaussianBlur(gray,(0,0),1.2)
    a,b=[],[]
    mid=len(before)//2
    for i in range(max(1,mid-frames//2),min(len(before),mid+frames//2)):
        current=cv.cvtColor(before[i][1][ya:yb,xa:xb],cv.COLOR_RGB2GRAY)
        previous=cv.cvtColor(before[i-1][1][ya:yb,xa:xb],cv.COLOR_RGB2GRAY)
        flow=cv.calcOpticalFlowFarneback(current,previous,None,.5,3,13,3,5,1.2,0)
        flow=cv.resize(flow,(xs.shape[1],xs.shape[0]),interpolation=cv.INTER_LINEAR)*2
        mapx,mapy=xs+flow[:,:,0],ys+flow[:,:,1]
        core=np.s_[9:-9,9:-9]
        def hd(fr):
            return cv.cvtColor(fr[1][ya*2:yb*2,xa*2:xb*2],cv.COLOR_RGB2GRAY)
        for out, this, prev in ((a,cv.resize(current,(xs.shape[1],xs.shape[0]),interpolation=cv.INTER_LANCZOS4),
                                 cv.resize(previous,(xs.shape[1],xs.shape[0]),interpolation=cv.INTER_LANCZOS4)),
                                (b,hd(after[i]),hd(after[i-1]))):
            moved=cv.remap(high(prev),mapx,mapy,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT101)
            out.append(float(np.mean(np.abs(high(this)[core]-moved[core]))))
    if not a:return None
    return {"sdLanczosP95":round(float(np.percentile(a,95)),3),
            "hdP95":round(float(np.percentile(b,95)),3),"frames":len(a)}


def choose_font(size):
    for f in (Path("C:/Windows/Fonts/segoeui.ttf"),Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")):
        if f.is_file():return ImageFont.truetype(str(f),size)
    return ImageFont.load_default(size=size)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sd",type=Path,required=True)
    parser.add_argument("--hd",type=Path,required=True)
    parser.add_argument("--landmarks",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--portrait",action="append",choices=PORTRAITS,help="Compare selected candidates instead of all six")
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    records=[]
    opts=mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(args.landmarks.resolve())),
        running_mode=mp.tasks.vision.RunningMode.IMAGE)
    with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as detector:
        for ident in (args.portrait or PORTRAITS):
            rows=[]
            for section,key,phrase in (("eyes","listen",False),("mouth","intro-day",True)):
                sf=get_clip(args.sd/ident,key,phrase);hf=get_clip(args.hd/ident,key,phrase)
                before,after=get_frames(sf),get_frames(hf)
                if len(before)!=len(after) or any(abs(x[0]-y[0])>.001 for x,y in zip(before,after)):
                    raise ValueError(f"Timing changed: {ident}/{key}")
                if before[0][1].shape!=(640,360,3) or after[0][1].shape!=(1280,720,3):
                    raise ValueError(f"Wrong decoded frame size: {ident}/{key}")
                frame, pts, bounds=choose_frame(before,detector,section)
                sd=crop(before[frame][1],bounds)
                hd=crop(after[frame][1],bounds,2)
                sd2=sd.resize(hd.size,LANCZOS)
                rows.append((sd2,hd,section,key,frame,pts,
                             edge_energy(sd2),edge_energy(hd),normalized_temporal_residual(before,after,bounds)))
            cols=360
            heights=[round(x[0].height*cols/x[0].width) for x in rows]
            panel=Image.new("RGB",(2*cols+40,95+sum(heights)+38*len(rows)),(20,25,24))
            draw=ImageDraw.Draw(panel)
            draw.text((12,8),ident,fill="#f7f6ef",font=choose_font(27))
            draw.text((12,45),"SD 360×640 · Lanczos 2×",fill="#e1e6e3",font=choose_font(18))
            draw.text((cols+28,45),"HD 720×1280",fill="#e1e6e3",font=choose_font(18))
            y=76
            for row, h in zip(rows,heights):
                sd2,hd,section,key,frame,t,edge_sd,edge_hd,temporal=row
                title=("Очі" if section=="eyes" else "Рот")+f" · {key} · {t:.2f} с"
                draw.text((12,y),title,fill="#c9d1ca",font=choose_font(16))
                y+=28
                panel.paste(sd2.resize((cols,h),BICUBIC),(12,y))
                panel.paste(hd.resize((cols,h),BICUBIC),(cols+28,y))
                y+=h+10
                records.append({"portraitId":ident,"roi":section,"clip":key,"frame":frame,"seconds":t,
                                "sdLanczosEdgeRms":round(edge_sd,3),"hdEdgeRms":round(edge_hd,3),
                                "motionCompensatedHighPassResidual":temporal})
            panel.save(args.out/f"{ident}.webp",quality=95,method=6)
    result={"method":"paired exact decoded PTS, SD displayed with Lanczos; one source crop per pair, no edits; optical flow estimated on source SD, 30 consecutive center frames, both high-frequency residuals sampled in same 2x crop","samples":records}
    (args.out/"comparison-metrics.json").write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    print(len(records),"paired regions from",len(args.portrait or PORTRAITS),"portraits")

if __name__=="__main__":
    main()
