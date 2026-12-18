"""Private 1.5 benchmark adapter for prerecorded fictional V4 portraits.

This uses ByteDance's upstream LatentSync UNet/DDIM procedure (Apache-2.0 code).
The pinned synthesis checkpoint is OpenRAIL++, hence benchmark-only here.
MediaPipe/cv2 alignment replaces InsightFace (no non-commercial face weights).
Original AAC is remuxed bit for bit; original picture is retained outside the edited mask.
"""
import argparse
import gc
import hashlib
import json
import os
import re
import sys
import time
import traceback
import types
from pathlib import Path

HERE=Path(__file__).resolve().parent
for d in ["code","tv-deps","deps"]:
    sys.path.insert(0,str(HERE/d))

def pin(p, expected):
    with p.open("rb") as f:
        actual=hashlib.file_digest(f,"sha256").hexdigest()
    if actual!=expected:
        raise ValueError(f"{p}: SHA-256 mismatch {actual}")
    return actual

def arguments():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo",type=Path,required=True)
    p.add_argument("--vae",type=Path,required=True)
    p.add_argument("--face",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--profile",choices=["compact","native"],default="compact")
    p.add_argument("--frames",type=int)
    p.add_argument("--steps",type=int,default=20)
    p.add_argument("--guidance",type=float,default=1.0)
    p.add_argument("--limit",type=int)
    p.add_argument("--ids",nargs="*")
    p.add_argument("--preflight",action="store_true")
    p.add_argument("--load-cpu",action="store_true")
    p.add_argument("--meta-smoke",action="store_true",help="Validate upstream numeric config and one shape-only U-Net forward without CUDA")
    p.add_argument("--clip-timeout",type=float,default=300.,help="Stop only the active clip once this wall time is exceeded")
    p.add_argument("--full-marker",type=Path,help="If explicitly signalled after passed pilot, continue remaining frozen corpus without unloading GPU")
    p.add_argument("--full-marker-timeout",type=float,default=90.)
    p.add_argument("--wait-file",type=Path,help="Load and validate on CPU; wait for explicit GPU slot marker before touching CUDA")
    return p.parse_args()

def corpus(pack_dir):
    base=("intro-day","understand","sorry","good-night")
    extra=("general-01","food-01","goodbye-01","persona-01","sadness-01","work-02")
    pairs=[]
    for person in ("mira","marko"):
        portrait=person+"-1"
        manifest=json.loads((pack_dir/portrait/"manifest.json").read_bytes())
        d={q["id"]:q for q in manifest["phrases"]}
        for q in [*base,*(f"rich-{person}-{i}" for i in extra)]:
            pairs.append((portrait,d[q]))
    return pairs

def load_impl(repo):
    os.environ.setdefault("HF_HUB_OFFLINE","1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE","1")
    os.environ.setdefault("OMP_NUM_THREADS","1")
    import av
    import cv2
    import mediapipe as mp
    import numpy as np
    import torch
    import yaml
    from einops import rearrange
    from scipy.signal import resample_poly
    from diffusers import AutoencoderKL, DDIMScheduler
    # Upstream util.py imports Decord, imageio, torchvision for command-line I/O.
    # The model code needs only this logging helper; PyAV handles exact AV timestamps.
    util=types.ModuleType("latentsync.utils.util")
    util.zero_rank_log=lambda logger,msg: logger.info(msg)
    sys.modules[util.__name__]=util
    from latentsync.models.unet import UNet3DConditionModel
    from latentsync.whisper.audio2feature import Audio2Feature
    sys.path.insert(0,str(repo/"tools"))
    import render_neural_pack_hd as hd
    return av,cv2,mp,np,torch,yaml,rearrange,resample_poly,AutoencoderKL,DDIMScheduler,UNet3DConditionModel,Audio2Feature,hd

def main():
    a=arguments()
    for p in (a.repo,a.vae,a.face,a.out):
        if not p.is_absolute():
            raise ValueError("Use absolute local paths")
    if a.frames is None:
        a.frames=8 if a.profile=="compact" else 16
    if not (1<=a.frames<=16 and 15<=a.steps<=50 and 1.0<=a.guidance<=3.0 and 30<=a.clip_timeout<=1800):
        raise ValueError("Frame/denoise settings out of benchmark range")
    av,cv2,mp,np,torch,yaml,rearrange,resample_poly,AutoencoderKL,DDIMScheduler,UNet,Audio2Feature,hd=load_impl(a.repo)
    torch.set_num_threads(2)
    cv2.setNumThreads(1)
    def validate_numbers(x, path="model"):
        if isinstance(x,str) and re.fullmatch(r"[+-]?(?:\d+|\d+\.\d+|\.\d+)(?:[eE][+-]?\d+)?",x):
            raise ValueError(f"{path} was parsed as a numeric string: {x!r}")
        if isinstance(x,dict):
            for k,v in x.items(): validate_numbers(v,f"{path}.{k}")
        if isinstance(x,list):
            for k,v in enumerate(x): validate_numbers(v,f"{path}[{k}]")
    from omegaconf import OmegaConf
    config=OmegaConf.to_container(OmegaConf.load(HERE/"code/configs/unet/stage2.yaml"),resolve=True)
    validate_numbers(config["model"])
    if not isinstance(config["model"].get("norm_eps"),(int,float)):
        raise ValueError("Non-numeric epsilon in parsed upstream config")
    if a.preflight or a.meta_smoke:
        print("preflight imports OK",torch.__version__,mp.__version__,av.__version__,f"norm_eps={config['model']['norm_eps']!r}",flush=True)
        if a.meta_smoke:
            with torch.device("meta"),torch.inference_mode():
                smoke=UNet.from_config(config["model"]).eval()
                z=smoke(torch.zeros((1,13,2,16,16)),torch.tensor(700),encoder_hidden_states=torch.zeros((2,50,384))).sample
                if tuple(z.shape)!=(1,4,2,16,16): raise ValueError(f"Unexpected meta output: {z.shape}")
                print(f"META_FORWARD_OK {tuple(z.shape)}",flush=True)
        return
    if a.full_marker and (not a.ids or a.full_marker.exists() or not (30<=a.full_marker_timeout<=240)):
        raise ValueError("Full-marker mode requires explicit pilot IDs, a fresh path, and a bounded timeout")
    ckpt=HERE/"latentsync_unet.pt"
    spec=json.loads((HERE/"provenance.json").read_bytes())
    for name,p in (("latent",ckpt),("whisper",HERE/"tiny.pt"),("vae",a.vae/"diffusion_pytorch_model.safetensors"),("landmarker",a.face)):
        pin(p,spec[name]["sha256"])
    try:
        payload=torch.load(ckpt,map_location="cpu",weights_only=True,mmap=True)
    except RuntimeError as err:
        if "mmap" not in str(err).lower():
            raise
        payload=torch.load(ckpt,map_location="cpu",weights_only=True)
    print("checkpoint loaded (safe weights-only)",payload.get("global_step"),flush=True)
    with torch.device("meta"):
        unet=UNet.from_config(config["model"])
    mismatch=torch.nn.Module.load_state_dict(unet,payload["state_dict"],strict=True,assign=True)
    print("strict checkpoint matched",mismatch,flush=True)
    del payload
    if a.load_cpu:
        return
    if a.wait_file is not None:
        if a.wait_file.exists(): raise ValueError("GPU marker already exists; use a fresh path")
        print(f"CPU_READY awaiting explicit GPU marker {a.wait_file}",flush=True)
        deadline=time.monotonic()+3600
        while not a.wait_file.is_file() and time.monotonic()<deadline: time.sleep(2)
        if not a.wait_file.is_file(): raise TimeoutError("GPU slot was not granted")
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is unavailable")
    dtype=torch.float16
    device=torch.device("cuda:0")
    cold=time.perf_counter()
    print("GPU_START",flush=True)
    unet=unet.to(device=device,dtype=dtype).eval()
    torch.cuda.synchronize(device)
    print(f"UNET_READY {time.perf_counter()-cold:.3f}s current {torch.cuda.memory_allocated(device)/1024**2:.1f} MiB",flush=True)
    gc.collect()
    vae=AutoencoderKL.from_pretrained(a.vae,torch_dtype=dtype,local_files_only=True).to(device).eval()
    vae.enable_slicing()
    print(f"VAE_READY {time.perf_counter()-cold:.3f}s",flush=True)
    sched=DDIMScheduler.from_pretrained(HERE/"code/configs",local_files_only=True)
    # Whisper on CPU avoids competing with the 1.5 U-Net on an 8 GiB GPU.
    af=Audio2Feature(model_path=str(HERE/"tiny.pt"),device="cpu",num_frames=a.frames,audio_feat_length=[2,2])
    opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(a.face)),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,min_face_detection_confidence=.45)
    tracker=mp.tasks.vision.FaceLandmarker.create_from_options(opts)
    model_seconds=round(time.perf_counter()-cold,3)
    print(f"MODELS_READY {model_seconds:.3f}s, {torch.cuda.memory_allocated(device)/1024**2:.1f} MiB allocated",flush=True)
    mask=cv2.imread(str(HERE/"code/latentsync/utils/mask.png"),cv2.IMREAD_COLOR)
    if mask is None:
        raise ValueError("Missing canonical LatentSync mouth mask")
    mask=cv2.cvtColor(cv2.resize(mask,(256,256),interpolation=cv2.INTER_LANCZOS4),cv2.COLOR_BGR2RGB)/255.
    w_face,h_face=210,280
    dst_points=(np.array([[17,20],[58,20],[37.5,40]],dtype=np.float32)*[256/75,256/100]).astype(np.float32)
    matte=np.clip(1.-mask[...,0],0.,1.).astype(np.float32)
    cfg=a.guidance>1.
    pack_dir=a.repo/"public/neural-packs/v4"
    a.out.mkdir(parents=True,exist_ok=True)
    rows=[]
    def select_frame(rgb, prev):
        h,w=rgb.shape[:2]
        small=cv2.resize(rgb,(360,640),interpolation=cv2.INTER_AREA)
        det=tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(small)))
        if not det.face_landmarks:
            if prev is None: raise ValueError("no reliably detected face")
            return prev,False
        k=det.face_landmarks[0]
        def point(ids):
            return np.array([[k[j].x*w,k[j].y*h] for j in ids],np.float32).mean(axis=0)
        left=point([46,53,52,65,55]);right=point([276,283,282,295,285]);nose=point([1,4,5,6])
        src=np.array([left,right,nose],dtype=np.float32)
        if src[0,0]>src[1,0]:
            src=src[[1,0,2]]
        # Similarity in the original upstream 210x280 crop (then resized to 256x256).
        tgt=dst_points*np.array([w_face/256,h_face/256],dtype=np.float32)
        m,_=cv2.estimateAffinePartial2D(src,tgt,method=cv2.LMEDS)
        if m is None or not np.isfinite(m).all(): raise ValueError("invalid face alignment")
        m=m*np.array([[256/w_face],[256/h_face]])
        if prev is not None:
            m=.76*m+.24*prev
        return m,True
    def blend(rgb,zz,m):
        h,w=rgb.shape[:2]
        inv=cv2.invertAffineTransform(m)
        patch=cv2.warpAffine(zz,inv,(w,h),flags=cv2.INTER_LINEAR)
        blend_mask=cv2.warpAffine(matte,inv,(w,h),flags=cv2.INTER_LINEAR).clip(0,1)
        alpha=blend_mask[...,None]
        return np.rint(patch*alpha+rgb*(1.-alpha)).astype(np.uint8)
    def audio(path):
        from latentsync.whisper.whisper import log_mel_spectrogram,pad_or_trim
        from latentsync.whisper.whisper.audio import N_FRAMES
        data=[]
        with av.open(str(path)) as mux:
            for f in mux.decode(audio=0):
                if f.sample_rate!=48000 or len(f.layout.channels)!=1: raise ValueError("expected mono 48 kHz AAC")
                x=f.to_ndarray().reshape(-1)
                if np.issubdtype(x.dtype,np.integer):
                    x=x.astype(np.float32)/float(1<<(8*x.dtype.itemsize-1))
                data.append(x.astype(np.float32,copy=False))
        if not data: raise ValueError("empty speech track")
        samples=resample_poly(np.concatenate(data),1,3)
        mel=log_mel_spectrogram(samples)
        if mel.shape[-1]>N_FRAMES: raise ValueError("benchmark expects each clip under 30 seconds")
        _,enc=af.model.encoder(pad_or_trim(mel,N_FRAMES).unsqueeze(0).float(),include_embeddings=True)
        z=enc.transpose(0,2,1,3).squeeze(0)[:mel.shape[-1]//2]
        return torch.from_numpy(z)
    def process(portrait,e):
        portraits_key=f"{portrait}/{e['id']}"
        src=pack_dir/portrait/e["file"]
        pin(src,e["sha256"])
        path=a.out/portrait/e["file"]
        path.parent.mkdir(parents=True,exist_ok=True)
        proof=path.with_suffix(".json")
        if path.is_file() and proof.is_file():
            old=json.loads(proof.read_bytes())
            if old["sourceSha256"]==e["sha256"] and old["steps"]==a.steps and old["contextFrames"]==a.frames and old["guidance"]==a.guidance:
                pin(path,old["candidateSha256"])
                return old
        start=time.perf_counter()
        torch.cuda.reset_peak_memory_stats(device)
        feature=audio(src)
        with av.open(str(src)) as mux:
            st=mux.streams.video[0]
            if (st.codec_context.width,st.codec_context.height,st.average_rate)!=(720,1280,25):
                raise ValueError(f"{src}: not exact canonical 720x1280 at 25 FPS")
            originals=[fr.to_ndarray(format="rgb24") for fr in mux.decode(video=0)]
        n=len(originals)
        gen=torch.Generator(device=device).manual_seed(1247)
        shared_noise=torch.randn((1,4,1,32,32),device=device,dtype=dtype,generator=gen)*sched.init_noise_sigma
        sched.set_timesteps(a.steps,device=device)
        m=None
        detected=0
        def frames():
            nonlocal m,detected
            for i in range(0,n,a.frames):
                if time.perf_counter()-start>a.clip_timeout:
                    raise TimeoutError(f"bounded clip runtime exceeded {a.clip_timeout}s before frame {i}")
                chunk=originals[i:i+a.frames]
                qlen=len(chunk)
                matt=[]; latent_faces=[]
                for rgb in chunk:
                    m,observed=select_frame(rgb,m)
                    detected+=int(observed)
                    matt.append(m)
                    warp=cv2.warpAffine(rgb,m,(256,256),flags=cv2.INTER_LINEAR,
                        borderMode=cv2.BORDER_CONSTANT,borderValue=(127,127,127))
                    latent_faces.append(warp)
                audio_chunks=torch.stack([af.get_sliced_feature(feature,j,fps=25)[0] for j in range(i,i+qlen)]).to(device,dtype=dtype)
                if cfg: audio_chunks=torch.cat([torch.zeros_like(audio_chunks),audio_chunks])
                faces=(torch.from_numpy(np.stack(latent_faces)).permute(0,3,1,2).to(device,dtype=dtype)/127.5)-1.
                mask_t=torch.from_numpy(mask.copy()).permute(2,0,1).to(device,dtype=dtype)
                face_input=faces*mask_t
                mask_latent=torch.nn.functional.interpolate(mask_t[None,:1],size=(32,32)).unsqueeze(2).repeat(1,1,qlen,1,1)
                def vae_encode(x):
                    z=vae.encode(x).latent_dist.sample(generator=gen)*.18215
                    return rearrange(z,"t c h w -> 1 c t h w")
                masked=vae_encode(face_input)
                reference=vae_encode(faces)
                latent=shared_noise.repeat(1,1,qlen,1,1)
                if cfg: mask_latent=mask_latent.repeat(2,1,1,1,1); masked=masked.repeat(2,1,1,1,1); reference=reference.repeat(2,1,1,1,1)
                for t in sched.timesteps:
                    if time.perf_counter()-start>a.clip_timeout:
                        raise TimeoutError(f"bounded clip runtime exceeded {a.clip_timeout}s at frame {i}")
                    x=torch.cat([latent,latent]) if cfg else latent
                    x=sched.scale_model_input(x,t)
                    z=unet(torch.cat([x,mask_latent,masked,reference],dim=1),t,encoder_hidden_states=audio_chunks).sample
                    if cfg:
                        uncond,cond=z.chunk(2)
                        z=uncond+a.guidance*(cond-uncond)
                    latent=sched.step(z,t,latent,eta=0.).prev_sample
                dec=vae.decode(rearrange(latent/.18215,"1 c t h w -> t c h w")).sample
                zz=(dec*.5+.5).clamp(0,1).permute(0,2,3,1).mul(255).byte().cpu().numpy()
                for rgb,z,matrix in zip(chunk,zz,matt): yield blend(rgb,z,matrix)
                if i==0 or (i+a.frames)%64==0:
                    print(f"FRAMES {portraits_key} {min(n,i+a.frames)}/{n} {time.perf_counter()-start:.3f}s "
                          f"{torch.cuda.max_memory_reserved(device)/1024**2:.1f} MiB reserved peak",flush=True)
        with torch.inference_mode():
            size,sha=hd.encode(path,src,None,frames(),True,"nvenc-tight")
        if detected/n<.99: raise ValueError(f"unreliable face chain {detected}/{n}")
        proof_data={"portrait":portrait,"id":e["id"],"file":e["file"],"sourceSha256":e["sha256"],"candidateSha256":sha,
            "frames":n,"detected":detected,"steps":a.steps,"guidance":a.guidance,"contextFrames":a.frames,
            "aacPacketAndTimebaseExact":True,"bytes":size,"elapsedSeconds":round(time.perf_counter()-start,3),
            "modelStartupSeconds":model_seconds,
            "torchPeakAllocatedMiB":round(torch.cuda.max_memory_allocated(device)/1024**2,1),
            "torchPeakReservedMiB":round(torch.cuda.max_memory_reserved(device)/1024**2,1)}
        proof.write_text(json.dumps(proof_data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        return proof_data
    entire=corpus(pack_dir)
    pairs=entire
    if a.ids:
        pick=set(a.ids)
        pairs=[(i,r) for i,r in pairs if f"{i}/{r['id']}" in pick]
        if len(pairs)!=len(pick): raise ValueError("Unknown frozen selection")
    if a.limit is not None: pairs=pairs[:a.limit]
    def run(items):
        for i,e in items:
            print(f"START {i} {e['id']}",flush=True)
            try:
                row=process(i,e)
            except Exception as ex:
                if isinstance(ex, torch.cuda.OutOfMemoryError): raise
                traceback.print_exc()
                row={"portrait":i,"id":e["id"],"error":str(ex)}
            rows.append(row)
            print(json.dumps(row,ensure_ascii=False),flush=True)
            (a.out/"render-results.json").write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    run(pairs)
    if a.full_marker is not None and all("error" not in row for row in rows):
        elapsed=sum(row["elapsedSeconds"] for row in rows)
        frames_done=sum(row["frames"] for row in rows)
        print(f"PILOT_COMPLETE {len(rows)} clips {frames_done} frames in {elapsed:.3f}s; awaiting {a.full_marker}",flush=True)
        deadline=time.monotonic()+a.full_marker_timeout
        while not a.full_marker.is_file() and time.monotonic()<deadline: time.sleep(2)
        if a.full_marker.is_file():
            run([(i,r) for i,r in entire if (i,r) not in pairs])
        else:
            print("Full benchmark not authorized before bounded deadline; releasing GPU.",flush=True)

if __name__=="__main__":
    main()
