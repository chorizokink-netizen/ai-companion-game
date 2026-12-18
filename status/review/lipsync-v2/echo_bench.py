#!/usr/bin/env python3
"""EchoMimic V1 accelerated speech comparison on the frozen V4 set.

Uses source VF 25fps and exact remuxed AAC in final fMP4. Generates only a
blended lower-face insert; the reference image and all background motion come
from the exact source clip. For 8GB cards the configured crop is 256px/4 frames.
"""
from __future__ import annotations
import argparse, gc, hashlib, json, os, sys, time
from pathlib import Path
from fractions import Fraction

ROOT=Path(__file__).resolve().parent
for p in (ROOT/"small-deps", ROOT/"deps", ROOT/"EchoMimic"):
    sys.path.insert(0,str(p))

import numpy as np
import av, cv2, mediapipe as mp
import torch
from PIL import Image

FPS=25
WIDTH=720
HEIGHT=1280
RATE=16000
PINNED_ECHO="987c98d1d00a5fd062c5f087719af663fa90bc53"
WEIGHTS={
 "reference_unet.pth":"4328ffff95c910c1d058196b4023a9146a1f53c168cc090d84e1d5c4de85c376",
 "denoising_unet_acc.pth":"d2b67a23b4498ea6f2fa93838cd5aa34edebc09f7fdad37663a08494dba4941e",
 "motion_module_acc.pth":"2d28fc12c12cf08ff1314d90f57a269f895635e6ce89b004f3eb1b2772568094",
 "face_locator.pth":"450520aa3a2aeaefd9a27fa819c7c52d7b32de30e428bd998707be4676d15e55",
 "sd-vae-ft-mse/diffusion_pytorch_model.safetensors":"a1d993488569e928462932c8c38a0760b874d166399b14414135bd9c42df5815",
 "audio_processor/whisper_tiny.pt":"65147644a518d12f04e32d6f3b26facc3f8dd46e5390956a9424a650c0ce22b9",
}
WEIGHT_BYTES=(3262322201,3400035045,1817900817,4350203,334643276,75572083)
KEYS=[33,263,1,61,291,13,14]
FROZEN=("intro-day","understand","sorry","good-night")
RICH=("general-01","food-01","goodbye-01","persona-01","sadness-01","work-02")

def sha(path):
    with path.open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()

def validate_weights(root):
    for rel,expected in WEIGHTS.items():
        p=root/rel
        if not p.is_file(): raise RuntimeError(f"Missing checkpoint: {p}")
        if sha(p)!=expected: raise RuntimeError(f"Checkpoint hash mismatch: {p}")

def read_weights(p,mmap=True):
    try:
        o=torch.load(p,weights_only=True,map_location="cpu",mmap=mmap)
    except RuntimeError as e:
        if not mmap or "mmap" not in str(e): raise
        o=torch.load(p,weights_only=True,map_location="cpu")
    if "state_dict" in o and isinstance(o["state_dict"],dict):
        o=o["state_dict"]
    return o

def apply_net(model, states, device=None):
    expect=model.state_dict()
    rem={}
    for key,p in expect.items():
        for state in states:
            w=state.get(key)
            if isinstance(w,torch.Tensor) and tuple(w.shape)==tuple(p.shape):
                rem[key]=w if device is None else w.to(device=device,dtype=torch.float16 if torch.is_floating_point(w) else w.dtype)
                break
    missing=set(expect)-set(rem)
    if missing:
        s=sorted(missing)
        raise RuntimeError(f"{type(model).__name__} misses {len(missing)} tensors: {s[:12]}")
    if device is not None:
        model.load_state_dict(rem,strict=True,assign=True)
        model.eval().requires_grad_(False)
    return model

def init_nets(weights,device=None):
    from accelerate import init_empty_weights
    from omegaconf import OmegaConf
    from src.models.unet_2d_condition import UNet2DConditionModel
    from src.models.unet_3d_echo import EchoUNet3DConditionModel
    cfgpath=weights/"sd-image-variations-diffusers/unet/config.json"
    cfg=json.loads(cfgpath.read_text("utf-8"))
    cfgpipe=OmegaConf.load(ROOT/"EchoMimic/configs/inference/inference_v2.yaml")
    with init_empty_weights(include_buffers=False):
        reference=UNet2DConditionModel.from_config(cfg)
    apply_net(reference,[read_weights(weights/"reference_unet.pth")],device)
    unet3_cfg=dict(cfg)
    unet3_cfg["_class_name"]=EchoUNet3DConditionModel.__name__
    unet3_cfg["down_block_types"]=["CrossAttnDownBlock3D"]*3+["DownBlock3D"]
    unet3_cfg["up_block_types"]=["UpBlock3D"]+["CrossAttnUpBlock3D"]*3
    unet3_cfg["mid_block_type"]="UNetMidBlock3DCrossAttn"
    with init_empty_weights(include_buffers=False):
        denoise=EchoUNet3DConditionModel.from_config(unet3_cfg,**OmegaConf.to_container(cfgpipe.unet_additional_kwargs))
    apply_net(denoise,[read_weights(weights/"denoising_unet_acc.pth"),read_weights(weights/"motion_module_acc.pth")],device)
    return reference,denoise,cfgpipe

class AFeat:
    """Same EchoMimic Whisper tiny hidden states; no transcoding or ASR tokenizer."""
    def __init__(self, path):
        from src.models.whisper.whisper.model import ModelDimensions,Whisper
        from src.models.whisper.audio2feature import Audio2Feature
        ckpt=read_weights(path)
        self.model=Whisper(ModelDimensions(**ckpt["dims"]))
        self.model.load_state_dict(ckpt["model_state_dict"],strict=True)
        self.model.eval().requires_grad_(False)
        self.slicer=object.__new__(Audio2Feature)
    @torch.inference_mode()
    def audio2feat(self, waveform):
        from src.models.whisper.whisper.audio import log_mel_spectrogram,pad_or_trim,N_FRAMES,HOP_LENGTH
        if len(waveform)>30*RATE: raise ValueError("Clip exceeds 30s")
        mel=pad_or_trim(log_mel_spectrogram(waveform),N_FRAMES).unsqueeze(0)
        _,x=self.model.encoder(mel,include_embeddings=True)
        return x[0].transpose(1,0,2)[:len(waveform)//(HOP_LENGTH*2)]
    def feature2chunks(self, *a, **k):
        return self.slicer.feature2chunks(*a, **k)

def make_pipe(weights):
    from diffusers import AutoencoderKL,DDIMScheduler
    from omegaconf import OmegaConf
    from src.models.face_locator import FaceLocator
    from src.pipelines.pipeline_echo_mimic_acc import Audio2VideoPipeline
    reference,denoise,cfg=init_nets(weights,"cuda")
    vae=AutoencoderKL.from_pretrained(weights/"sd-vae-ft-mse",local_files_only=True,
        use_safetensors=True,torch_dtype=torch.float16).eval().requires_grad_(False)
    face=FaceLocator(320,conditioning_channels=1,block_out_channels=(16,32,96,256))
    face.load_state_dict(read_weights(weights/"face_locator.pth"),strict=True)
    face.eval().requires_grad_(False)
    audio=AFeat(weights/"audio_processor/whisper_tiny.pt")
    scheduler=DDIMScheduler(**OmegaConf.to_container(cfg.noise_scheduler_kwargs))
    pipe=Audio2VideoPipeline(vae=vae,reference_unet=reference,denoising_unet=denoise,
           audio_guider=audio,face_locator=face,scheduler=scheduler)
    pipe.enable_vae_slicing()
    gc.collect()
    return pipe.to("cuda",dtype=torch.float16)

def pcm(path,n):
    res=av.AudioResampler(format="fltp",layout="mono",rate=RATE)
    pieces=[]
    with av.open(str(path)) as mux:
        for f in mux.decode(audio=0):
            for chunk in res.resample(f):
                pieces.append(chunk.to_ndarray().reshape(-1))
        for chunk in res.resample(None):
            pieces.append(chunk.to_ndarray().reshape(-1))
    if not pieces: raise ValueError(f"No source audio: {path}")
    samples=np.concatenate(pieces).astype(np.float32)
    target=n*RATE//FPS
    if abs(len(samples)-target)>RATE//10:
        raise ValueError(f"Source audio/video endpoints differ: {path}, {len(samples)}/{target}")
    # Restrict conditioning to the unchanged video timeline; extra silent
    # context lets official Whisper slicing emit exactly n output frames.
    return np.pad(samples[:target],(0,max(0,target-len(samples))+2*RATE//FPS))

def create_tracker(path):
    opt=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(path)),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,min_face_detection_confidence=.45,
        min_face_presence_confidence=.45)
    return mp.tasks.vision.FaceLandmarker.create_from_options(opt)

def detect(tracker,rgb):
    h,w=rgb.shape[:2]
    canvas=cv2.resize(rgb,(w//2,h//2),interpolation=cv2.INTER_AREA) if h>600 else rgb
    res=tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(canvas)))
    if not res.face_landmarks: return None
    return np.array([[i.x*w,i.y*h] for i in res.face_landmarks[0]],np.float32)

def profile(im,xyz,size):
    h,w=im.shape[:2]
    low=xyz.min(0);high=xyz.max(0)
    center=(low+high)*.5
    lens=max(high-low)
    crop_sz=int(np.clip(round(lens*1.65),96,min(h,w)))
    xa=int(np.clip(round(center[0]-crop_sz*.5),0,w-crop_sz))
    ya=int(np.clip(round(center[1]-crop_sz*.5),0,h-crop_sz))
    ref=cv2.resize(im[ya:ya+crop_sz,xa:xa+crop_sz],(size,size),interpolation=cv2.INTER_AREA)
    t=(xyz-[xa,ya])*(size/crop_sz)
    lo=t.min(0)-.12*(t.max(0)-t.min(0))
    hi=t.max(0)+.12*(t.max(0)-t.min(0))
    mask=np.zeros((size,size),np.float32)
    x0,y0=np.maximum(0,np.floor(lo).astype(int))
    x1,y1=np.minimum(size,np.ceil(hi).astype(int))
    mask[y0:y1,x0:x1]=1.
    return Image.fromarray(ref),mask

def patch(src,real,insert,pred):
    if real is None or pred is None: return src,False
    tr,_=cv2.estimateAffinePartial2D(pred[KEYS[:3]],real[KEYS[:3]],method=cv2.LMEDS)
    if tr is None: return src,False
    q=pred[KEYS[3:]]@tr[:,:2].T+tr[:,2]
    actual=real[KEYS[3:]]
    center=actual.mean(0)
    qcenter=q.mean(0)
    mw=float(np.linalg.norm(actual[1]-actual[0]))
    if mw<18 or np.linalg.norm(qcenter-center)>mw*.45: return src,False
    center=.67*center+.33*qcenter
    rx=mw*.90; ry=mw*.53
    h,w=src.shape[:2]
    x0=max(0,int(np.floor(center[0]-rx))); y0=max(0,int(np.floor(center[1]-ry)))
    x1=min(w,int(np.ceil(center[0]+rx))+1); y1=min(h,int(np.ceil(center[1]+ry))+1)
    if x1<=x0 or y1<=y0: return src,False
    local=tr.copy()
    local[:,2]-=[x0,y0]
    new=cv2.warpAffine(insert,local,(x1-x0,y1-y0),flags=cv2.INTER_LANCZOS4,borderMode=cv2.BORDER_REPLICATE)
    xx,yy=np.meshgrid(np.arange(x0,x1,dtype=np.float32),np.arange(y0,y1,dtype=np.float32))
    rr=np.sqrt(((xx-center[0])/rx)**2+((yy-center[1])/ry)**2)
    a=np.clip((1.-rr)/.32,0.,1.)
    a=a*a*(3.-2.*a)
    old=src[y0:y1,x0:x1].astype(np.float32)
    new=new.astype(np.float32)
    ring=(rr>.82)&(rr<.96)
    if ring.any():
        correction=np.clip(np.median((old-new)[ring],axis=0),-10.,10.)
        new=np.clip(new+correction,0,255)
    src[y0:y1,x0:x1]=np.rint(old*(1.-a[...,None])+new*a[...,None]).astype(np.uint8)
    return src,True

def find_cases(repo,only):
    packs=repo/"public/neural-packs/v4"
    items=[]
    for person in ("mira","marko"):
        portrait=person+"-1"
        sub=packs/portrait
        payload=json.loads((sub/"manifest.json").read_bytes())
        byid={p["id"]:p for p in payload["phrases"]}
        ids=(*FROZEN,*(f"rich-{person}-{r}" for r in RICH))
        for i in ids:
            if only and f"{portrait}/{i}" not in only: continue
            e=byid[i];source=sub/e["file"]
            if sha(source)!=e["sha256"]: raise RuntimeError(f"Source changed: {source}")
            items.append((portrait,e,source))
    return items

def source_count(src):
    with av.open(str(src)) as mux:
        stream=mux.streams.video[0]
        if (stream.codec_context.width,stream.codec_context.height,stream.average_rate)!=(WIDTH,HEIGHT,FPS):
            raise ValueError(f"Source shape or frame rate: {src}")
        count=0; im=None
        for frame in mux.decode(video=0):
            if frame.pts*frame.time_base!=Fraction(count,FPS): raise ValueError(f"Source video PTS: {src}")
            if count==0: im=frame.to_ndarray(format="rgb24")
            count+=1
    if not count: raise ValueError(f"No source video: {src}")
    return count,im

def render(pipe, tracker, package, case, outroot, size, steps, context, seed):
    person,item,source=case
    out=outroot/person/item["file"]
    out.parent.mkdir(parents=True,exist_ok=True)
    if out.exists(): raise ValueError(f"Choose fresh outputs; already exists: {out}")
    n,first=source_count(source)
    pts=detect(tracker,first)
    if pts is None: raise ValueError(f"No face in initial reference: {source}")
    ref,mask=profile(first,pts,size)
    tmask=torch.from_numpy(mask[None,None,None]).to("cuda",dtype=torch.float16)
    torch.cuda.reset_peak_memory_stats()
    then=time.perf_counter()
    waveform=pcm(source,n)
    gen=torch.Generator(device="cuda").manual_seed(seed)
    answer=pipe(ref,waveform,tmask,size,size,n,steps,1.0,
      generator=gen,context_frames=context,context_overlap=max(1,context//3),fps=FPS,
      output_type="np",interpolation_factor=1).videos
    if answer.shape!=(1,3,n,size,size):
        raise RuntimeError(f"Output shape not exact: {answer.shape} instead of {(1,3,n,size,size)}")
    if not np.all(np.isfinite(answer)): raise RuntimeError("EchoMimic returned NaN")
    pred=np.rint(np.clip(answer[0].transpose(1,2,3,0),0,1)*255.).astype(np.uint8)
    ms=round((time.perf_counter()-then)*1000,1)
    mem=round(torch.cuda.max_memory_reserved()/2**20,1)
    del answer
    count=0
    def frames():
        nonlocal count
        with av.open(str(source)) as mux:
            for i,frame in enumerate(mux.decode(video=0)):
                rgb=frame.to_ndarray(format="rgb24")
                rgb,ok=patch(rgb,detect(tracker,rgb),pred[i],detect(tracker,pred[i]))
                count+=ok
                yield rgb
    b,hsh=package.encode(out,source,None,frames(),True,"nvenc-tight")
    if count/n<.85:
        out.unlink()
        raise RuntimeError(f"Only {count}/{n} composites valid; output withdrawn")
    return {"portrait":person,"id":item["id"],"frames":n,"patchedFrames":count, "sourceSha":item["sha256"],
          "sha256":hsh,"bytes":b,"generationMs":ms,"peakCudaReservedMiB":mem,"audioExact":True}

def main():
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--repo",type=Path,required=True)
    arg.add_argument("--landmarker",type=Path,required=True)
    arg.add_argument("--out",type=Path,required=True)
    arg.add_argument("--weights",type=Path,default=ROOT/"weights")
    arg.add_argument("--which",action="append")
    arg.add_argument("--size",type=int,choices=(256,320,384),default=256)
    arg.add_argument("--steps",type=int,default=6)
    arg.add_argument("--context",type=int,default=4)
    arg.add_argument("--seed",type=int,default=420)
    arg.add_argument("--validate-paths",action="store_true")
    arg.add_argument("--resume",action="store_true")
    arg.add_argument("--cpu-load-test",action="store_true")
    opt=arg.parse_args()
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    cases=find_cases(opt.repo,opt.which)
    if not cases: raise ValueError("No frozen cases selected")
    print("Selected",len(cases),flush=True)
    if opt.validate_paths: return
    if opt.cpu_load_test:
        # The orchestrated preflight waits for SHA verification by the downloader.
        # For arbitrary paths, perform that verification here instead.
        if opt.weights.resolve()!=(ROOT/"weights").resolve() or not (ROOT/"echo-models.ready").is_file():
            validate_weights(opt.weights)
        reference,denoise,cfg=init_nets(opt.weights)
        print("All EchoMimic parameter tensors accounted for",sum(x.numel() for x in reference.parameters()),sum(x.numel() for x in denoise.parameters()),flush=True)
        return
    mark=ROOT/"echo-models.ready"
    prior=opt.out/"run.json"
    reuse_verified=False
    if opt.resume and mark.is_file() and prior.is_file() and opt.weights.resolve()==(ROOT/"weights").resolve():
        # This marker is written by the checksum-verifying downloader only;
        # the previous successful render ran the independent full SHA check.
        old=json.loads(prior.read_bytes())
        stamp=mark.stat().st_mtime_ns
        reuse_verified=any(r.get("audioExact") for r in old) and prior.stat().st_mtime_ns>=stamp and all(
            (opt.weights/r).stat().st_size==size and (opt.weights/r).stat().st_mtime_ns<=stamp
            for r,size in zip(WEIGHTS,WEIGHT_BYTES,strict=True))
    if not reuse_verified:
        validate_weights(opt.weights)
    else:
        print("Verified local checkpoint snapshot unchanged since successful pilot",flush=True)
    sys.path.insert(0,str(opt.repo/"tools"))
    import render_neural_pack_hd as package
    tracker=create_tracker(opt.landmarker)
    pipe=make_pipe(opt.weights)
    opt.out.mkdir(parents=True,exist_ok=True)
    manifest=opt.out/"run.json"
    previous={}
    if opt.resume and manifest.exists():
        previous={(row["portrait"],row["id"]):row for row in json.loads(manifest.read_bytes()) if row.get("audioExact")}
    records=list(previous.values())
    settings={"size":opt.size,"steps":opt.steps,"context":opt.context,"seed":opt.seed}
    for case in cases:
        key=case[0]+"/"+case[1]["id"]
        old=previous.get((case[0],case[1]["id"]))
        if old is not None:
            out=opt.out/case[0]/case[1]["file"]
            if old.get("settings")!=settings or old.get("sourceSha")!=case[1]["sha256"] or sha(out)!=old.get("sha256"):
                raise RuntimeError(f"Stale resume inputs: {key}")
            print(f"REUSED {key}",flush=True)
            continue
        try:
            row=render(pipe,tracker,package,case,opt.out,opt.size,opt.steps,opt.context,opt.seed)
        except Exception as exc:
            row={"key":key,"error":f"{type(exc).__name__}: {exc}"}
            if isinstance(exc,torch.cuda.OutOfMemoryError): torch.cuda.empty_cache()
        row["settings"]=settings
        records.append(row)
        print(json.dumps(row,ensure_ascii=False),flush=True)
        tmp=manifest.with_suffix(".tmp")
        tmp.write_text(json.dumps(records,indent=2)+"\n",encoding="utf-8")
        tmp.replace(manifest)
    if not any(r.get("audioExact") for r in records): raise RuntimeError("No valid clips")

if __name__=="__main__":
    main()
