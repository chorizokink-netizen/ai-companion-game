#!/usr/bin/env python3
"""Native-canvas photo rig for the six approved neural-v8 PNGs, no other imagery."""
import argparse, concurrent.futures, hashlib, subprocess, json, math
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont
cv.setNumThreads(1)
W,H,FPS=1080,1920,25
# Per-photo hand-placed features: two (iris x, y, eye half-width, upper/lower
# aperture), then (mouth x, y, half-width, slope), chin y, window side.
RIG={
 'mira-1':((450,705,64,24,18),(752,678,62,20,19),(622,1028,106,-.065),1240,-1),
 'mira-2':((405,658,64,23,17),(720,669,68,24,16),(558,990,107,.028),1194,1),
 'mira-3':((468,698,65,21,17),(752,675,62,22,18),(629,994,108,-.056),1180,-1),
 'marko-1':((390,709,64,20,16),(709,704,62,18,16),(577,1043,113,-.035),1260,-1),
 'marko-2':((349,690,67,20,15),(693,704,67,20,16),(546,1039,123,.037),1270,-1),
 'marko-3':((419,835,65,22,19),(732,804,65,25,19),(552,1145,115,-.069),1360,-1)}
# Inner mouths are very thin in the accepted photos; rendered only by retiming this same source region.
STATES={'listen':220,'smile':86,'empathy':85,'think':104,'hello':87,
 'quiet-laugh':95,'surprise':78,'nod':86,'no':91,'side-glance':90,
 'yawn':119,'night-listen':219,'night-smile':85}
LABELS={'listen':'слухає','smile':'усмішка','empathy':'співчуття','think':'думає','hello':'привітання','quiet-laugh':'тихий сміх','surprise':'подив','nod':'кивок','no':'заперечення','side-glance':'погляд убік','yawn':'позіхання','night-listen':'ніч · слухає','night-smile':'ніч · усмішка'}
EASE=12
def clamp(x):return np.clip(x,0,1)
def sm(x):
    q=clamp(x);return q*q*(3-2*q)
def pulse(t,j,w):
    return float(sm(1-abs(t-j)/w))
def ga(x,y,cx,cy,sx,sy):
    return np.exp(-.5*((x-cx)/sx)**2-.5*((y-cy)/sy)**2).astype(np.float32)
def lum(im):
    return cv.cvtColor(im,cv.COLOR_RGB2GRAY).astype(np.int16)
def coord(box):
    a,b,c,d=box
    y,x=np.mgrid[b:d,a:c].astype(np.float32)
    return x,y

def piece(y,a,t,b,dst_t,dst_b,half):
    # Destination-to-source three piece inverse mapping across the moving aperture.
    upper=a-half; lower=a+half
    q0=(y-upper)*(t-upper)/np.maximum(dst_t-upper,.2)+upper
    q1=t+(y-dst_t)*(b-t)/np.maximum(dst_b-dst_t,.35)
    q2=b+(y-dst_b)*(lower-b)/np.maximum(lower-dst_b,.2)
    return np.where((y<=upper)|(y>=lower),y,np.where(y<dst_t,q0,np.where(y<dst_b,q1,q2))).astype(np.float32)

class Person:
    def __init__(self,id,src):
        self.id=id
        self.i=list(RIG).index(id)
        self.day=np.asarray(Image.open(src).convert('RGB')).copy()
        assert self.day.shape==(H,W,3)
        (l,r,m,chin,window)=RIG[id]; self.l,self.r,self.m,self.chin=l,r,m,chin
        self.cx=(l[0]+r[0])*.5;self.cy=(l[1]+r[1])*.5+102
        gx=np.linspace(0,1,W,dtype=np.float32)[None,:];gy=np.linspace(0,1,H,dtype=np.float32)[:,None]
        key=ga(gx,gy,.34 if window<0 else .70,.43,.33,.41)
        light=(.44+.29*key)
        win=ga(gx,gy,0.011 if window<0 else .989,.29,.135,.44)
        light=light*(1-.37*win)
        # One continuous exposure field, applied to the entire photo, keeping source texture.
        self.night=np.empty_like(self.day)
        for k,f in enumerate((1.05,.99,.91)):
            self.night[:,:,k]=np.clip(np.rint(self.day[:,:,k]*light*f),0,255).astype(np.uint8)
        self.facebox=(45,185,1035,min(H-1,chin+300))
        x,y=coord(self.facebox); ax,ay,_,_=self.facebox
        self.fx=x-ax; self.fy=y-ay
        self.warp=ga(x,y,self.cx,self.cy,260,345)*sm((x-45)/100)*sm((1034-x)/100)*sm((y-185)/120)*sm((self.facebox[3]-1-y)/110)
        self.rollx=(y-self.cy)*self.warp;self.rolly=(x-self.cx)*self.warp
        self.yaw_field=self.warp*(.84+.16*np.tanh((x-self.cx)/160))
        self.pitch_field=self.warp*(.90+.10*np.tanh((y-self.cy)/220))
        self.jaw_field=self.warp*(sm((y-m[1]+4)/96))*ga(x,y,m[0],m[1]+104,145,131)
        self.eyedata=[self.prepare_eye(a) for a in (l,r)]
        mx,my,mw,slope=m
        self.mb=(int(mx-mw-75),int(my-115),int(mx+mw+75),int(my+148));xx,yy=coord(self.mb)
        self.mxx=xx;self.myy=yy
        self.mcenter=my+(xx-mx)*slope
        self.mweight=ga(xx,yy,mx,my,mw*.92,52)*sm((xx-self.mb[0])/23)*sm((self.mb[2]-xx)/23)*sm((yy-self.mb[1])/28)*sm((self.mb[3]-yy)/28)
        xx1,yy1=coord((115,chin+75,965,H-14))
        self.sb=(115,chin+75,965,H-14)
        self.sx=xx1-self.sb[0];self.sy=yy1-self.sb[1]
        self.shoulder=(ga(xx1,yy1,230,chin+250,164,215)+.76*ga(xx1,yy1,865,chin+270,150,224))*sm((yy1-self.sb[1])/70)*sm((H-14-yy1)/67)*sm((xx1-115)/60)*sm((965-xx1)/60)
    @staticmethod
    def prepare_eye(e):
        cx,cy,r,u,l=e
        box=(int(cx-r-42),int(cy-126),int(cx+r+42),int(cy+82));x,y=coord(box)
        xf=(x-cx)/r
        shape=np.sqrt(clamp(1-xf*xf))
        s=sm((1-np.abs(xf))/0.42)
        tw=ga(x,y,cx,cy-53,r*.85,20)
        iw=ga(x,y,cx,cy,30,17)*s
        return box,x,y,shape,s,tw,iw,e
    def eye(self,out,d,close,gx,gy,brow):
        (a,b,c,e),x,y,shape,s,tw,iw,(cx,cy,r,u,l)=d
        src=out[b:e,a:c].copy()
        u0=cy-u*shape; l0=cy+l*shape
        u1=u0+(u+.62*l)*shape*close
        l1=l0-.26*l*shape*close
        u1=np.minimum(u1,l1-.65)
        yy=piece(y,cy,u0,l0,u1,l1,64)
        yy=y+(yy-y)*s-brow*tw-gy*iw*(1-max(close,0))
        xx=x-gx*iw*(1-max(close,0))
        mapped=cv.remap(src,xx-a,yy-b,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        # During full blinks keep the crease as one narrow, photographed lash line
        # rather than leaving a second narrow distorted iris below it.
        if close>.68:
            ridge=cy+(l*.21-u*.08)
            residual=sm((close-.68)/.25)*s*(1-sm(np.abs(y-ridge)/13))
            donor=np.where(y<ridge,y-8,y+7).astype(np.float32)
            skin=cv.remap(mapped,x-a,donor-b,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
            skinmix=(residual*(.17+.73*sm(np.abs(y-ridge)/3)))[:,:,None]
            mapped=np.rint(mapped*(1-skinmix)+skin*skinmix).astype(np.uint8)
        out[b:e,a:c]=mapped
    def mouth(self,out,smile,jaw,purse):
        a,b,c,e=self.mb; src=out[b:e,a:c].copy()
        m,cy,w,slope=self.m
        x,y=self.mxx,self.myy
        f=(x-m)/w
        arch=clamp(1-f*f)**.75
        center=self.mcenter
        upper=center-4*arch;lower=center+5*arch
        # Positive corners lift asymmetrically; center opens down, avoiding a rigid black oval.
        curl=sm(clamp(np.abs(f)/.83))*ga(x,y,m,cy,w,42)
        lift=smile*curl*(1+.10*np.tanh(f*2))
        t=upper-jaw*.24*arch;bot=lower+jaw*.64*arch
        bot=np.maximum(bot,t+.7)
        yy=piece(y,center,upper,lower,t,bot,88)
        yy=y+(yy-y)*sm(arch/.65)+lift-self.mweight*jaw*.08
        xx=x+(x-m)*self.mweight*(purse/125-smile/222)
        res=cv.remap(src,xx-a,yy-b,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        # Large opening: damp the stretched source highlights only inside the
        # oral cavity, leaving the skin, lip outline and real source color intact.
        if jaw>33:
            span=bot-t
            inside=(sm((y-t-2)/4.5)*sm((bot-y-3)/5.5)*sm((.73-np.abs(f))/.24))
            depth=inside*sm((jaw-33)/28)*(.36+.24*sm((bot-y)/np.maximum(span,1)))
            shadow=np.array([34,16,15],np.float32)
            res=np.clip(np.rint(res*(1-depth[:,:,None])+shadow*depth[:,:,None]),0,255).astype(np.uint8)
        out[b:e,a:c]=res
    def state(self,name,n,N,bs):
        raw=name.removeprefix('night-')
        t=max(0,min(1,(n-EASE)/max(1,N-1-EASE*2)))
        q=float(sm((n-EASE+1)/8)*sm((N-EASE-n)/8))
        if n<EASE or n>=N-EASE:return {}
        ph=.65+self.i*.71
        z={'close':sum(pulse(n,j,h) for j,h in bs)*.96, 'gx':1.4*math.tanh(2.4*math.sin(13*t+ph)), 'gy':.75*math.sin(18*t+ph),
          'brow':0,'inner':0,'smile':0,'jaw':0,'purse':0,'yaw':2.1*math.sin(7*t+ph),'pitch':1.7*math.sin(10*t+ph),
          'roll':.21*math.sin(8*t+ph), 'shoulder':2.9*math.sin(11*t+ph), 'camera':1.}
        action=math.sin(math.pi*t)**.76 if 0<t<1 else 0
        if raw=='smile':
            z.update(smile=29*action,close=min(.98,z['close']+.14*action),jaw=-3.0*action,roll=.55*action)
        if raw=='empathy':
            z.update(smile=-7*action,brow=7*action,inner=15*action,roll=-1.38*action,pitch=5*action)
        if raw=='think':
            z.update(brow=13*action,inner=-6*action,smile=-3*action,purse=9*action,
              gx=18*action,gy=-10*action,yaw=13*action,roll=.80*action)
        if raw=='hello':
            nod=math.sin(t*math.pi*2.15)*action
            z.update(smile=23*action,pitch=29*nod,roll=.7*action,brow=9*action)
        if raw=='quiet-laugh':
            laugh=(.72+.28*math.sin(25*t))*action
            z.update(smile=32*laugh,jaw=17*laugh,close=min(.98,z['close']+.29*laugh),
              pitch=-11*laugh,roll=-.76*action,shoulder=8*math.sin(27*t)*action)
        if raw=='surprise':
            early=pulse(t,.40,.40)
            z.update(close=max(-.62,z['close']-.64*early),brow=26*early,jaw=31*early,purse=12*early,pitch=-17*early)
        if raw=='nod':
            z.update(pitch=34*math.sin(3.55*math.pi*t)*action,roll=.34*action,shoulder=4*action)
        if raw=='no':
            sway=math.sin(4.0*math.pi*t)*action
            z.update(yaw=27*sway,roll=1.25*sway,smile=-5*action,gx=-5*sway)
        if raw=='side-glance':
            hold=pulse(t,.50,.47)
            z.update(gx=-22*hold,gy=2*hold,yaw=-16*hold,roll=-.83*hold)
        if raw=='yawn':
            broad=pulse(t,.51,.47)
            z.update(jaw=67*broad,close=max(z['close'],.64*broad),brow=9*broad,purse=10*broad,
              pitch=-13*broad,shoulder=7.6*broad,roll=.33*broad)
        for k in z:z[k]*=q
        return z

    def frame(self,night,name,n,N,bs):
        base=self.night if night else self.day
        z=self.state(name,n,N,bs)
        if not z:return base
        out=base.copy()
        for idx,d in enumerate(self.eyedata):
            self.eye(out,d,z['close'],z['gx'],z['gy'],z['brow']+(idx*2-1)*z['inner']*.38)
        if abs(z['smile'])+abs(z['jaw'])+abs(z['purse'])>0.08:
            self.mouth(out,z['smile'],z['jaw'],z['purse'])
        a,b,c,d=self.sb
        out[b:d,a:c]=cv.remap(out[b:d,a:c].copy(),self.sx,self.sy-z['shoulder']*self.shoulder,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        a,b,c,d=self.facebox
        v=math.radians(z['roll'])
        out[b:d,a:c]=cv.remap(out[b:d,a:c].copy(),self.fx-z['yaw']*self.yaw_field+v*self.rollx,
            self.fy-z['pitch']*self.pitch_field-v*self.rolly-max(0,z['jaw']-33)*.35*self.jaw_field,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        t=n/FPS; ph=.61*self.i+.17
        M=cv.getRotationMatrix2D((W*.5,H*.48),z['camera']*(.075*math.sin(t*4.9+ph)+.041*math.sin(t*8.6+.5)),1.)
        M[0,2]+=z['camera']*(1.9*math.sin(4.37*t+ph)+.6*math.sin(9.4*t))
        M[1,2]+=z['camera']*(1.5*math.sin(3.15*t+ph)+.48*math.sin(12*t))
        return cv.warpAffine(out,M,(W,H),flags=cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)

def blink_plan(id,name,N):
    idx=list(RIG).index(id)
    if 'listen' in name:
        p=(0 if name=='listen' else 12)
        return [(35+(idx*9+p)%22,3),(100+(idx*11+p)%33,4),(173+(idx*13+p)%22,3)]
    if name in ('surprise','yawn'):return []
    return [(22+(idx*7+len(name)*3)%max(8,N-55),3)]
def encode(path):
    # All I-frame boundary guards (same source baseline) keep the first 12 and last 12 visually still.
    return subprocess.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size',f'{W}x{H}','-framerate',str(FPS),'-i','-',
      '-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
      '-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','250','-an','-movflags','+faststart',str(path)],stdin=subprocess.PIPE)
def do_one(id,source,out,only=None):
    out.mkdir(parents=True,exist_ok=True)
    a=Person(id,source); data={}; sheets={}
    for name,N in STATES.items():
        if only and name not in only:continue
        nite=name.startswith('night-'); bs=blink_plan(id,name,N)
        path=out/(name+'.mp4'); enc=encode(path)
        peak=int(N*({'nod':.36,'no':.26}.get(name,.51)))
        if 'listen' in name: peak=int(N*.38)
        while any(abs(peak-k)<=w+3 for k,w in bs):peak+=5
        peakframe=None
        for n in range(N):
            f=a.frame(nite,name,n,N,bs)
            if n==peak:peakframe=f.copy()
            enc.stdin.write(f.tobytes())
        enc.stdin.close();assert enc.wait()==0,name
        data[name]={'frames':N,'blink_peaks':bs,'contact_frame':peak,'bytes':path.stat().st_size}
        sheets[name]=peakframe
        print(id,name,N,path.stat().st_size,flush=True)
    if not only:
        for from_night in (False,True):
            b,c=(a.night,a.day) if from_night else (a.day,a.night)
            name='night-to-day' if from_night else 'day-to-night'
            path=out/(name+'.mp4')
            enc=encode(path)
            for k in range(12):
                z=float(sm(k/11))
                enc.stdin.write(cv.addWeighted(b,1-z,c,z,0).tobytes())
            enc.stdin.close();assert enc.wait()==0
            data[name]={'frames':12,'bytes':path.stat().st_size}
    meta=out/'rig.json'
    if only and meta.exists():data={**json.loads(meta.read_text()),**data}
    meta.write_text(json.dumps(data,indent=2)+'\n')
def main():
    q=argparse.ArgumentParser();q.add_argument('--src',type=Path,required=True);q.add_argument('--out',type=Path,required=True)
    q.add_argument('--pilot',action='store_true'); q.add_argument('--workers',type=int,default=5)
    z=q.parse_args(); mf=json.loads((z.src.parent/'manifest.json').read_text())
    ids=['mira-1','marko-3'] if z.pilot else list(RIG)
    for id in ids:
        f=z.src/f'{id}.png'
        assert hashlib.sha256(f.read_bytes()).hexdigest()==mf['portraits'][id]['output_sha256'],id
    with concurrent.futures.ThreadPoolExecutor(z.workers) as ex:
        for f in [ex.submit(do_one,id,z.src/f'{id}.png',z.out/id,{'blink','smile','quiet-laugh','yawn','surprise','nod','listen','side-glance'} if z.pilot else None) for id in ids]:f.result()
if __name__=='__main__':main()
