"""Offline evaluation only: Oxford SyncNet V2 LSE-C/D, common MediaPipe crops.

Pairwise distance aggregation and inputs follow Chung & Zisserman's official
SyncNet evaluator (MIT code). We use fixed reference-derived crops instead of
the independent S3FD detector. The pretrained SyncNet weights are research-only;
this script never copies those weights to any release or repository.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import time

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE/"deps"))
sys.path.insert(0,str(HERE/"lse-deps"))
import av
import cv2
import mediapipe as mp
import numpy as np
from scipy.signal import resample_poly,medfilt
import torch

SYNC_SHA="961e8696f888fce4f3f3a6c3d5b3267cf5b343100b238e79b2659bff2c605442"
FACE_SHA="64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
FROZEN=("intro-day","understand","sorry","good-night")
EXTRA=("general-01","food-01","goodbye-01","persona-01","sadness-01","work-02")

def digest(path):
    with path.open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()

def audio(path):
    pieces=[]
    with av.open(str(path)) as mux:
        for f in mux.decode(audio=0):
            if f.sample_rate!=48000 or len(f.layout.channels)!=1: raise ValueError("expected one 48 kHz mono track")
            x=f.to_ndarray().reshape(-1)
            if np.issubdtype(x.dtype,np.integer):
                x=x.astype(np.float32)/float(1<<(8*x.dtype.itemsize-1))
            pieces.append(x.astype(np.float32,copy=False))
    if not pieces: raise ValueError("empty audio")
    return np.rint(resample_poly(np.concatenate(pieces),1,3)*32768.).clip(-32768,32767).astype(np.int16)

def packet_fingerprint(path):
    h=hashlib.sha256()
    with av.open(str(path)) as mux:
        for p in mux.demux(audio=0):
            if p.pts is None or not p.size: continue
            h.update(f"{p.pts},{p.dts},{p.duration},{p.time_base},{p.size};".encode())
            h.update(bytes(p))
    return h.hexdigest()

def frames(path):
    with av.open(str(path)) as mux:
        v=mux.streams.video[0]
        if (v.codec_context.width,v.codec_context.height,v.average_rate)!=(720,1280,25):
            raise ValueError("expected canonical HD 25 fps")
        v.codec_context.thread_count=2
        for i,fr in enumerate(mux.decode(video=0)):
            if fr.pts is None or abs(float(fr.pts*fr.time_base)-i/25)>.001: raise ValueError("irregular video PTS")
            yield fr.to_ndarray(format="bgr24")

def track_ref(source, landmarker):
    points=[]
    for frame in frames(source):
        h,w=frame.shape[:2]
        r=cv2.cvtColor(cv2.resize(frame,(360,640),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2RGB)
        det=landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(r)))
        if not det.face_landmarks:
            points.append(None)
            continue
        p=det.face_landmarks[0]
        left,right,top,bottom=p[234].x*w,p[454].x*w,p[10].y*h,p[152].y*h
        midx,midy=np.mean([p[j].x for j in [13,14,61,291]])*w,np.mean([p[j].y for j in [13,14,61,291]])*h
        mw=abs(p[291].x-p[61].x)*w
        if left>right: left,right=right,left
        hx=(left+right)*.5
        hy=(top+bottom)*.5
        s=max(right-left,bottom-top)*.5
        if s<35 or mw<17:
            points.append(None); continue
        points.append((hx,hy,s,midx,midy,mw))
    known=[i for i,p in enumerate(points) if p is not None]
    if not points or len(known)<.90*len(points): raise ValueError("unreliable fixed reference track")
    x=np.arange(len(points))
    tr=np.stack([np.interp(x,known,[points[i][j] for i in known]) for j in range(6)],axis=1)
    # Replicating edges avoids invalid zero crop with a median filter.
    for j in range(tr.shape[1]):
        tr[:,j]=medfilt(np.pad(tr[:,j],(6,6),mode="edge"),kernel_size=13)[6:-6]
    return tr

def image_crops(path, track):
    lse=[]; mouth=[]
    for i,im in enumerate(frames(path)):
        if i>=len(track): raise ValueError("candidate frame count exceeds reference")
        x,y,s,mx,my,mw=track[i]
        # SyncNet's crop has horizontal +/-1.4s and vertical [-s,+1.8s].
        scale=224/(2.8*s)
        affine=np.array([[scale,0,(1.4*s-x)*scale],[0,scale,(s-y)*scale]],np.float32)
        lse.append(cv2.warpAffine(im,affine,(224,224),flags=cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_CONSTANT,borderValue=(110,110,110)))
        # Quality proxies share a narrower reference lip crop.
        scale=64/(mw*1.6)
        gray=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
        affine=np.array([[scale,0,32-mx*scale],[0,scale,24-my*scale]],np.float32)
        mouth.append(cv2.warpAffine(gray,affine,(64,48),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101))
    if len(lse)!=len(track): raise ValueError("candidate shortened relative to reference")
    return np.stack(lse),np.stack(mouth)

def sound_features(samples):
    import python_speech_features
    return torch.from_numpy(python_speech_features.mfcc(samples,16000).T.copy()).float()[None,None]

def distances(v,a,shift=15):
    padded=torch.nn.functional.pad(a,(0,0,shift,shift))
    z=[]
    for i in range(-shift,shift+1):
        z.append(torch.nn.functional.pairwise_distance(v,padded[(i+shift):(i+shift+len(v))]).mean())
    z=torch.stack(z)
    d,idx=torch.min(z,0)
    return dict(lseC=round(float(torch.median(z)-d),4),lseD=round(float(d),4),offsetFrames=int(shift-idx),
                euclideanAtZeroLag=round(float(z[shift]),4),windows=len(v))

def analyze(net,im,samples,cc):
    n=min(len(im),len(samples)//640)-5
    if n<9: raise ValueError("too short for meaningful LSE window")
    arr=torch.from_numpy(im).permute(3,0,1,2).float()[None,...]
    v=[];a=[]
    with torch.inference_mode():
        for i in range(0,n,12):
            idx=range(i,min(n,i+12))
            vi=torch.cat([arr[:,:,j:j+5] for j in idx])
            ai=torch.cat([cc[:,:,:,4*j:4*j+20] for j in idx])
            v.append(net.forward_lip(vi))
            a.append(net.forward_aud(ai))
    return distances(torch.cat(v),torch.cat(a))

def quality(mouth):
    # Fixed high-frequency diagnostics, not a human sharpness/flicker verdict.
    x=mouth.astype(np.float32)/255.
    clips=x[:,8:40,9:55]
    grads=np.stack([np.sqrt(cv2.Sobel(v,cv2.CV_32F,1,0,ksize=3)**2+cv2.Sobel(v,cv2.CV_32F,0,1,ksize=3)**2) for v in clips])
    high=np.stack([v-cv2.GaussianBlur(v,(5,5),.85) for v in clips])
    if len(high)>1:
        delta=np.mean(np.abs(np.diff(high,axis=0)),axis=(1,2))
    else: delta=np.zeros(1,dtype=float)
    return dict(mouthGradientP90=round(float(np.median(np.quantile(grads,.90,axis=(1,2)))),5),
                mouthHighFrequencyMedian=round(float(np.median(np.abs(high).mean((1,2)))),6),
                mouthTemporalHighFrequencyMedian=round(float(np.median(delta)),6),
                mouthTemporalHighFrequencyP95=round(float(np.quantile(delta,.95)),6))

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--packs",type=Path,required=True)
    p.add_argument("--face",type=Path,required=True)
    p.add_argument("--weights",type=Path,default=HERE/"syncnet_v2.model")
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--candidate",action="append",default=[],help="NAME=directory with portrait/file")
    p.add_argument("--candidate-only",action="store_true")
    p.add_argument("--limit",type=int)
    a=p.parse_args()
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    if digest(a.weights)!=SYNC_SHA or digest(a.face)!=FACE_SHA:
        raise ValueError("unverified SyncNet/MediaPipe weights")
    spec=importlib.util.spec_from_file_location("syncnet_upstream",HERE/"code/eval/syncnet/syncnet.py")
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    model=mod.S().eval()
    src=torch.load(a.weights,map_location="cpu",weights_only=True)
    own=model.state_dict()
    miss=set(own)-set(src)
    if any(not x.endswith("num_batches_tracked") for x in miss): raise ValueError(f"unmatched original weight keys: {miss}")
    result=model.load_state_dict(src,strict=False)
    if result.unexpected_keys: raise ValueError(result)
    opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(a.face)),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,min_face_detection_confidence=.45)
    tracker=mp.tasks.vision.FaceLandmarker.create_from_options(opts)
    datasets={**({} if a.candidate_only else {"current":a.packs}),
              **{name:Path(path) for name,path in map(lambda x:x.split("=",1),a.candidate)}}
    items=[]
    for who in ("mira","marko"):
        portrait=who+"-1"
        manifest=json.loads((a.packs/portrait/"manifest.json").read_bytes())
        by={q["id"]:q for q in manifest["phrases"]}
        ids=[*FROZEN,*(f"rich-{who}-{i}" for i in EXTRA)]
        items.extend((portrait,by[x]) for x in ids)
    if a.limit is not None: items=items[:a.limit]
    a.out.parent.mkdir(parents=True,exist_ok=True)
    track_cache=a.out.parent/"fixed-lse-tracks"
    track_cache.mkdir(exist_ok=True)
    rows=[]
    for portrait,q in items:
        source=a.packs/portrait/q["file"]
        if digest(source)!=q["sha256"]: raise ValueError("source changed")
        cache=track_cache/(q["sha256"]+".npy")
        if cache.exists(): tr=np.load(cache,allow_pickle=False)
        else:
            tr=track_ref(source,tracker)
            np.save(cache,tr,allow_pickle=False)
        samples=audio(source)
        cc=sound_features(samples)
        good=packet_fingerprint(source)
        for label,base in datasets.items():
            f=base/portrait/q["file"]
            if not f.is_file(): continue
            try:
                if packet_fingerprint(f)!=good: raise ValueError("candidate did not preserve original AAC packets/timing")
                t=time.perf_counter()
                im,lip=image_crops(f,tr)
                r={**analyze(model,im,samples,cc),**quality(lip),"seconds":round(time.perf_counter()-t,3)}
            except ValueError as ex: r={"error":str(ex)}
            row={"method":label,"portrait":portrait,"id":q["id"],"sha256":digest(f),**r}
            rows.append(row)
            print(json.dumps(row,ensure_ascii=False),flush=True)
            a.out.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"Finished {len(rows)} clip metrics",flush=True)
if __name__=="__main__":
    main()
