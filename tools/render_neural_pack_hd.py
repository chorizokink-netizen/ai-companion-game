#!/usr/bin/env python3
"""Offline HD v2 derivation of the exact 360x640 neural-pack v1 clips.

Run with the installed neural-stream Python. NVIDIA CUDA and NVENC are required.
No portrait or high-res movie is generated: Real-ESRGAN x2 estimates only a
restricted luminance detail layer on the existing moving face. The source
geometries, speech frames and encoded AAC packets are preserved.
"""
from collections import deque
from fractions import Fraction
from pathlib import Path
import argparse
import hashlib
import json
import math
import re
import time
import sys

import av
import cv2
import mediapipe as mp
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from neural_pack_rrdb import Upscaler, MODEL_SHA256, MODEL_URL, LR_W, LR_H

ROOT = Path(__file__).resolve().parents[1]
OUT_W, OUT_H = 720, 1280
FPS, MAX_BYTES = 25, 8_000_000
IDS = [f"{person}-{i}" for person in ("mira", "marko") for i in range(1, 4)]
QC_LABELS = {"state-listen.mp4", "say-intro-day.mp4"}


def hash_data(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    tmp.replace(path)


def gray(rgb):
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)


def roi_from_reference(path, landmarker):
    with av.open(str(path)) as mux:
        first = next(mux.decode(video=0)).to_ndarray(format="rgb24")
    fit = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(first)))
    if len(fit.face_landmarks) != 1:
        raise ValueError(f"{path}: need exactly one verified face")
    points = np.array([(p.x * 360, p.y * 640) for p in fit.face_landmarks[0]], np.float32)
    lo, hi = points.min(axis=0), points.max(axis=0)
    center = (lo+hi)*.5
    x = int(np.clip(round(center[0]-LR_W/2), 0, 360-LR_W))
    y = int(np.clip(round(center[1]-LR_H/2), 0, 640-LR_H))
    region = (x, y, x+LR_W, y+LR_H)
    if lo[0] < x or lo[1] < y or hi[0] > x+LR_W or hi[1] > y+LR_H:
        raise ValueError(f"{path}: landmarks don't fit conservative face crop")
    pts = (points - [x, y])*2
    eyel = pts[[33, 133, 159, 145]]
    eyer = pts[[362, 263, 386, 374]]
    lip = pts[[61, 291, 0, 17]]
    eyes = [(eyel.min(axis=0), eyel.max(axis=0)), (eyer.min(axis=0), eyer.max(axis=0))]
    mouth = lip.min(axis=0), lip.max(axis=0)
    # Dampen generated residual near moving eyelids, teeth, and lip silhouette.
    keep = np.ones((LR_H*2, LR_W*2), np.float32)
    boxes = []
    for (a,b), strength in ((*[(eye,.52) for eye in eyes], (mouth,.42))):
        x1,y1=np.maximum(0,(a-[13,10]).astype(int)); x2,y2=np.minimum([LR_W*2,LR_H*2],(b+[13,10]).astype(int))
        keep[y1:y2,x1:x2] = strength
        boxes.append([int(x1),int(y1),int(x2),int(y2)])
    keep = cv2.GaussianBlur(keep,(0,0),4)
    return region, keep, boxes


class Restore:
    def __init__(self, keep, stabilization=.60):
        yy, xx = np.mgrid[:LR_H,:LR_W].astype(np.float32)
        self.grid = np.stack((xx,yy),2)
        yy, xx = np.mgrid[:LR_H*2,:LR_W*2].astype(np.float32)
        self.big_grid = np.stack((xx,yy),2)
        edge = np.minimum.reduce([xx,2*LR_W-1-xx,yy,2*LR_H-1-yy])
        edge = np.clip(edge/24,0,1)
        self.mask = (edge**2*(3-2*edge))*keep
        self.flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_ULTRAFAST)
        self.flow.setFinestScale(0)
        self.previous_gray = None
        self.previous = None
        self.previous_raw = None
        self.previous_reset = True
        self.s = stabilization
        self.raw_motion, self.stable_motion = [], []

    def step(self, roi, base, network, gain):
        luma = gray(base)
        curr = cv2.cvtColor(roi, cv2.COLOR_RGB2GRAY)
        to_prev, confidence = None, None
        if self.previous_gray is not None:
            measured = self.flow.calc(curr, self.previous_gray, None)
            measured = np.clip(measured, -7, 7)
            warped = cv2.remap(self.previous_gray, self.grid+measured, None, cv2.INTER_LINEAR,
                               borderMode=cv2.BORDER_REPLICATE)
            err = np.abs(curr.astype(np.float32)-warped)
            mag = np.linalg.norm(measured,axis=2)
            grad = np.abs(cv2.Laplacian(measured[:,:,0],cv2.CV_32F,ksize=1)) + np.abs(cv2.Laplacian(measured[:,:,1],cv2.CV_32F,ksize=1))
            confidence = np.clip((12-err)/9,0,1)*np.clip((5-mag)/4,0,1)*np.clip((2.3-grad)/2,0,1)
            confidence = cv2.resize(confidence,(LR_W*2,LR_H*2),interpolation=cv2.INTER_LINEAR)
            to_prev = self.big_grid + 2*cv2.resize(measured,(LR_W*2,LR_H*2),interpolation=cv2.INTER_LINEAR)
        raw = None
        if network is not None:
            diff = gray(network) - luma
            # Keep source chroma, lip silhouette and low-frequency geometry.
            diff -= cv2.GaussianBlur(diff,(0,0),1.8)
            raw = np.clip(diff,-12,12) * self.mask * .90
        if to_prev is None:
            residual = raw if raw is not None else np.zeros_like(luma)
        else:
            prev = cv2.remap(self.previous,to_prev,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
            if raw is None:
                # A non-keyframe inherits only high-band detail, not donor pixels.
                residual = prev*confidence*.99
            else:
                alpha = self.s*confidence
                residual = alpha*prev + (1-alpha)*raw
                if self.previous_raw is not None and not self.previous_reset:
                    raw_prev = cv2.remap(self.previous_raw,to_prev,None,cv2.INTER_LINEAR,
                                         borderMode=cv2.BORDER_CONSTANT)
                    use=(confidence>.8)&(self.mask>.25)
                    if use.sum()>500:
                        self.raw_motion.append(float(np.abs(raw[use]-raw_prev[use]).mean()))
                        self.stable_motion.append(float(np.abs(residual[use]-prev[use]).mean()))
        self.previous = residual
        if raw is not None:
            self.previous_raw = raw
        else:
            self.previous_raw = cv2.remap(self.previous_raw,to_prev,None,cv2.INTER_LINEAR,
                                          borderMode=cv2.BORDER_CONSTANT)*confidence if to_prev is not None else None
        self.previous_reset = (confidence is None)
        self.previous_gray = curr
        return np.clip(base.astype(np.float32)+(residual*gain)[:,:,None],0,255).astype(np.uint8)


def ascertain_format(path):
    b = path.read_bytes()
    end, atoms = 0, []
    while end < len(b):
        n = int.from_bytes(b[end:end+4],"big")
        kind = b[end+4:end+8]
        if n < 8 or end+n>len(b):
            raise ValueError(f"{path}: invalid MP4 box")
        end+=n
        atoms.append(kind)
    if atoms[:2]!=[b"ftyp",b"moov"] or b"moof" not in atoms or b"mdat" not in atoms:
        raise ValueError(f"{path}: output is not self-contained fragmented MP4")
    return len(b), hash_data(b)


def video_frames(path):
    with av.open(str(path)) as mux:
        stream=mux.streams.video[0]
        if (stream.codec_context.width,stream.codec_context.height,stream.average_rate)!=(360,640,FPS):
            raise ValueError(f"{path}: wrong v1 source video")
        frames=[]
        for i,fr in enumerate(mux.decode(video=0)):
            if Fraction(fr.pts)*fr.time_base != Fraction(i,FPS):
                raise ValueError(f"{path}: noncanonical v1 video timestamp")
            frames.append(fr.to_ndarray(format="rgb24"))
    return frames


def packets(path):
    with av.open(str(path)) as c:
        if not len(c.streams.audio):
            return [], None
        a=c.streams.audio[0]
        if (a.codec_context.name,a.codec_context.sample_rate,a.codec_context.layout.name)!=("aac",48000,"mono"):
            raise ValueError(f"{path}: wrong input AAC")
        rows=[(bytes(p),p.pts,p.dts,p.duration,p.time_base)
              for p in c.demux(a) if p.dts is not None]
        if any(p[1]<0 or p[2]<0 for p in rows):
            raise ValueError(f"{path}: unexpected negative AAC timestamp")
        return rows, bytes(a.codec_context.extradata)


def codec_options(preset):
    if preset == "nvenc":
        return "h264_nvenc", {"preset":"p4","tune":"hq","profile":"baseline",
                              "level":"3.1","rc":"vbr","cq":"23","spatial-aq":"1","zerolatency":"1"}
    if preset == "nvenc-tight":
        return "h264_nvenc", {"preset":"p5","tune":"hq","profile":"baseline",
                              "level":"3.1","rc":"vbr","cq":"25","spatial-aq":"1","zerolatency":"1"}
    raise ValueError("unapproved encoder")


def encode(out, inp, frames, restored, voiced, mode):
    tmp=out.with_suffix(".tmp")
    source_audio, header=packets(inp)
    if bool(source_audio)!=voiced:
        raise ValueError(f"{inp}: unexpected audio stream")
    encoder_name, options=codec_options(mode)
    if mode == "nvenc-tight":
        target,maxrate,buf = 650_000,810_000,360_000
    else:
        target,maxrate,buf = 850_000,950_000,400_000
    options.update(maxrate=str(maxrate),bufsize=str(buf))
    with av.open(str(inp)) as src, av.open(str(tmp),"w",format="mp4",options={
        "movflags":"+empty_moov+default_base_moof+frag_keyframe",
        "frag_duration":"1000000"}) as mux:
        v=mux.add_stream(encoder_name,rate=FPS,options=options)
        vc=v.codec_context
        vc.width,vc.height,vc.pix_fmt=OUT_W,OUT_H,"yuv420p"
        vc.gop_size,vc.max_b_frames,vc.bit_rate=FPS,0,target
        if voiced:
            a=mux.add_stream_from_template(src.streams.audio[0])
        pending=deque(source_audio)

        def audio_until(stamp):
            while pending and (stamp is None or pending[0][2]*pending[0][4] <= stamp):
                bytes_,pts,dts,duration,tb=pending.popleft()
                p=av.Packet(bytes_)
                p.pts,p.dts,p.duration,p.time_base,p.stream=pts,dts,duration,tb,a
                mux.mux(p)

        for j,rgb in enumerate(restored):
            frame=av.VideoFrame.from_ndarray(rgb,format="rgb24")
            frame.pts,frame.time_base=j,Fraction(1,FPS)
            mux.mux(v.encode(frame))
            audio_until(Fraction(j,FPS))
        mux.mux(v.encode(None))
        audio_until(None)
    actual=packets(tmp)
    if actual!=(source_audio,header):
        raise ValueError(f"{out}: AAC packets, timing, or extradata changed")
    size, sha=ascertain_format(tmp)
    tmp.replace(out)
    return size,sha


def audit(out, frames, region, boxes, sample, previous_qc):
    x,y,x2,y2=region
    n=0; row={"noBlackFrames":True}; first,last=None,None
    details=[]; temporal=[]; psnrs=[]
    previous_residual=None
    with av.open(str(out)) as f:
        v=f.streams.video[0]
        if (v.codec_context.name,v.codec_context.width,v.codec_context.height,v.average_rate)!=("h264",OUT_W,OUT_H,FPS):
            raise ValueError(f"{out}: HD output codec/profile/dimensions invalid")
        for fr in f.decode(video=0):
            if n>=len(frames) or Fraction(fr.pts)*fr.time_base != Fraction(n,FPS):
                raise ValueError(f"{out}: shifted video tick/frame count")
            rgb=fr.to_ndarray(format="rgb24")
            proxy=cv2.resize(rgb,(90,160),interpolation=cv2.INTER_AREA).astype(np.int16)
            if float(proxy.mean()) < 20:
                raise ValueError(f"{out}: black frame")
            if n==0:
                first=proxy
            last=proxy
            if sample:
                new=gray(rgb[y*2:y2*2,x*2:x2*2])
                old=gray(cv2.resize(frames[n][y:y2,x:x2],(LR_W*2,LR_H*2),interpolation=cv2.INTER_LANCZOS4))
                err = cv2.resize(new,(LR_W,LR_H),interpolation=cv2.INTER_AREA)-gray(frames[n][y:y2,x:x2])
                psnrs.append(20*math.log10(255)-10*math.log10(max(.0000001,float(np.square(err).mean()))))
                hp_new=new-cv2.GaussianBlur(new,(0,0),.9)
                hp_old=old-cv2.GaussianBlur(old,(0,0),.9)
                details.append([float(np.abs(hp_new[a[1]:a[3],a[0]:a[2]]).mean()/max(.01,np.abs(hp_old[a[1]:a[3],a[0]:a[2]]).mean())) for a in boxes])
                residual=new-old
                if previous_residual is not None:
                    temporal.append(float(np.abs(residual-previous_residual).mean()))
                previous_residual=residual
            n+=1
    if n!=len(frames):
        raise ValueError(f"{out}: decoded frame count changed")
    row["frames"]=n
    row["seamRgbMAE90x160"]=round(float(np.abs(first-last).mean()),3)
    if out.name=="state-listen.mp4" and row["seamRgbMAE90x160"]>3:
        raise ValueError(f"{out}: visible loop seam")
    if details:
        arr=np.array(details)
        row.update(eyeDetailToLanczos=round(float(np.median(arr[:,:2])),3),mouthDetailToLanczos=round(float(np.median(arr[:,2])),3),
                   p95AddedTemporalRgbDiff=round(float(np.percentile(temporal,95)),3) if temporal else 0,
                   faceDownsamplePsnrMedianDb=round(float(np.median(psnrs)),2))
    if previous_qc.raw_motion:
        row.update(temporalRawMotionMean=round(float(np.mean(previous_qc.raw_motion)),4),
                   temporalStableMotionMean=round(float(np.mean(previous_qc.stable_motion)),4),
                   temporalRawMotionP95=round(float(np.percentile(previous_qc.raw_motion,95)),4),
                   temporalStableMotionP95=round(float(np.percentile(previous_qc.stable_motion,95)),4))
    return row


def render_clip(src,out,entry,region,keep,boxes,up,step,mode,measure):
    raw=src.read_bytes()
    if len(raw)!=entry["bytes"] or hash_data(raw)!=entry["sha256"]:
        raise ValueError(f"{src}: v1 source checksum mismatch")
    frames=video_frames(src)
    if len(frames)==0 or len(frames)*1000//FPS!=entry["durationMs"]:
        raise ValueError(f"{src}: v1 duration mismatch")
    x,y,x2,y2=region
    restore=Restore(keep)
    keys=list(range(0,len(frames),step))
    touched={}
    for i in range(0,len(keys),up.batch):
        group=keys[i:i+up.batch]
        crops=[np.ascontiguousarray(frames[j][y:y2,x:x2]) for j in group]
        touched.update(zip(group,up.apply(crops)))
    def generate():
        for j,fr in enumerate(frames):
            base=cv2.resize(fr,(OUT_W,OUT_H),interpolation=cv2.INTER_LANCZOS4)
            # Zero past-end motion history exactly at app transitions.
            fade=min(1,j/6,(len(frames)-1-j)/6)
            a=base[y*2:y2*2,x*2:x2*2]
            base[y*2:y2*2,x*2:x2*2]=restore.step(fr[y:y2,x:x2],a,touched.pop(j,None),fade)
            yield base
    size,sha=encode(out,src,frames,generate(),entry["voiced"],mode)
    qa=audit(out,frames,region,boxes,measure,restore)
    qa.update(sourceSHA256=entry["sha256"], sha256=sha, bytes=size, voiced=entry["voiced"],
              neuralKeyframes=len(keys), aacBitstreamAndPtsIdentical=bool(entry["voiced"]))
    return {**entry,"bytes":size,"sha256":sha},qa


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights",type=Path,required=True)
    parser.add_argument("--landmarks",type=Path,required=True,help="Pinned verified Ampixa face_landmarker.task")
    parser.add_argument("--source",type=Path,default=ROOT/"public/neural-packs/v1")
    parser.add_argument("--out",type=Path,default=ROOT/"public/neural-packs/v2")
    parser.add_argument("--audit",type=Path,default=ROOT/"status/review/neural-pack-v2/render-audit.json")
    parser.add_argument("--portrait",action="append",choices=IDS)
    parser.add_argument("--calibrate",action="store_true",help="Render only the 2 representative clips; manifests are NOT published")
    parser.add_argument("--key-step",type=int,choices=(1,2,3,4),default=1)
    parser.add_argument("--batch",type=int,choices=(1,2,4,8),default=4)
    args=parser.parse_args()
    if hash_data(args.landmarks.read_bytes()) != "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff":
        raise ValueError("use the pinned offline Ampixa MediaPipe landmark model")
    cv2.setNumThreads(1)
    if args.calibrate and args.out.resolve() == (ROOT/"public/neural-packs/v2").resolve():
        raise ValueError("calibration requires a separate --out scratch directory")
    if args.source.resolve()==args.out.resolve():
        raise ValueError("Never replace v1 originals")
    clock=time.perf_counter; start=clock()
    up=Upscaler(args.weights,batch=args.batch)
    print(f"Loaded verified RealESRGAN_x2plus on {up.device} (key step {args.key_step}) in {clock()-start:.2f}s",flush=True)
    opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(args.landmarks)),
                                              running_mode=mp.tasks.vision.RunningMode.IMAGE)
    report={"input":"exact v1 hashed fMP4","width":OUT_W,"height":OUT_H,"playbackFps":FPS,"device":up.device,
            "modelUrl":MODEL_URL,"modelSha256":MODEL_SHA256,"weightLicense":"BSD-3-Clause","keyStep":args.key_step,
            "aac":"packet-copy; full packet bytes, extradata, PTS, DTS, duration and time base verified",
            "imageMethod":"Original per-frame Lanczos base; temporally stabilized optical-flow-guided bounded luma high-band face residual only. No facial geometry or color replacement.",
            "temporalProxy":"On high-confidence tracked pixels: raw vs stabilized high-band residual frame-to-frame MAE; proxy, not tOF/tLP or proof of imperceptible flicker.",
            "packages":[]}
    with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as face:
        for ident in (args.portrait or IDS):
            t=clock()
            original=json.loads((args.source/ident/"manifest.json").read_text(encoding="utf-8"))
            if (original["version"],original["portraitId"],original["width"],original["height"],len(original["phrases"]))!=(1,ident,360,640,23):
                raise ValueError(f"{ident}: unexpected source pack")
            out=args.out/ident
            if (out/"manifest.json").exists():
                raise ValueError(f"{out}: refusing to overwrite an existing pack; use a new --out directory")
            out.mkdir(parents=True,exist_ok=True)
            reg,keep,boxes=roi_from_reference(args.source/ident/original["assets"]["listen"]["file"],face)
            worklist=[(s,e,False) for s,e in original["assets"].items()]+[(p["id"],p,True) for p in original["phrases"]]
            filenames = [e["file"] for _,e,_ in worklist]
            if len(set(filenames)) != 29 or any(re.fullmatch(r"[a-z0-9-]{1,48}\.mp4", n) is None for n in filenames):
                raise ValueError(f"{ident}: invalid or duplicate source filenames")
            source_bytes=sum(e["bytes"] for _,e,_ in worklist)+(args.source/ident/"manifest.json").stat().st_size
            for mode in ("nvenc","nvenc-tight"):
                fresh={**original,"version":2,"width":OUT_W,"height":OUT_H,"assets":{},"phrases":[]}
                qr={"portraitId":ident,"v1Bytes":source_bytes,"encoding":mode,"faceCrop360":list(reg),"regionBoxes720WithinFace":boxes,"clips":{}}
                for key,entry,speech in worklist:
                    if args.calibrate and entry["file"] not in QC_LABELS:
                        continue
                    src=args.source/ident/entry["file"]; dst=out/entry["file"]
                    next_,qa=render_clip(src,dst,entry,reg,keep,boxes,up,args.key_step,mode,
                                         entry["file"] in QC_LABELS)
                    if speech:
                        fresh["phrases"].append(next_)
                    else:
                        fresh["assets"][key]=next_
                    qr["clips"][entry["file"]]=qa
                data=(json.dumps(fresh,ensure_ascii=False,indent=2)+"\n").encode()
                qr["v2Bytes"]=sum(row["bytes"] for row in qr["clips"].values())+len(data)
                if qr["v2Bytes"]<=MAX_BYTES:
                    if not args.calibrate:
                        write_json(out/"manifest.json",fresh)
                    break
            else:
                raise ValueError(f"{ident}: 8 MB package limit not met")
            qr["seconds"]=round(clock()-t,2)
            report["packages"].append(qr)
            report["totalSeconds"]=round(clock()-start,2)
            write_json(args.audit,report)
            print(f"{ident}: {len(qr['clips'])} HD fragments, {qr['v2Bytes']:,} bytes in {qr['seconds']}s ({mode})",flush=True)

if __name__=="__main__":
    main()
