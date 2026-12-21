#!/usr/bin/env python3
"""Source-only detail recovery. No generated features, neural weights or added texture."""
import argparse, concurrent.futures, json, os, subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont

cv.setNumThreads(1)
HERE = Path(__file__).resolve().parent
BASE = HERE.parent
PROJ = BASE.parent / 'neural-v2' / 'portraits'
# Broad frame-space exposure windows, not alpha mattes; no hard hair/skin edges.
CENTRES = {'marko-1':(358,334),'marko-2':(366,352),'marko-3':(363,345),
           'mira-1':(354,315),'mira-2':(345,312),'mira-3':(330,317)}
X0,Y0,X1,Y1=104,65,620,614
W,H = 720,1280

def blur(a,s): return cv.GaussianBlur(a,(0,0),s,borderType=cv.BORDER_REFLECT_101)
def smooth(a):
    t=np.clip(a,0,1)
    return t*t*(3-2*t)

class Grade:
    def __init__(self,id):
        self.ref = np.asarray(Image.open(PROJ/(id+'.jpg')).convert('RGB'))[Y0:Y1,X0:X1]
        r=cv.cvtColor(self.ref,cv.COLOR_RGB2GRAY).astype(np.float32)
        # Band-pass the real source, not a random pore/eyelight overlay.
        self.ref_detail = blur(r,.55)-blur(r,2.4)
        self.ref_small = cv.resize(r,(172,183),interpolation=cv.INTER_AREA).astype(np.uint8)
        self.flow=cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_ULTRAFAST)
        self.flow.setUseSpatialPropagation(True)
        y,x = np.mgrid[Y0:Y1,X0:X1].astype(np.float32)
        cx,cy=CENTRES[id]
        self.zone=np.exp(-(((x-cx)/177)**2+((y-cy)/224)**2)*1.6).astype(np.float32)
        self.face=np.exp(-(((x-cx)/100)**2+((y-cy-16)/127)**2)*1.1).astype(np.float32)
        self.edge=smooth((x-X0)/27)*smooth((X1-1-x)/27)*smooth((y-Y0)/27)*smooth((Y1-1-y)/27)
        self.x=x-X0;self.y=y-Y0
        self.edge=np.ascontiguousarray(self.edge)
    def frame(self,im):
        roi=im[Y0:Y1,X0:X1]
        y=cv.cvtColor(roi,cv.COLOR_RGB2GRAY).astype(np.float32)
        yf=blur(y,.68)
        core=blur(y,2.4)
        detail=yf-core
        r,g,b=roi.transpose(2,0,1).astype(np.float32)
        skin=smooth((r-b-6)/25)*smooth((r-g-1)/13)*self.face
        # Dodge wax-like compressed highlights gently without lifting deep shadows.
        roll=-5.0*smooth((core-135)/68)*skin
        strength=.32*self.zone+.11*skin
        rec=strength*np.clip(detail,-12,12)
        # Allow current hair/iris edges to retain fine detail without drawing outlines.
        rec+=.17*self.zone*np.clip(y-yf,-5,5)
        cur_small=cv.resize(y,(172,183),interpolation=cv.INTER_AREA).astype(np.uint8)
        flow=self.flow.calc(cur_small,self.ref_small,None)
        big=cv.resize(flow,(X1-X0,Y1-Y0))
        dx=big[:,:,0]*((X1-X0)/172)
        dy=big[:,:,1]*((Y1-Y0)/183)
        x=self.x+dx;y0=self.y+dy
        lifted=cv.remap(self.ref_detail,x,y0,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        # Reject strong outline mismatches and unstable correspondences; use only very low amplitude.
        coherent=np.exp(-((np.abs(dx)+np.abs(dy))/25.)**2)
        consistent=(.35+.65*smooth((lifted*detail+1)/7))
        source=np.clip(lifted,-4.5,4.5)*(.22*skin)*coherent*consistent
        delta=np.clip((roll+rec+source)*self.edge,-8,7)
        out=im.copy()
        out[Y0:Y1,X0:X1]=np.clip(np.rint(roi.astype(np.float32)+delta[:,:,None]),0,255).astype(np.uint8)
        return out,delta

def enc(args):
    src,dst,id,cuts,shot=args
    dec=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-threads','1','-i',str(src),'-map','0:v:0','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'],stdout=subprocess.PIPE)
    encode=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','720x1280','-framerate','25','-i','-','-i',str(src),'-map','0:v:0','-map','1:a?','-c:a','copy','-c:v','libx264','-preset','veryfast','-threads','2','-crf','20','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',str(dst)],stdin=subprocess.PIPE)
    grader=Grade(id); n=0; peak=0; amps=[]; before={};after={};img=None;first=None
    wanted={x for c in cuts for x in (c-1,c)}
    rawlen=W*H*3
    while raw:=dec.stdout.read(rawlen):
        assert len(raw)==rawlen
        im=np.frombuffer(raw,np.uint8).reshape((H,W,3))
        obj,delta=grader.frame(im)
        if n==0: first=(raw,obj.copy())
        # Byte-identical source endpoints receive an identical grade.
        if n and raw==first[0]: obj=first[1]
        peak=max(peak,float(np.abs(delta).max()))
        amps.append(float(np.abs(delta).mean()))
        if n in wanted: before[n]=im.copy();after[n]=obj.copy()
        if n==shot: img=(im.copy(),obj.copy())
        encode.stdin.write(obj.tobytes());n+=1
    assert dec.wait()==0
    encode.stdin.close();assert encode.wait()==0
    assert n>0 and img is not None
    trans=[]
    def diff(a,b):
        aa=cv.cvtColor(a,cv.COLOR_RGB2GRAY).astype(np.float32)
        bb=cv.cvtColor(b,cv.COLOR_RGB2GRAY).astype(np.float32)
        return [round(float(np.abs(aa-bb).mean()),3), round(float(np.abs(aa[Y0:Y1,X0:X1]-bb[Y0:Y1,X0:X1]).mean()),3)]
    for c in cuts: trans.append({'frame':c,'before_luma_mae_frame_and_face_window':diff(before[c-1],before[c]),'after':diff(after[c-1],after[c])})
    return dst, {'frames':n,'max_delta_8bit':round(peak,3),'mean_abs_delta_face_window_8bit':round(float(np.mean(amps)),3),'cuts':trans},img

def sheet(rows,path):
    faces=sorted(rows.keys())
    labels=['BEFORE / 720 source','AFTER / source detail + softer highlights']
    sw=345;sh=267
    pic=Image.new('RGB',(1080,905),'#101318');d=ImageDraw.Draw(pic)
    fp='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    font=lambda size:ImageFont.truetype(fp,size)
    d.text((24,16),'NEURAL V6 / PORTRAIT DETAIL',font=font(31),fill='#f8f2e9')
    d.text((25,60),'Same decoded frame, fixed crop, no face generation  /  left: before  right: after',font=font(16),fill='#b9c3cf')
    for i,id in enumerate(faces):
        x=24+(i%3)*352;y=103+(i//3)*390
        d.text((x,y),id.upper(),font=font(19),fill='#ffffff')
        cx,cy=CENTRES[id]
        for j,im in enumerate(rows[id]):
            im=Image.fromarray(im).crop((cx-138,cy-190,cx+138,cy+241)).resize((166,260),Image.Resampling.LANCZOS)
            pic.paste(im,(x+j*171,y+32))
        d.text((x,y+300),'BEFORE',font=font(14),fill='#aeb8c2')
        d.text((x+171,y+300),'AFTER',font=font(14),fill='#82e5d7')
    pic.save(path,quality=89,method=6)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--workers',type=int,default=3)
    p.add_argument('--all',action='store_true',help='render all 60s listening loops and 12f light ramps alongside the demos')
    a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    jobs=[]
    for src in sorted((BASE/'demos').glob('*.mp4')):
        id=src.name[:src.name.index('-',src.name.index('-')+1)]
        cuts=json.loads((BASE/'demo-qa.json').read_text())[src.name]['cutFrames']
        jobs.append((src,a.out/('detail-'+src.name),id,cuts,45))
    for id in CENTRES:
        for kind in (('', '-night') if a.all else ('',)):
            src=BASE/'listening'/f'{id}{kind}-listen.mp4'
            if not a.all:
                dst=a.out/f'{id}-source-sample.mp4'
                subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-i',str(src),'-t','2.4','-c','copy',str(dst)],check=True)
                src=dst
            jobs.append((src,a.out/('detail-'+src.name),id,[],27))
    if a.all:
        for src in sorted((BASE/'light-bridges').glob('*.mp4')):
            id=src.name[:src.name.index('-',src.name.index('-')+1)]
            jobs.append((src,a.out/('detail-'+src.name),id,[],5))
    data={};rows={}
    with concurrent.futures.ThreadPoolExecutor(a.workers) as pool:
        for dst,info,imgs in pool.map(enc,jobs):
            print(dst.name,info,flush=True)
            data[dst.name]=info
            if 'source-sample' in dst.name or dst.name.endswith('-listen.mp4') and '-night-' not in dst.name:
                id=dst.name.removeprefix('detail-').split('-')[0]+'-'+dst.name.removeprefix('detail-').split('-')[1]
                rows[id]=imgs
    sheet(rows,a.out/'portraits-before-after.webp')
    (a.out/'frame-audit.json').write_text(json.dumps(data,indent=2)+'\n')
