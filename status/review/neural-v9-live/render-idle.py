#!/usr/bin/env python3
"""Periodic handheld idle rig driven by the same, approved, unmixed v8 PNGs."""
import argparse, concurrent.futures, hashlib, importlib.util, json, math, subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image,ImageDraw,ImageFont
cv.setNumThreads(1)
HERE=Path(__file__).resolve().parent
FPS=25; W,H=1080,1920
IDS=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']
# Per-character length, key blink times (seconds) and an off-camera eyeline beat.
PLAN={
 'mira-1':(18.4,[1.34,4.27,8.94,12.42,16.79],10.30,-1),
 'mira-2':(19.2,[1.86,5.63,9.21,14.18,17.92],6.92,1),
 'mira-3':(18.0,[.99,3.54,8.37,12.46,15.87],14.03,-1),
 'marko-1':(17.6,[1.29,4.79,9.03,12.10,16.21],6.76,1),
 'marko-2':(19.2,[2.12,5.08,9.61,14.64,17.54],12.09,-1),
 'marko-3':(18.4,[1.48,4.17,8.66,11.86,16.88],14.42,1)}
def load_model(path):
    spec=importlib.util.spec_from_file_location('v8_rig',path)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
def ease(t):
    t=min(1.,max(0.,t));return t*t*t*(10+t*(-15+6*t))
def circular(t,c,d):
    return min(abs(t-c),d-abs(t-c))
def blink(t,center,d,L,R):
    z=(t-center+d/2)%d-d/2
    return ease(1-abs(z)/(L if z<0 else R))
def wave(p,n,s):return math.sin(2*math.pi*(n*p+s))

def control(id,k):
    dur,events,glance,side=PLAN[id];p=k/(FPS*dur); t=p*dur
    i=IDS.index(id);h=.081+.143*i
    eyes=max(.99*blink(t,g,dur,[.075,.095,.086,.073,.089][j],[.124,.143,.111,.132,.104][j]) for j,g in enumerate(events))
    look=ease((t-(glance-.63))/.37)*(1-ease((t-(glance+.34))/.44))
    # Integer harmonics on normalized cycle ensure C∞ seam for grip and breathing;
    # slow-frame drift and high-frequency finger motion share this periodic phase.
    dx=17.4*wave(p,1,h)+6.4*wave(p,2,.48-h)+3.6*wave(p,3,h+.15)+1.55*wave(p,27,h+.08)+.61*wave(p,47,.74-h)
    dy=11.2*wave(p,1,.62+h)+5.0*wave(p,2,.16-h)+2.4*wave(p,4,h)+1.25*wave(p,31,.46-h)+.6*wave(p,53,h)
    tilt=.61*wave(p,1,.22+h)+.19*wave(p,3,.32-h)+.055*wave(p,29,h)+.039*wave(p,41,.63-h)
    grip=(1.075 if i==4 else 1.071)+.0034*wave(p,2,h)+.002*wave(p,3,.08+h)
    breath=4.2*wave(p,4,h)+.9*wave(p,8,.50-h)
    eyeX=2.15*math.tanh(2.6*wave(p,7,h))+.68*wave(p,19,h)+side*21*look
    eyeY=1.6*math.tanh(2.9*wave(p,5,.3-h))+.5*wave(p,13,h)+1.75*look
    headX=3.0*wave(p,2,h)+side*12*look
    headY=2.1*wave(p,3,.21+h)+.85*wave(p,4,.61-h)
    roll=.39*wave(p,2,.31+h)+side*.38*look
    brow=1.7*wave(p,3,h)+2.5*look
    return dict(dx=dx,dy=dy,tilt=tilt,grip=grip,shoulder=breath,close=eyes,gazeX=eyeX,gazeY=eyeY,yaw=headX,pitch=headY,roll=roll,brow=brow,glance=look)

def frame(a,z):
    out=a.day.copy()
    for i,d in enumerate(a.eyedata):
        a.eye(out,d,z['close']*(1 if i==0 else .965),z['gazeX'],z['gazeY'],z['brow'])
    i,j,k,l=a.sb
    out[j:l,i:k]=cv.remap(out[j:l,i:k].copy(),a.sx,a.sy-z['shoulder']*a.shoulder,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
    i,j,k,l=a.facebox
    v=math.radians(z['roll'])
    out[j:l,i:k]=cv.remap(out[j:l,i:k].copy(),a.fx-z['yaw']*a.yaw_field+v*a.rollx,a.fy-z['pitch']*a.pitch_field-v*a.rolly,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
    M=cv.getRotationMatrix2D((W*.5,H*.48),z['tilt'],z['grip'])
    M[0,2]+=z['dx'];M[1,2]+=z['dy']
    # Prove frame boundaries are covered by the same photo, not reflected padding.
    inv=cv.invertAffineTransform(M)
    corners=np.array([[0,0,1],[W-1,0,1],[0,H-1,1],[W-1,H-1,1]],dtype=np.float64)@inv.T
    assert corners[:,0].min()>=1 and corners[:,0].max()<W-1
    assert corners[:,1].min()>=1 and corners[:,1].max()<H-1
    return cv.warpAffine(out,M,(W,H),flags=cv.INTER_CUBIC,borderMode=cv.BORDER_REFLECT_101)

def render(id,source,model,out):
    d,b,glance,direction=PLAN[id];N=round(d*FPS)
    image=model.Person(id,source)
    dst=out/'loops'/f'{id}-idle.mp4'
    proc=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size',f'{W}x{H}','-framerate',str(FPS),'-i','-',
      '-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
      '-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','250','-an','-movflags','+faststart',str(dst)],stdin=subprocess.PIPE)
    ctl=[]
    try:
        for k in range(N):
            z=control(id,k);ctl.append(z)
            proc.stdin.write(frame(image,z).tobytes())
    finally:proc.stdin.close()
    assert proc.wait()==0
    close=control(id,N)
    err=max(abs(ctl[0][q]-close[q]) for q in close)
    assert err<1e-10
    print(id,N,dst.stat().st_size,flush=True)
    return id,dict(file=dst.name,frames=N,seconds=d,fps=FPS,blink_seconds=b,glance_seconds=glance,glance_direction=direction,
        blink_cyclic_intervals_seconds=[round((b[(i+1)%len(b)]-x)%d,3) for i,x in enumerate(b)],
        camera_dx_px_minmax=[round(min(x['dx'] for x in ctl),2),round(max(x['dx'] for x in ctl),2)],
        camera_dy_px_minmax=[round(min(x['dy'] for x in ctl),2),round(max(x['dy'] for x in ctl),2)],
        camera_roll_deg_absmax=round(max(abs(x['tilt']) for x in ctl),3),periodic_control_closure_error=err,sha256=hashlib.sha256(dst.read_bytes()).hexdigest())

def main():
    q=argparse.ArgumentParser()
    q.add_argument('--src',type=Path,required=True)
    q.add_argument('--rig',type=Path,default=HERE.parent/'neural-v8-clips'/'render.py')
    q.add_argument('--out',type=Path,default=HERE)
    q.add_argument('--workers',type=int,default=6)
    a=q.parse_args()
    a.out.mkdir(parents=True,exist_ok=True); (a.out/'loops').mkdir(exist_ok=True)
    m=load_model(a.rig)
    old=json.loads((a.src.parent/'manifest.json').read_text())
    for id in IDS:
        f=a.src/(id+'.png')
        assert hashlib.sha256(f.read_bytes()).hexdigest()==old['portraits'][id]['output_sha256'],id
    with concurrent.futures.ThreadPoolExecutor(a.workers) as e:
        rows=dict(e.map(lambda id:render(id,a.src/(id+'.png'),m,a.out),IDS))
    (a.out/'idle-motion.json').write_text(json.dumps(rows,indent=2)+'\n')
if __name__=='__main__':main()
