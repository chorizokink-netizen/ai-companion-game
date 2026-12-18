"""MuseTalk 1.5 inference using exact local audio and a MediaPipe face crop."""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
__import__("sys").path.insert(0,str(Path(__file__).resolve().parent))
import sys
import time
from corpus import select,sha

WEIGHTS={
    "muse/unet.pth":"7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007",
    "vae/diffusion_pytorch_model.safetensors":"a1d993488569e928462932c8c38a0760b874d166399b14414135bd9c42df5815",
    "whisper/model.safetensors":"7ebd0e69e78190ffe1438491fa05cc1f5c1aa3a4c4db3bc1723adbb551ea2395",
}

def init(a):
    sys.path[:0]=[str(a.deps),str(a.musetalk),str(a.repo/"tools"),str(a.repo/"status/review/neural-voice")]
    import torch
    import cv2
    import numpy as np
    import mediapipe as mp
    from diffusers import UNet2DConditionModel,AutoencoderKL
    from transformers import WhisperModel,WhisperFeatureExtractor
    from musetalk.models.unet import PositionalEncoding
    import audit_neural_voice as audio
    import render_neural_pack_hd as hd
    if not torch.cuda.is_available():
        raise ValueError("Expected RTX CUDA")
    if audio.sha(a.landmarker)!=audio.LANDMARK_HASH:
        raise ValueError("Landmarker checkpoint mismatch")
    for p,h in WEIGHTS.items():
        if sha(a.weights/p)!=h:
            raise ValueError(f"Unverified model {p}")
    torch.set_num_threads(2)
    cv2.setNumThreads(1)
    device=torch.device("cuda")
    dt=torch.float16
    config=json.loads((a.weights/"muse/musetalk.json").read_bytes())
    # Meta init eliminates the duplicate 3.4 GB CPU allocation. Only
    # tensors from the explicitly pinned checkpoint are accepted.
    with torch.device("meta"):
        unet=UNet2DConditionModel(**config)
    w=torch.load(a.weights/"muse/unet.pth",map_location="cpu",weights_only=True,mmap=True)
    unet.load_state_dict(w,strict=True,assign=True)
    unet=unet.to(device=device,dtype=dt).eval()
    del w
    vae=AutoencoderKL.from_pretrained(a.weights/"vae",local_files_only=True,use_safetensors=True,
                                      torch_dtype=dt).to(device).eval()
    ww=WhisperModel.from_pretrained(a.weights/"whisper",local_files_only=True,use_safetensors=True,
                                     torch_dtype=dt).to(device).eval()
    mel=WhisperFeatureExtractor.from_pretrained(a.weights/"whisper",local_files_only=True)
    pe=PositionalEncoding(d_model=384).to(device=device,dtype=dt).eval()
    ops=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(a.landmarker)),
          num_faces=1,min_face_detection_confidence=.55,min_face_presence_confidence=.55,
          running_mode=mp.tasks.vision.RunningMode.IMAGE)
    mark=mp.tasks.vision.FaceLandmarker.create_from_options(ops)
    return torch,cv2,np,mp,hd,audio,unet,vae,ww,mel,pe,mark,device,dt

def audio_prompts(pcm,n,env):
    torch,_,np,_,_,audio,_,_,ww,mel,_,_,device,dt=env
    y=audio.resample_poly(pcm,1,3)
    if len(y)>30*16000:
        raise ValueError("Unexpected >30s utterance")
    feat=mel(y,sampling_rate=16000,return_tensors="pt").input_features.to(device=device,dtype=dt)
    states=ww.encoder(feat,output_hidden_states=True).hidden_states
    # Official MuseTalk window: ten 50 Hz Whisper tokens, five layers.
    z=torch.stack(states,dim=2)[0,:math.floor(len(y)*50/16000)]
    z=torch.cat((z.new_zeros((4,*z.shape[1:])),z,z.new_zeros((20,*z.shape[1:]))))
    return torch.stack([z[2*i:2*i+10].reshape(-1,384) for i in range(n)])

def locate(frame,env,args):
    _,cv2,np,mp,_,_,_,_,_,_,_,mark,_,_=env
    small=cv2.resize(frame,(360,640),interpolation=cv2.INTER_AREA)
    res=mark.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(small)))
    if not res.face_landmarks:
        return None
    h,w=frame.shape[:2]
    pts=np.asarray([(p.x*w,p.y*h) for p in res.face_landmarks[0]],np.float32)
    outline=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
    l=pts[outline]
    x0=float(l[:,0].min());x1=float(l[:,0].max())
    nose=float(pts[5,1]); chin=float(pts[152,1])
    y0=max(0.,2*nose-chin);y1=min(h-1.,chin+10.)
    c=(pts[61]+pts[291])*.5
    width=float(np.linalg.norm(pts[291]-pts[61]))
    if args.profile=="wide":
        dx=(x1-x0)*.06
        x0-=dx;x1+=dx;y1=min(h-1.,y1+6)

    # bbox_shift moves the vertical crop anchor (relative to native face height).
    if args.crop != 1.0 or args.bbox_shift:
        mid=(x0+x1)*.5
        half=(x1-x0)*.5*args.crop
        x0,x1=mid-half,mid+half
        h0=y1-y0
        anchor=y0+.50*h0+args.bbox_shift*h0
        y0,y1=anchor-.5*args.crop*h0,anchor+.5*args.crop*h0
    return np.array([x0,y0,x1,y1,*c,width],np.float32)

def render(src,out,args,env):
    torch,cv2,np,mp,hd,audio,unet,vae,ww,mel,pe,mark,device,dt=env
    def frames():
        with audio.av.open(str(src)) as f:
            for v in f.decode(video=0):
                yield v.to_ndarray(format="rgb24")
    first=[]
    last=None
    for frame in frames():
        v=locate(frame,env,args)
        first.append(v)
        if v is not None:last=v
    n=len(first)
    if not n or last is None or sum(v is None for v in first)>.04*n:
        raise ValueError("Insufficient landmarks for stable file")
    arr=np.array([v if v is not None else last for v in first])
    # Zero-phase three-frame smoothing reduces subpixel crop and alpha jitter.
    ex=np.pad(arr,((1,1),(0,0)),mode="edge")
    arr=.20*ex[:-2]+.60*arr+.20*ex[2:]
    pcm,aa=audio.audio(src)
    if pcm is None or aa["audioStartMs"]!=0:
        raise ValueError("Expected unshifted exact driving AAC")
    t0=time.perf_counter()
    # Positive lead supplies later audio to a visual frame. Original AAC unchanged.
    extra=abs(args.lead)//40
    all_prompts=audio_prompts(pcm,n+extra,env)
    indices=(torch.arange(n,device=device)+args.lead//40).clamp(min=0,max=n+extra-1)
    prompts=all_prompts[indices]
    def generate():
        batch=[]; index=0
        def emit(start,subset):
            crops=[]; bounds=[]
            for j,rgb in enumerate(subset):
                x0,y0,x1,y1=map(round,arr[start+j,:4])
                x0=max(0,x0);x1=min(720,x1);y0=max(0,y0);y1=min(1280,y1)
                if x1-x0<50 or y1-y0<60:
                    raise ValueError("Implausible face crop")
                z=rgb[y0:y1,x0:x1]
                crops.append(cv2.resize(z,(256,256),interpolation=cv2.INTER_LANCZOS4))
                bounds.append((x0,y0,x1,y1))
            clean=torch.as_tensor(np.asarray(crops),device=device).permute(0,3,1,2).to(dt)/127.5-1.
            masked=clean.clone(); masked[:,:,128:,:]=-1.
            # Posterior modes suppress random per-frame texture noise.
            both=vae.encode(torch.cat([masked,clean],dim=0)).latent_dist.mode()*vae.config.scaling_factor
            lat=torch.cat(both.chunk(2),dim=1)
            t=torch.zeros(1,device=device,dtype=torch.long)
            target=prompts[start:start+len(subset)]
            pred=unet(lat,t,encoder_hidden_states=pe(target)).sample
            result=vae.decode(pred/vae.config.scaling_factor).sample
            result=((result/2+.5).clamp(0,1)*255).round().to(torch.uint8).permute(0,2,3,1).cpu().numpy()
            for j,(rgb,rd,box) in enumerate(zip(subset,result,bounds)):
                x0,y0,x1,y1=box
                src_rect=rgb[y0:y1,x0:x1]
                rd=cv2.resize(rd,(x1-x0,y1-y0),interpolation=cv2.INTER_CUBIC)
                xx,yy=np.meshgrid(np.arange(x0,x1,dtype=np.float32),np.arange(y0,y1,dtype=np.float32))
                cx,cy,mw=arr[start+j,4:]
                # Preserve background, eyes and most skin; a smooth envelope
                # covers the complete lower-lip and teeth motion, not only its center.
                rx=mw*(1.02 if args.profile=="wide" else .85)
                ry=mw*(.68 if args.profile=="wide" else .62)
                rad=np.sqrt(((xx-cx)/rx)**2+((yy-cy-.018*mw)/ry)**2)
                alpha=np.clip((1-rad)/.40,0.,1.)
                alpha=alpha*alpha*(3-2*alpha)
                if args.mask=="core":
                    rr=np.sqrt(((xx-cx)/(.91*mw))**2+((yy-cy-.06*mw)/(.54*mw))**2)
                    alpha=np.clip((1-rr)/.36,0.,1.)
                    alpha=alpha*alpha*(3-2*alpha)
                if args.local_detail:
                    # Bounded deterministic high-frequency lift only where mouth blends.
                    low=cv2.GaussianBlur(rd,(0,0),.9)
                    detail=np.clip(rd.astype(np.float32)-low.astype(np.float32),-16,16)
                    rd=np.clip(rd+args.local_detail*detail,0,255)
                if getattr(args,'restorer',None) is not None:
                    rd=args.restorer(rd,alpha)
                a=alpha[...,None]
                # Always preserve original during the quiet intro/tail; avoid a hard join.
                ms=(start+j)*40
                w=max(0.,min(1.,(ms-aa["speechStartMs"]+110)/100,(aa["speechEndMs"]+115-ms)/100))
                rgb[y0:y1,x0:x1]=np.rint(src_rect*(1-a*w)+rd*a*w).clip(0,255).astype(np.uint8)
                yield rgb
        for rgb in frames():
            batch.append(rgb)
            if len(batch)==args.batch:
                yield from emit(index,batch);index+=len(batch);batch=[]
        if batch:
            yield from emit(index,batch)
    with torch.inference_mode():
        out.parent.mkdir(parents=True,exist_ok=True)
        size,digest=hd.encode(out,src,None,generate(),True,"nvenc-tight")
    return {"frames":n,"decodedLandmarks":sum(v is not None for v in first),"seconds":round(time.perf_counter()-t0,3),
            "bytes":size,"sha256":digest,"audioExact":True,"profile":args.profile}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("repo","musetalk","weights","deps","landmarker","out"):
        p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--profile",choices=["tight","wide"],default="tight")
    p.add_argument("--batch",type=int,default=3)
    p.add_argument("--limit",type=int)
    p.add_argument("--all",action="store_true")
    p.add_argument("--ids",nargs="*")
    p.add_argument("--lead",type=int,choices=range(-120,121,40),default=0)
    p.add_argument("--crop",type=float,default=1.0)
    p.add_argument("--bbox-shift",type=float,default=0.0)
    p.add_argument("--mask",choices=["tight","core"],default="tight")
    p.add_argument("--local-detail",type=float,default=0.0)
    p.add_argument("--grid",type=Path)
    p.add_argument("--calibration",action="store_true")
    a=p.parse_args()
    env=init(a)
    import copy
    variants=json.loads(a.grid.read_bytes()) if a.grid else [{"label":None}]
    for item in variants:
        b=copy.copy(a)
        for k,v in item.items():
            if k not in ('label','lead','crop','bbox_shift','mask','local_detail'):
                raise ValueError(f"Unknown variant key: {k}")
            if k!='label': setattr(b,k,v)
        if b.lead not in range(-120,121,40) or not(.75<=b.crop<=1.05 and abs(b.bbox_shift)<=.12 and 0<=b.local_detail<=.8):
            raise ValueError("Variant parameter out of range")
        if item['label']:
            if not item['label'].replace('-','').isalnum(): raise ValueError("Bad variant label")
            b.out=a.out/item['label']
        run_variant(b,env)

def run_variant(a,env):
    out=[]
    for e in select(a.repo,a.all):
        if a.calibration and not (e["id"] in ('intro-day','sorry') or e["id"].endswith(('general-01','goodbye-01','sadness-01'))):
            continue
        if a.ids and e["id"] not in a.ids:
            continue
        if a.limit is not None and len(out)>=a.limit:
            break
        ident=e["portraitId"]
        src=a.repo/"public/neural-packs/v4"/ident/e["file"]
        dest=a.out/ident/e["file"]
        q=render(src,dest,a,env)
        q.update(leadMs=a.lead,bboxShift=a.bbox_shift,crop=a.crop,mask=a.mask,localDetail=a.local_detail)
        out.append({"portraitId":ident,"id":e["id"],"inputSha256":e["sha256"],**q})
        print(ident,e["id"],q,flush=True)
    a.out.mkdir(parents=True,exist_ok=True)
    (a.out/"render.json").write_bytes((json.dumps(out,ensure_ascii=False,indent=2)+"\n").encode())
if __name__=="__main__":
    main()
