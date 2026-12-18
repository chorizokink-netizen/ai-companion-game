"""Evaluate GFPGAN v1.4 as a bounded mouth-detail residual, not face replacement."""
import argparse, importlib.util, sys, types
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import select,sha
from evaluate import init,face
WEIGHT="e2cd4703ab14f4d01fd1383a8a8b266f9a5833dacee8e6a79d3bf21a1b6be5ad"
CODE="7552a7791caad982045a7bbe5634bbf1cd5c8679"

def build(root,weight,device):
    import torch
    from torch import nn
    if sha(weight)!=WEIGHT: raise ValueError("GFPGAN model digest mismatch")
    # Import the two public upstream architecture files without auto-importing
    # training backends. Strict complete state loading supersedes initialization.
    for name in ('basicsr','basicsr.utils','basicsr.archs','basicsr.utils.registry',
                 'basicsr.archs.arch_util','gfpgan','gfpgan.archs'):
        sys.modules[name]=types.ModuleType(name)
        sys.modules[name].__path__=[]
    class Registry:
        def register(self): return lambda cls: cls
    sys.modules['basicsr.utils.registry'].ARCH_REGISTRY=Registry()
    @torch.no_grad()
    def init_weights(mods,scale=1,bias_fill=0,**kw):
        if not isinstance(mods,list): mods=[mods]
        for mdl in mods:
            for m in mdl.modules():
                if isinstance(m,(nn.Conv2d,nn.Linear)):
                    nn.init.kaiming_normal_(m.weight,**kw)
                    m.weight.mul_(scale)
                    if m.bias is not None: m.bias.fill_(bias_fill)
    sys.modules['basicsr.archs.arch_util'].default_init_weights=init_weights
    for script in ('stylegan2_clean_arch','gfpganv1_clean_arch'):
        key='gfpgan.archs.'+script
        spec=importlib.util.spec_from_file_location(key,root/'gfpgan/archs'/f'{script}.py')
        m=importlib.util.module_from_spec(spec); sys.modules[key]=m
        spec.loader.exec_module(m)
    restore=m.GFPGANv1Clean(out_size=512,num_style_feat=512,channel_multiplier=2,
        decoder_load_path=None,fix_decoder=False,num_mlp=8,input_is_latent=True,
        different_w=True,narrow=1,sft_half=True)
    weight0=torch.load(weight,map_location='cpu',weights_only=True)
    restore.load_state_dict(weight0['params_ema'],strict=True)
    del weight0
    return restore.eval().to(device)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('repo','landmarker','source','gfpgan','weights','out'):
        p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--ids',nargs='*')
    p.add_argument('--device',choices=['cpu','cuda'],default='cpu')
    p.add_argument('--preflight',action='store_true')
    p.add_argument('--control',action='store_true')
    a=p.parse_args()
    import torch
    import subprocess
    assert subprocess.check_output(['git','-C',str(a.gfpgan),'rev-parse','HEAD'],text=True).strip()==CODE
    torch.set_num_threads(2)
    model=None if a.control else build(a.gfpgan,a.weights,a.device)
    if a.preflight:
        with torch.inference_mode():
            x=model(torch.zeros((1,3,512,512),device=a.device),return_rgb=False,randomize_noise=False)[0]
        print('GFPGAN_SHAPE',tuple(x.shape),flush=True);return
    av0,hd,_,mp=env=init(a.repo,a.landmarker)
    cv2,np,av=av0.cv2,av0.np,av0.av
    detector=face(mp,a.landmarker)[0]
    canonical=np.array([[192.9814,239.9471],[318.9028,240.1936],[256.6342,314.0194],[201.2612,371.4104],[313.0891,371.1512]],np.float32)
    xx,yy=np.meshgrid(np.arange(512,dtype=np.float32),np.arange(512,dtype=np.float32))
    rr=np.sqrt(((xx-257)/91)**2+((yy-376)/43)**2)
    alpha=np.clip((1-rr)/.40,0.,1.)
    alpha=(alpha*alpha*(3-2*alpha))[:,:,None]
    for e in select(a.repo):
        if a.ids and e['id'] not in a.ids: continue
        actor,k=e['portraitId'],e['file']
        old=a.repo/'public/neural-packs/v4'/actor/k
        new=a.source/actor/k
        out=a.out/actor/k; out.parent.mkdir(parents=True,exist_ok=True)
        assert hd.packets(old)==hd.packets(new)
        def frames():
            last=None
            with av.open(str(new)) as m:
                for i,fr in enumerate(m.decode(video=0)):
                    rgb=fr.to_ndarray(format='rgb24')
                    if a.control: yield rgb;continue
                    small=cv2.resize(rgb,(360,640),interpolation=cv2.INTER_AREA)
                    mark=detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(small)))
                    if not mark.face_landmarks:
                        yield rgb;continue
                    pts=np.array([(z.x*720,z.y*1280) for z in mark.face_landmarks[0]],np.float32)
                    ref=np.array([pts[[33,133]].mean(axis=0),pts[[362,263]].mean(axis=0),pts[1],pts[61],pts[291]],np.float32)
                    aff,_=cv2.estimateAffinePartial2D(ref,canonical,method=cv2.LMEDS)
                    if aff is None:
                        yield rgb;continue
                    if last is not None: aff=.70*aff+.30*last
                    last=aff
                    img=cv2.warpAffine(rgb,aff,(512,512),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
                    x=torch.as_tensor(img,device=a.device).permute(2,0,1)[None].float()/127.5-1.
                    with torch.inference_mode():
                        r=model(x,return_rgb=False,randomize_noise=False)[0]
                    rr=((r[0].permute(1,2,0).float().cpu().numpy()+1)*127.5).clip(0,255)
                    orig=img.astype(np.float32)
                    d=rr-orig
                    d=d-cv2.GaussianBlur(d,(0,0),1.25)
                    # Original lip contour and color; do not inject low-frequency generated shape.
                    d=(.38*np.clip(d,-16,16)*alpha).astype(np.float32)
                    residual=cv2.warpAffine(d,cv2.invertAffineTransform(aff),(720,1280),flags=cv2.INTER_LINEAR)
                    yield np.clip(np.rint(rgb+residual),0,255).astype(np.uint8)
        codec=hd.codec_options
        hd.codec_options=lambda mode: ('libx264',{'preset':'veryfast','profile':'high','level':'3.1','threads':'2'})
        print(actor,k,hd.encode(out,old,None,frames(),True,'nvenc-tight'),flush=True)
        hd.codec_options=codec
if __name__=='__main__': main()
