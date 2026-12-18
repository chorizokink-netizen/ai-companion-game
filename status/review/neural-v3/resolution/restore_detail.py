#!/usr/bin/env python3
"""Temporally conservative 9:16 restoration from the *same* identity's HR still.
Python 3.10+, numpy, cv2 (opencv-python-headless), ffmpeg/ffprobe on PATH.
Creates no new facial features: it restores only bounded reference high bands
where a tracked low-band match supports them, and sharpens existing moving detail.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess as sp
import tempfile
import time

import cv2 as cv
import numpy as np


def probe(path):
    return json.loads(sp.check_output(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(path)]))


def bgr_remap(img, xy):
    return cv.remap(img, xy, None, cv.INTER_LINEAR, borderMode=cv.BORDER_REFLECT_101)


def luminance(img):
    return cv.cvtColor(img, cv.COLOR_BGR2GRAY)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class Restore:
    def __init__(self, portrait, w, h, out_w, out_h, gain):
        if portrait is None or portrait.shape[1] * h != portrait.shape[0] * w:
            raise ValueError("the identity reference must be the exact same 9:16 frame")
        if portrait.shape[1] < w * 2:
            raise ValueError("a genuine ≥2× reference is required, not a rescaled frame")
        self.gain = gain
        self.wh = (w,h)
        self.outwh = (out_w,out_h)
        scalar = np.float32(out_w / w)
        lr = cv.resize(portrait,(w,h),interpolation=cv.INTER_AREA)
        hr = cv.resize(portrait,self.outwh,interpolation=cv.INTER_LANCZOS4)
        lrup = cv.resize(lr,self.outwh,interpolation=cv.INTER_LANCZOS4)
        self.resid = np.clip(luminance(hr).astype(np.int16)-luminance(lrup),-28,28).astype(np.float32)
        rh = luminance(hr).astype(np.float32)
        # Controlled detail band just below Nyquist too: a blind resize only
        # adds samples to wide soft edges. Recover this band only if it agrees
        # with the moving source's edge axis and nearby geometry.
        b1=cv.GaussianBlur(rh,(0,0),0.50*float(scalar))
        b2=cv.GaussianBlur(rh,(0,0),1.25*float(scalar))
        self.mid=(b1-b2).astype(np.float32)
        self.ref = luminance(lr)
        self.refsoft = cv.GaussianBlur(self.ref,(0,0),1.25).astype(np.float32)
        x,y=np.meshgrid(np.arange(w,dtype=np.float32),np.arange(h,dtype=np.float32))
        self.base_lr=np.dstack((x,y))
        x,y=np.meshgrid(np.arange(out_w,dtype=np.float32),np.arange(out_h,dtype=np.float32))
        self.base_hr=np.dstack((x,y))
        self.dis = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_ULTRAFAST)
        self.dis.setFinestScale(0)
        self.scale=scalar
        self.history=None
        self.motion_sum = 0.0
        self.gate_sum = 0.0
        self.count = 0

    def process(self, frame):
        cur = luminance(frame)
        fl = np.clip(self.dis.calc(cur, self.ref, None),-28,28)
        # One back-projection; do not accumulate drift or blend neighboring RGB frames.
        lowmap = self.base_lr + fl
        track = bgr_remap(self.refsoft, lowmap)
        soft = cv.GaussianBlur(cur,(0,0),1.25).astype(np.float32)
        rgb_bad = np.abs(soft-track)
        dfx = cv.Laplacian(fl[:,:,0],cv.CV_32F,ksize=1)
        dfy = cv.Laplacian(fl[:,:,1],cv.CV_32F,ksize=1)
        local_bad = cv.GaussianBlur(np.abs(dfx)+np.abs(dfy),(0,0),0.9)
        shift = cv.magnitude(fl[:,:,0].copy(),fl[:,:,1].copy())
        conf = np.clip((17.0-rgb_bad)/12.0,0,1)*np.clip((2.8-local_bad)/2.3,0,1)
        conf *= np.clip((12-shift)/8,0,1)
        conf = cv.GaussianBlur(conf,(0,0),0.7)
        # Instant rejection on a mismatch. Recover confidence over several frames.
        # This suppresses flashing near mouth/eyes without blurring lip motion.
        if self.history is None:
            self.history=conf.copy()
        else:
            self.history=np.minimum(conf,0.70*self.history+0.30*conf)
        rconf = cv.resize(self.history,self.outwh,interpolation=cv.INTER_LINEAR)
        hrmap = self.base_hr + self.scale * cv.resize(fl,self.outwh,interpolation=cv.INTER_LINEAR)
        detail = bgr_remap(self.resid,hrmap)
        up = cv.resize(frame,self.outwh,interpolation=cv.INTER_LANCZOS4)
        ycc=cv.cvtColor(up,cv.COLOR_BGR2YCrCb)
        y=ycc[:,:,0].astype(np.float32)
        # Restrained moving-edge boost helps existing eye and teeth edges, without
        # creating teeth or adding textures where the moving frame has none.
        high = y-cv.GaussianBlur(y,(0,0),0.56*float(self.scale))
        local = np.clip(np.sign(high)*np.maximum(0,np.abs(high)-1.4),-12,12) * 0.28
        base_mid = cv.GaussianBlur(y,(0,0),0.50*float(self.scale))-cv.GaussianBlur(y,(0,0),1.25*float(self.scale))
        ref_mid = bgr_remap(self.mid,hrmap)
        agrees = np.clip((base_mid * ref_mid + 1.0)*0.20,0,1)
        mid = agrees * np.clip(ref_mid-base_mid,-9,9) * 0.47
        ycc[:,:,0]=np.clip(y+local+self.gain*(detail+mid)*rconf,0,255).astype(np.uint8)
        out=cv.cvtColor(ycc,cv.COLOR_YCrCb2BGR)
        self.count+=1
        self.gate_sum+=float(self.history.mean())
        self.motion_sum+=float(shift.mean())
        return out


def driver(a):
    assert a.height in (1280,1920)
    ow={"1280":720,"1920":1080}[str(a.height)]
    src=probe(a.input)
    streams=[s for s in src["streams"] if s["codec_type"]=="video"]
    if len(streams)!=1:
        raise ValueError("one video stream is required")
    s=streams[0]
    w,h=s["width"],s["height"]
    fps=s["avg_frame_rate"]
    if w*16!=h*9 or not fps or fps=="0/0":
        raise ValueError("use full-bleed 9:16 source and a valid frame rate")
    cv.setNumThreads(a.threads)
    portrait=cv.imread(str(a.portrait),cv.IMREAD_COLOR)
    r=Restore(portrait,w,h,ow,a.height,a.gain)
    a.output.parent.mkdir(exist_ok=True,parents=True)
    t0=time.perf_counter()
    inst=0
    frames=0
    # Atomic rename on success; audio is taken unaltered from the source.
    with tempfile.TemporaryDirectory(dir=a.output.parent) as tmp:
        st=Path(tmp)/"candidate.mp4"
        dec=["ffmpeg","-v","error","-threads","1","-i",str(a.input),"-map","0:v:0","-an","-sn","-dn","-pix_fmt","bgr24","-f","rawvideo","-threads","1","pipe:1"]
        enc=["ffmpeg","-v","error","-y","-filter_threads","1","-f","rawvideo","-pixel_format","bgr24","-video_size",f"{ow}x{a.height}","-framerate",fps,"-i","pipe:0","-i",str(a.input),"-map","0:v:0","-map","1:a:0?","-vf","setsar=1","-c:v","libx264","-threads",str(a.threads),"-preset","fast","-crf",str(a.crf),"-pix_fmt","yuv420p","-c:a","copy","-movflags","+faststart",str(st)]
        with sp.Popen(dec,stdout=sp.PIPE) as p,sp.Popen(enc,stdin=sp.PIPE) as q:
            try:
                frame_size=w*h*3
                while raw:=p.stdout.read(frame_size):
                    if len(raw)!=frame_size:
                        raise ValueError("truncated raw source frame")
                    start=time.perf_counter()
                    bgr=np.frombuffer(raw,np.uint8).reshape((h,w,3))
                    out=r.process(bgr)
                    inst+=time.perf_counter()-start
                    q.stdin.write(out.tobytes())
                    frames+=1
                q.stdin.close()
                if p.wait() or q.wait() or not frames:
                    raise RuntimeError("video decode or encode failed")
            except BaseException:
                p.kill()
                q.kill()
                raise
        meta=probe(st)
        v=next(x for x in meta["streams"] if x["codec_type"]=="video")
        assert (v["width"],v["height"],v["codec_name"],int(v["nb_frames"]))==(ow,a.height,"h264",frames)
        st.replace(a.output)
    wall=time.perf_counter()-t0
    result=dict(source=str(a.input.name),reference=str(a.portrait.name),asset=str(a.output.name),
                resolution=[ow,a.height],frames=frames,fpsPlayback=fps,wallSeconds=round(wall,4),
                processingSeconds=round(inst,4),processingFPS=round(frames/inst,2),endToEndFPS=round(frames/wall,2),
                durationSeconds=float(v["duration"]),threads=a.threads,bytes=a.output.stat().st_size,
                gain=a.gain,crf=a.crf,averageReferenceConfidence=round(r.gate_sum/r.count,4),
                avgTrackedShift360Px=round(r.motion_sum/r.count,4),
                sourceSHA256=digest(a.input),referenceSHA256=digest(a.portrait),outputSHA256=digest(a.output))
    if a.metrics:
        a.metrics.write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("input",type=Path)
    p.add_argument("portrait",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--height",type=int,choices=[1280,1920],default=1280)
    p.add_argument("--threads",type=int,choices=range(1,5),default=2)
    p.add_argument("--gain",type=float,default=.63)
    p.add_argument("--crf",type=int,default=21)
    p.add_argument("--metrics",type=Path)
    a=p.parse_args()
    if not 0<=a.gain<=1 or not 16<=a.crf<=32:
        p.error("gain must be 0..1 and CRF 16..32")
    driver(a)
