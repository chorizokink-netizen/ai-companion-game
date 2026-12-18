"""Offline v4 preview: manual state curves + official LivePortrait retargeting."""
import argparse, hashlib, json, math, os, subprocess as sp, sys, time
from pathlib import Path
import cv2, mediapipe as mp, numpy as np, torch
from PIL import Image, ImageDraw, ImageFont
from src.config.inference_config import InferenceConfig
from src.live_portrait_wrapper import LivePortraitWrapper
from src.utils.camera import get_rotation_matrix
from src.utils.crop import crop_image, prepare_paste_back, paste_back
from src.utils.retargeting_utils import calc_lip_close_ratio, calc_eye_close_ratio

FPS=25
STATES={'listen':6.8,'think':1.68,'smile':2.04,'empathy':2.04,'hello':2.28,'goodbye':2.32}
NAMES={'listen':'Слухає','think':'Думає','smile':'Усмішка','empathy':'Співчуття','hello':'Привітання','goodbye':'Прощання'}
ID={'mira-1':'Міра 1','marko-1':'Марко 1'}
OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
MAP={0:33,6:159,12:133,18:145,24:263,30:386,36:362,42:374,48:61,66:291,90:13,102:14}
def clip(x): return min(1.,max(0.,x))
def ease(x): return (1-math.cos(math.pi*clip(x)))*.5
def window(t,a,b,c,d): return ease((t-a)/(b-a))*ease((d-t)/(d-c))
def pulse(t,center,rad): return ease(1-abs(t-center)/rad)
def src_mp(task): return mp.tasks.vision.FaceLandmarker.create_from_options(mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(task)),output_face_blendshapes=True,output_facial_transformation_matrixes=True))
def points(det,fr):
    r=det.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(fr)))
    if not r.face_landmarks: raise RuntimeError('No face in rendered frame')
    h,w=fr.shape[:2]; q=np.array([(p.x*w,p.y*h) for p in r.face_landmarks[0]],np.float32)
    return r,q
def initial(det,fr):
    r,q=points(det,fr)
    ordered=q[np.resize(OVAL,203)].copy()
    for i,k in MAP.items(): ordered[i]=q[k]
    return ordered
def tval(v): return torch.tensor([[v]],dtype=torch.float32)
class Portrait:
    def __init__(self,model,cfg,det,source):
        self.base=cv2.cvtColor(cv2.imread(str(source)),cv2.COLOR_BGR2RGB)
        assert self.base.shape==(1280,720,3)
        lm=initial(det,self.base)
        c=crop_image(self.base,lm,dsize=512,scale=2.3,vy_ratio=-.125,flag_do_rot=True)
        self.back=c['M_c2o']; self.mask=prepare_paste_back(cfg.mask_crop,self.back,(720,1280))
        self.model=model; x=model.prepare_source(cv2.resize(c['img_crop'],(256,256),interpolation=cv2.INTER_AREA))
        self.info=model.get_kp_info(x)
        self.feature=model.extract_feature_3d(x)
        self.source=model.transform_keypoint(self.info)
        self.eye=float(calc_eye_close_ratio(lm[None]).mean())
        self.lip=float(calc_lip_close_ratio(lm[None])[0][0])
        self.landmarks=lm
        self.lipid={}
    def render(self,v):
        self.__dict__.setdefault('frames',0)
        self.frames+=1
        p,y,r,sm,inner,outward,gx,gy,eye,lip,purse,close,breath=v
        info=self.info
        R=get_rotation_matrix(info['pitch']+p,info['yaw']+y,info['roll']+r)
        d=info['exp'].clone()
        # LivePortrait (MIT) latent controls: smile, iris gaze, pursing, lip closure.
        # Adapted from gradio_pipeline.py at 9b294b3; separate custom brow directions below.
        for k,axis,a in [(20,1,-.01),(14,1,-.02),(17,1,.0065),(17,2,.003),(13,1,-.00275),(16,1,-.00275),(3,1,-.0035),(7,1,-.0035)]:d[0,k,axis]+=sm*a
        d[0,11,0]+=gx*(.0007 if gx>0 else .001)
        d[0,15,0]+=gx*(.001 if gx>0 else .0007)
        for k,a in [(11,-.0005),(15,-.0005),(13,-.00015),(16,-.00015)]:d[0,k,1]+=gy*a
        for k,axis,a in [(1,0,.001),(2,0,-.001),(1,1,-.0010),(2,1,-.0010)]: d[0,k,axis]+=inner*a
        d[0,1,1]-=outward*.001
        d[0,2,1]-=outward*.001
        for k,axis,a in [(14,1,.001),(3,1,-.0005),(7,1,-.0005),(17,2,-.0005)]:d[0,k,axis]+=purse*a
        for k,axis,a in [(19,1,.001),(19,2,.0001),(17,1,-.0001)]:d[0,k,axis]+=close*a
        driven=info['scale']*(info['kp']@R+d)+info['t']
        if eye<0: eye=self.eye
        if abs(eye-self.eye)>.001:
            driven+=self.model.retarget_eye(self.source,self.model.calc_combined_eye_ratio([[eye]],self.landmarks))
        if lip is not None:
            if lip not in self.lipid:
                self.lipid[lip]=self.model.retarget_lip(self.source,self.model.calc_combined_lip_ratio([[lip]],self.landmarks))
            driven+=self.lipid[lip]
        driven=self.model.stitching(self.source,driven)
        out=self.model.parse_output(self.model.warp_decode(self.feature,self.source,driven)['out'])[0]
        base=self.base
        if breath:
            base=base.copy()
            yy,xx=np.mgrid[570:1050,105:615].astype(np.float32)
            g=np.exp(-((xx-360)/200)**4-((yy-780)/160)**4)
            base[570:1050,105:615]=cv2.remap(self.base,xx,yy+g*breath,cv2.INTER_LINEAR)
        return paste_back(out,self.back,base,self.mask)
def state(portrait,state,t):
    E=portrait.eye
    sm=inner=out=gx=gy=yaw=roll=breath=purse=0.
    pitch=0.; eye=-1; lip=.006; close=-6.
    if state=='listen':
        j1=window(t,1.05,1.63,1.70,2.52); j2=window(t,4.14,4.80,4.91,5.67)
        pitch=-4.1*j1-3.1*j2
        B=max(pulse(t,1.12,.13),pulse(t,3.98,.14),pulse(t,5.48,.12))
        eye=E*(1-.98*B)
        breath=.65*(1-math.cos(math.tau*t/STATES[state]))
    if state=='think':
        a=window(t,.04,.32,1.32,1.65)
        yaw=7.8*a; pitch=5.1*a; gx=12*a; gy=20*a; out=2.5*a
        purse=4.5*a; close=-14.; lip=0.
    if state=='smile':
        a=.22+.78*window(t,.05,.59,1.53,2.04)
        sm=1.14*a; eye=E*(1-.21*a); close=-22.; lip=0.
    if state=='empathy':
        a=window(t,.02,.48,1.64,2.04)
        roll=7.*a; pitch=-2.3*a; inner=10.5*a; eye=E*(1-.09*a); sm=-.11*a; close=-10.; lip=0.
    if state=='hello':
        a=window(t,.01,.32,1.54,2.25)
        sm=.28+.86*a; out=3.0*a; pitch=-6.7*window(t,.30,.68,.74,1.25)
        eye=E*(1+.055*a-.38*pulse(t,1.56,.14)); close=-22.; lip=0.
    if state=='goodbye':
        a=window(t,.00,.38,1.65,2.31)
        sm=.18+.49*a; roll=-4.5*a; pitch=-4.7*window(t,.65,.95,1.03,1.41)-2.7*window(t,1.33,1.56,1.60,1.88)
        eye=E*(1-.20*a-.53*pulse(t,1.62,.15)); close=-22.; lip=0.
    return (pitch,yaw,roll,sm,inner,out,gx,gy,eye,lip,purse,close,breath)
def encode(fps, out):
    return sp.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','1','-f','rawvideo','-pix_fmt','rgb24','-s','720x1280','-r',str(fps),'-i','-','-an','-c:v','libx264','-preset','fast','-threads','2','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',str(out)],stdin=sp.PIPE)
@torch.inference_mode()
def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--portraits',type=Path,required=True)
    a.add_argument('--task',type=Path,required=True)
    a.add_argument('--out',type=Path,required=True)
    a.add_argument('--id',nargs='+',choices=ID,default=list(ID))
    a.add_argument('--threads',type=int,default=5)
    a.add_argument('--test',action='store_true')
    a.add_argument('--state',nargs='+',choices=STATES,default=list(STATES))
    z=a.parse_args(); z.out.mkdir(exist_ok=True,parents=True)
    for k in ('clips','panels','logs'):(z.out/k).mkdir(exist_ok=True)
    cv2.setNumThreads(1); torch.set_num_threads(z.threads); torch.set_num_interop_threads(1)
    cfg=InferenceConfig(flag_force_cpu=True,flag_use_half_precision=False)
    m=LivePortraitWrapper(cfg)
    checks=json.loads((z.portraits/'manifest.json').read_text())['portraits']
    with src_mp(z.task) as d:
      for role in z.id:
        f=z.portraits/(role+'.jpg'); assert hashlib.sha256(f.read_bytes()).hexdigest()==checks[role]
        p=Portrait(m,cfg,d,f)
        print(role,p.eye,p.lip,flush=True)
        if z.test:
            values={'base':[0,0,0,0,0,0,0,0,-1,None,0,0,0],'lips':[0,0,0,0,0,0,0,0,-1,.0,0,0,0]}
            values.update({s:state(p,s,t) for s,t in zip(STATES,(.18,.85,.85,.88,.68,1.3))})
            values.update({'blank':state(p,'listen',1.12),'smile-max':[0,0,0,1.3,0,0,0,0,p.eye*.75,0.,0,-32,0]})
            for name,v in values.items():
                im=p.render(v)
                cv2.imwrite(str(z.out/'panels'/f'{role}-{name}.png'),im[:,:,::-1])
            continue
        for s in z.state:
            final=z.out/'clips'/f'{role}-{s}.mp4'; meta=z.out/'logs'/f'{role}-{s}.json'
            if final.exists() and meta.exists(): continue
            start=time.perf_counter(); tmp=final.with_name(final.stem+'.tmp.mp4')
            wr=encode(FPS,tmp); n=round(STATES[s]*FPS)
            for i in range(n):
                im=p.render(state(p,s,i/FPS))
                wr.stdin.write(im.tobytes())
                if (i+1)%25==0:print(role,s,i+1,n,round(time.perf_counter()-start,1),flush=True)
            wr.stdin.close()
            assert wr.wait()==0; tmp.rename(final)
            r={'id':role,'state':s,'sourceSHA256':checks[role],'fps':FPS,'frames':n,'cpuWallSeconds':round(time.perf_counter()-start,3),'bytes':final.stat().st_size}
            meta.write_text(json.dumps(r)+'\n');print(r,flush=True)
if __name__=='__main__':main()
