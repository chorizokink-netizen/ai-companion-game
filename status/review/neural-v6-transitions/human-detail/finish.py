#!/usr/bin/env python3
"""Deterministic, portrait-locked finish; no external weights, stock or voice."""
import argparse, concurrent.futures, hashlib, json, math, subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image,ImageDraw,ImageFont
cv.setNumThreads(1)
HERE=Path(__file__).resolve().parent
BASE=HERE.parent
OLD=BASE/'portrait-detail'
REF=BASE.parent/'neural-v2'/'portraits'
# Camera-left iris, camera-right iris, nostril line, first visible hairline.
EYES={
 'marko-1':(320,433,363,436,225),'marko-2':(311,422,375,448,241),'marko-3':(304,418,363,438,244),
 'mira-1':(320,433,337,425,202),'mira-2':(313,423,329,422,196),'mira-3':(305,417,326,416,202)}
X0,Y0,X1,Y1=134,100,586,566
W,H=720,1280; RW,RH=X1-X0,Y1-Y0
Y,X=np.mgrid[Y0:Y1,X0:X1].astype(np.float32)
GX,GY=X-X0,Y-Y0
def g(x,y,sx,sy):return np.exp(-.5*((X-x)**2/sx**2+(Y-y)**2/sy**2)).astype(np.float32)
def blur(a,s):return cv.GaussianBlur(a,(0,0),s,borderType=cv.BORDER_REFLECT_101)
def smooth(a):
    t=np.clip(a,0,1);return t*t*(3-2*t)
EDGE=smooth(GX/25)*smooth((RW-1-GX)/25)*smooth(GY/25)*smooth((RH-1-GY)/25)
def calgrid(v,name):
    f=np.zeros((RH,RW),np.float32)
    for x,y,a in v: cv.circle(f,(int(x-X0),int(y-Y0)),a,1,-1)
    return blur(f,.75)
class Portrait:
    def __init__(self,id):
        self.id=id
        self.left,self.right,self.ey,self.nose,h=EYES[id]; l,r,y,ny=self.left,self.right,self.ey,self.nose
        c=(l+r)/2
        rng=np.random.default_rng(20261222+list(EYES).index(id)*97)
        ref=np.asarray(Image.open(REF/(id+'.jpg')).convert('RGB'))[Y0:Y1,X0:X1]
        a=cv.cvtColor(ref,cv.COLOR_RGB2GRAY).astype(np.float32)
        self.ref=cv.resize(a,(151,155),interpolation=cv.INTER_AREA).astype(np.uint8)
        original=np.clip((blur(a,.52)-blur(a,2.1))*1.65,-9,9)
        low=cv.resize(rng.standard_normal((27,27)).astype(np.float32),(RW,RH),interpolation=cv.INTER_CUBIC)
        mid=cv.resize(rng.standard_normal((124,110)).astype(np.float32),(RW,RH),interpolation=cv.INTER_CUBIC)
        fine=blur(rng.standard_normal((RH,RW)).astype(np.float32),.58)
        cheeks=g(l-14,y+64,34,32)*.86+g(r+12,y+68,33,38)*.7+g(c,y-65,48,37)*.48+g(c,ny+47,40,25)*.23
        nostril=g(c-15,ny,13,11)*.9+g(c+15,ny+1,12,10)*1.12
        lower=g(l-3,y+17,31,9)*.74+g(r+4,y+16,31,9)*.47
        warmth=5.0*cheeks+10*nostril+4.8*lower+2.6*low*cheeks
        spots=[]
        for _ in range(52):
            x=float(rng.uniform(l-38,r+38));z=float(rng.uniform(y-85,ny+35))
            if (abs(z-y)<24 and (abs(x-l)<31 or abs(x-r)<31)) or (abs(x-c)<26 and z>ny+8): continue
            spots.append((x,z,int(rng.choice([1,1,1,2]))))
        marks=calgrid(spots,id)*4.8
        pores=np.clip(.76*mid+.72*fine,-2.3,2.3)
        skinTone=2.7*low*(cheeks+.20)*g(c,y+7,111,135)
        hair=g(c-65,h-17,41,49)*.87+g(c+51,h+3,44,68)*.83
        brows=g(l,y-25,35,10)+g(r,y-25,35,10)
        veins=np.zeros((RH,RW),np.float32)
        for k,ex in enumerate((l,r)):
            for side in (-1,1):
                # Pixel-thin branching at the outer third of each scleral crescent.
                pts=np.array([(ex+side*u-X0,y+v-Y0) for u,v in [(21,-2),(18,0),(16,2),(13,1)]],np.int32)
                cv.polylines(veins,[pts],False,.90 if k==0 else .60,1,cv.LINE_AA)
                cv.line(veins,(ex+side*17-X0,y-Y0),(ex+side*15-X0,y-3-Y0),.48,1,cv.LINE_AA)
        self.fields=np.stack((cheeks, warmth,marks,pores,skinTone,original,hair,brows,blur(veins,.43)),axis=2).astype(np.float32)
        self.flow=cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_ULTRAFAST)
        self.flow.setUseSpatialPropagation(True)
        self.face=g(c,y+25,106,141)
        self.eyeMasks=[g(l,y,23,11),g(r,y,23,11)]
        self.lower=[g(l-1,y+8,26,10),g(r+1,y+8,25,11)]
        self.asymX=.75*g(l-34,y+65,43,35)-1.2*g(r+40,y+65,36,49)
        self.asymY=1.15*g(l,y-25,27,13)-.64*g(r,y-27,31,13)
    def frame(self,im,n,N,blink,night):
        roi=im[Y0:Y1,X0:X1]
        y=cv.cvtColor(roi,cv.COLOR_RGB2GRAY).astype(np.float32)
        small=cv.resize(y,(151,155),interpolation=cv.INTER_AREA).astype(np.uint8)
        fl=cv.resize(self.flow.calc(small,self.ref,None),(RW,RH))
        dx=fl[:,:,0]*RW/151;dy=fl[:,:,1]*RH/155
        mapped=cv.remap(self.fields,GX+dx,GY+dy,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        cheeks,warm,marks,pores,tone,ref,hair,brows,veins=mapped.transpose(2,0,1)
        median=np.exp(-((np.abs(dx)+np.abs(dy))/36)**2)
        r,g0,b=roi.transpose(2,0,1).astype(np.float32)
        s=smooth((r-b-5)/19)*smooth((r-g0-1)/11)*self.face*smooth((y-45)/40)
        day=.72 if night else 1.
        rem=blur(y,.63)-blur(y,2.2)
        detail=np.clip(rem,-11,11)
        # Reuse actual fine source structures; locally suppress absent or oppositely aligned edges.
        aligned=(.23+.77*smooth((ref*rem+2)/12))*median
        eyeWhite=smooth((y-97)/50)*smooth((38-(r-b))/30)
        light=(.55*cheeks+.39*s)*np.clip(detail,-9,9)+ref*aligned*(.37*s+.29*hair+.46*brows)
        light+=s*(pores+tone-marks-8.5*smooth((blur(y,7)-142)/65)*(.55+.45*cheeks))
        heat=(warm*s-marks*s*.10+3.1*veins*eyeWhite*median)*day
        delta=np.stack((light+heat*.85,light-heat*.31,light-heat*.27),axis=2)*(EDGE*day)[:,:,None]
        colored=np.clip(np.rint(roi.astype(np.float32)+np.clip(delta,-19,16)),0,255).astype(np.uint8)
        # Per-frame glance micro-saccades; phase wraps at the neutral loop point.
        p=n/(N-1)
        cycles=6*p+(.09 if self.id.startswith('mira') else .18)
        flick=math.tanh(3.1*math.sin(2*math.pi*cycles))
        envelope=math.sin(math.pi*p)**2
        if blink: envelope*=min(1,min(min((n-k)%1500,(k-n)%1500) for k in blink)/6)
        center_shift=max(0.35,float(np.median(median)))
        mx=(self.asymX*center_shift+envelope*(1.15*flick)*sum(self.eyeMasks))*EDGE
        my=(self.asymY*center_shift+envelope*(.45*math.sin(2*math.pi*p*9+.5))*sum(self.lower))*EDGE
        warped=cv.remap(colored,GX+mx,GY+my,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        out=im.copy();out[Y0:Y1,X0:X1]=warped
        d=np.abs(warped.astype(np.int16)-roi)
        return out,np.array([d.mean(),float(np.max(np.abs(mx))),float(np.max(np.abs(my)))])

def job(item):
    id,night,out=item; src=OLD/'listening'/f'detail-{id}{"-night" if night else ""}-listen.mp4'
    orig=src.name.removeprefix('detail-')
    k=json.loads((BASE/'blink-metrics.json').read_text())['clips'][orig]['plannedBlinkFrames']
    dst=out/f'{id}{"-night" if night else ""}-listen.mp4'
    dec=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-threads','1','-i',str(src),'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'],stdout=subprocess.PIPE)
    enc=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','720x1280','-framerate','25','-i','-','-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-threads','2','-crf','20','-pix_fmt','yuv420p','-an','-movflags','+faststart',str(dst)],stdin=subprocess.PIPE)
    grade=Portrait(id); n=0; stats=[];first=None
    while raw:=dec.stdout.read(W*H*3):
        im=np.frombuffer(raw,np.uint8).reshape((H,W,3))
        if n==1499 and first is not None:
            frame,data=first
        else:
            frame,data=grade.frame(im,n,1500,k,night)
        if n==0:first=(frame.copy(),data)
        stats.append(data);enc.stdin.write(frame.tobytes());n+=1
    assert dec.wait()==0
    enc.stdin.close();assert enc.wait()==0 and n==1500
    s=np.stack(stats)
    return dst.name,dict(frames=n,blink_timing_reference=len(k),mean_pixel_delta_face_window=round(float(s[:,0].mean()),3),max_xy_warp=np.max(s[:,1:],axis=0).round(3).tolist(),size=dst.stat().st_size,source=src.name)

def still(path,n=120):
    raw=subprocess.check_output(['ffmpeg','-v','error','-threads','1','-ss',str(n/25),'-i',str(path),'-frames:v','1','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
    return Image.frombytes('RGB',(W,H),raw)

def sheets(out,live=False):
    for id in EYES:
        l,r,y,ny,h=EYES[id]; cx=round((l+r)/2); src=OLD/'listening'/f'detail-{id}-listen.mp4'
        ns=76 if id=='mira-2' else 45
        before=still(src,ns)
        if live: after=still(out/f'{id}-listen.mp4',ns)
        else: after=Image.fromarray(Portrait(id).frame(np.asarray(before),ns,1500,[],False)[0])
        boxes=[(cx-136,max(95,h-75),cx+136,ny+100),(cx-104,y-47,cx+104,ny+28)]
        p=Image.new('RGB',(1080,1140),'#101318');d=ImageDraw.Draw(p)
        font=lambda n:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',n)
        d.text((24,16),id.upper()+' / FACE DETAIL',font=font(32),fill='white')
        d.text((24,67),'PREVIOUS PASS / BEFORE',font=font(19),fill='#b9c3cf')
        d.text((552,67),'REWORK / AFTER',font=font(19),fill='#82e5d7')
        for j,i in enumerate((before,after)):
            for k,box in enumerate(boxes):
                im=i.crop(box)
                im.thumbnail((504,630)) if k==0 else None
                if k==0:im=im.resize((410,round(im.height*410/im.width)),Image.Resampling.LANCZOS)
                else:im=im.resize((504,round(im.height*504/im.width)),Image.Resampling.LANCZOS)
                p.paste(im,(24+j*528,102 if k==0 else 710))
        p.save(out/f'{id}-before-after.webp',quality=91,method=6)
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('--out',type=Path,required=True);a.add_argument('--sheets-only',action='store_true');a.add_argument('--workers',type=int,default=5)
    z=a.parse_args();z.out.mkdir(exist_ok=True,parents=True)
    if z.sheets_only: sheets(z.out);raise SystemExit
    tasks=[(id,n,z.out) for id in EYES for n in (False,True)]
    result={}
    with concurrent.futures.ThreadPoolExecutor(z.workers) as pool:
        for name,stats in pool.map(job,tasks): result[name]=stats;print(name,stats,flush=True)
    sheets(z.out,True)
    (z.out/'frame-audit.json').write_text(json.dumps(result,indent=2)+'\n')
