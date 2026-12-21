"""Offline local mouth-detail renderer; not used by browser/runtime.

Example: python render_detail.py input.mp4 output.mp4 --model path/to/face_landmarker.task
The source baseline uses already-split video and optional external AAC sidecar.
Use --control for a paired identical encode where the algorithm is bypassed.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess as sp
import tempfile

import av
import cv2
import mediapipe as mp
import numpy as np
from mouth_detail import OUTER, INNER, enhance_luma

MODEL = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"


def sha(path):
    with open(path,"rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()


def create_detector(model):
    assert sha(model)==MODEL, "Face Landmarker digest mismatch"
    cv2.setNumThreads(1)
    return mp.tasks.vision.FaceLandmarker.create_from_options(
        mp.tasks.vision.FaceLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(model),
                delegate=mp.tasks.BaseOptions.Delegate.CPU),
            num_faces=1,min_face_detection_confidence=.45,
            running_mode=mp.tasks.vision.RunningMode.IMAGE))


def metadata(file):
    j=json.loads(sp.check_output(["ffprobe","-v","error","-select_streams","v:0",
        "-show_streams","-of","json",str(file)]))["streams"][0]
    assert (j["r_frame_rate"],j["pix_fmt"])==("25/1","yuv420p") and float(j["start_time"])==0
    assert j.get("color_range","tv") in ("tv","unknown"), "Limited range only"
    return j


def render(source, dest, detector, *, strength=1.0, crf=20.0, cap_kbps=0, passthrough=False, source_fit=False, roi_bias=32):
    """Render a paired comparison or a source-preserving no-op for silent states."""
    dest.parent.mkdir(parents=True,exist_ok=True)
    js=metadata(source)
    w,h=js["width"],js["height"]
    frames=[]
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        outfile=Path(tmp)/"candidate.mp4"
        args=["ffmpeg","-v","error","-nostdin","-f","rawvideo","-pixel_format","yuv420p",
              "-video_size",f"{w}x{h}","-framerate","25","-i","pipe:0","-i",str(source),
              "-map","0:v:0","-map","1:a?","-c:v","libx264","-preset","slow","-threads:v","2",
              "-crf",str(crf),"-pix_fmt","yuv420p","-c:a","copy","-movflags","+faststart"]
        for field in ("colorspace","color_range","color_primaries","color_trc"):
            tag={"colorspace":"color_space","color_trc":"color_transfer"}.get(field,field)
            if js.get(tag) not in (None,"unknown"):
                args+=["-"+field,js[tag]]
        if cap_kbps:
            args+=["-maxrate",f"{cap_kbps}k","-bufsize",f"{2*cap_kbps}k"]
        args += ["-y",str(outfile)]
        raw=Path(tmp)/"source-fit.yuv"
        writer = None if passthrough or source_fit else sp.Popen(args,stdin=sp.PIPE)
        raw_handle=raw.open("wb") if source_fit and not passthrough else None
        try:
            with av.open(str(source)) as src:
                src.streams.video[0].codec_context.thread_count=2
                for i,fr in enumerate(src.decode(video=0)):
                    assert fr.time is not None and abs(fr.time-i*.04)<.000001, "Input PTS not CFR 25"
                    rgb=fr.reformat(width=360,height=640,format="rgb24").to_ndarray()
                    detection=detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(rgb)))
                    pts=np.array([(p.x*w,p.y*h) for p in detection.face_landmarks[0]]) if detection.face_landmarks else None
                    full=fr.to_ndarray(format="yuv420p").copy()
                    y=full[:h,:]; cb=full[h:5*h//4,:].reshape((h//2,w//2))
                    cr=full[5*h//4:,:].reshape((h//2,w//2))
                    patch=enhance_luma(y,cb,cr,pts,strength=strength)
                    receipt= {"i":i,"tMs":40*i,"detected":pts is not None,"changedPixels":0,"maxDelta":0}
                    if pts is not None:
                        receipt.update(outer=pts[list(OUTER)].tolist(),inner=pts[list(INNER)].tolist())
                    if patch is not None and not passthrough:
                        yy,xx,updated,p=patch
                        y[yy,xx]=updated
                        receipt.update(p)
                    frames.append(receipt)
                    if writer is not None:
                        writer.stdin.write(full.tobytes())
                    if raw_handle is not None:
                        raw_handle.write(full.tobytes())
        finally:
            if raw_handle is not None:
                raw_handle.close()
            if writer is not None:
                writer.stdin.close()
                if writer.wait()!=0:
                    raise RuntimeError("H.264 encoding failed")
        attempts=[]
        if passthrough or source_fit and not any(r["changedPixels"] for r in frames):
            if passthrough or strength > 0:
                shutil.copyfile(source,outfile)
                passthrough=True
        if source_fit and not passthrough:
            cap=source.stat().st_size
            inputs=args.index("pipe:0")
            args[inputs]=str(raw)
            crf_pos=args.index("-crf")+1
            # Give the mouth pixels encoding priority within the same full
            # frame size. The effect is restricted to blocks around the mouth.
            rois=np.asarray([r["outer"] for r in frames if r["detected"]])
            if rois.size:
                median=np.median(rois,axis=0)
                left,top=np.maximum(0,np.floor(median.min(axis=0)).astype(int)-18)
                right,bottom=np.minimum((w,h),np.ceil(median.max(axis=0)).astype(int)+18)
                ii=args.index("-c:v")
                args[ii:ii]=["-vf",f"addroi=x={left}:y={top}:w={right-left}:h={bottom-top}:qoffset=-1/{roi_bias}"]
                crf_pos=args.index("-crf")+1
            c=float(crf)
            low=None; high=None
            chosen=Path(tmp)/"fit.mp4"
            # Adjust CRF from the actual output bytes, then bisect once both
            # size endpoints are observed. Believe the measured byte count,
            # never an encoder bitrate estimate.
            for _ in range(7):
                args[crf_pos]=str(round(c,2))
                sp.run(args,check=True)
                size=outfile.stat().st_size
                attempts.append([c,size])
                if size<=cap:
                    if high is None or c < high:
                        high=c
                        shutil.copyfile(outfile,chosen)
                    if size>=cap*.96 or low is not None and high-low<.40:
                        break
                    c=(low+high)*.5 if low is not None else max(10,c-1)
                else:
                    low=c if low is None else max(c,low)
                    c=(low+high)*.5 if high is not None else c+max(.55,5.5*np.log2(size/cap))
                if c>43 or c in [r[0] for r in attempts]:
                    break
            if not chosen.exists():
                raise RuntimeError(f"No valid source-size encode for {source}: {cap} B; {attempts}")
            shutil.copyfile(chosen,outfile)
        shutil.copyfile(outfile,dest)
    out=metadata(dest)
    def frame_count(path,stream):
        if stream.get("nb_frames"):
            return int(stream["nb_frames"])
        return int(sp.check_output(["ffprobe","-v","error","-select_streams","v:0","-count_frames",
            "-show_entries","stream=nb_read_frames","-of","csv=p=0",str(path)]).strip())
    assert frame_count(source,js)==len(frames)==frame_count(dest,out)
    def frame_timestamps(path):
        pts=json.loads(sp.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_frames",
            "-show_entries","frame=best_effort_timestamp_time","-of","json",str(path)]))["frames"]
        return [round(float(f["best_effort_timestamp_time"])*1_000_000) for f in pts]
    assert frame_timestamps(source)==frame_timestamps(dest)==list(range(0,len(frames)*40000,40000))
    def stream_hash(path):
        return sp.check_output(["ffmpeg","-v","error","-i",str(path),"-vn","-c:a","copy",
            "-f","streamhash","-hash","sha256","-"],stderr=sp.DEVNULL).decode().strip()
    with av.open(str(source)) as original:
        if original.streams.audio:
            assert stream_hash(source)==stream_hash(dest),"AAC packet content changed"
    return {"source":str(source),"dest":str(dest),"width":w,"height":h,"sourceBytes":source.stat().st_size,
            "destBytes":dest.stat().st_size,"sourceSha":sha(source),"destSha":sha(dest),
            "passthrough":passthrough,"sourceFit":source_fit,"encodeAttempts":attempts,"frames":frames}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",type=Path);p.add_argument("out",type=Path)
    p.add_argument("--model",type=Path,required=True)
    p.add_argument("--strength",type=float,default=1.0)
    p.add_argument("--control",action="store_true")
    p.add_argument("--exact-silent-copy",action="store_true")
    p.add_argument("--crf",type=float,default=20)
    p.add_argument("--cap-kbps",type=int,default=0)
    p.add_argument("--source-fit",action="store_true")
    p.add_argument("--roi-bias",type=int,choices=(20,28,32,40,48),default=32)
    a=p.parse_args()
    with create_detector(a.model) as detector:
        m=render(a.source,a.out,detector,strength=0 if a.control else a.strength,
                 crf=a.crf,cap_kbps=a.cap_kbps,passthrough=a.exact_silent_copy,source_fit=a.source_fit,roi_bias=a.roi_bias)
    a.out.with_suffix(".mouth-detail.json").write_text(json.dumps(m,separators=(",",":"))+"\n")
    print(f"{m['source']}: {sum(r['changedPixels']>0 for r in m['frames'])}/{len(m['frames'])} edited frames; {m['sourceBytes']} -> {m['destBytes']} B",flush=True)


if __name__=="__main__":
    main()
