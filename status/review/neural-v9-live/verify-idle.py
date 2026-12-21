#!/usr/bin/env python3
"""Measure decoded idle continuity, texture and motion, then build six close-up sheets."""
import argparse, concurrent.futures, hashlib, importlib.util, json,subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image,ImageDraw,ImageFont
cv.setNumThreads(1)
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('v9',HERE/'render-idle.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
F='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONT=lambda n:ImageFont.truetype(F,n)
def call(*args):return subprocess.check_output(args)

def decoded(path,n,scale):
    w,h=scale
    b=call('ffmpeg','-nostdin','-v','error','-threads','2','-i',str(path),'-map','0:v:0','-vf',f'scale={w}:{h}:flags=area,format=gray','-fps_mode','passthrough','-threads','1','-f','rawvideo','-')
    assert len(b)==n*w*h,(path,len(b),n*w*h)
    return np.frombuffer(b,np.uint8).reshape((n,h,w))

def colors(path,ix):
    f='select='+'+'.join(f'eq(n\\,{n})' for n in ix)+',format=rgb24'
    raw=call('ffmpeg','-nostdin','-v','error','-threads','2','-i',str(path),'-map','0:v:0','-vf',f,'-fps_mode','passthrough','-threads','1','-f','rawvideo','-')
    return dict(zip(ix,np.frombuffer(raw,np.uint8).reshape((len(ix),r.H,r.W,3))))

def qa(id,src,out,old):
    dur,blinks,look,side=r.PLAN[id];n=round(dur*r.FPS);p=out/'loops'/f'{id}-idle.mp4'
    vv=json.loads(call('ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration','-of','json',str(p)))['streams']
    assert len(vv)==1
    v=vv[0]
    assert (v['codec_name'],v['codec_type'],v['width'],v['height'],v['avg_frame_rate'],int(v['nb_frames']),float(v['duration']))==('h264','video',1080,1920,'25/1',n,dur)
    seq=decoded(p,n,(270,480))
    diffs=np.array([np.mean(np.abs(seq[z].astype(np.int16)-seq[(z+1)%n])) for z in range(n)])
    last=float(diffs[-1])
    q95=float(np.percentile(diffs[:-1],95))
    assert last<max(2.6,2.1*q95),(id,last,q95)
    assert np.min(diffs)>.001,(id,'static repeat',np.min(diffs))
    (l,rr,m,chin,_)=old.RIG[id];cx=int((l[0]+rr[0])*.5);ey=int((l[1]+rr[1])*.5)
    box=(max(0,cx-295),max(0,ey-235),min(1080,cx+295),min(1920,chin+102))
    angles=[r.control(id,i) for i in range(n)]
    left=min(range(n),key=lambda j:angles[j]['dx']); right=max(range(n),key=lambda j:angles[j]['dx'])
    picks=[(0,'початок'),(left,'дрейф ліворуч'),(right,'дрейф праворуч'),(round(blinks[2]*25),'кліпання'),(round(look*25),'погляд убік'),(n-1,'останній кадр')]
    f=colors(p,sorted(set(i for i,_ in picks)))
    end=f[n-1];start=f[0];lr=cv.cvtColor(start,cv.COLOR_RGB2GRAY).astype(np.int16);rrr=cv.cvtColor(end,cv.COLOR_RGB2GRAY).astype(np.int16)
    z=np.abs(lr-rrr);x,y,xx,yy=box
    crease=float(z[y:yy,x:xx].mean())
    assert crease<5.0,(id,crease)
    controls=[r.control(id,k) for k in (0,n)]
    assert max(abs(controls[0][q]-controls[1][q]) for q in controls[0])<1e-10
    q=Image.new('RGB',(1080,1032),'#101318');d=ImageDraw.Draw(q)
    d.text((24,16),f'{id.upper()} /  РУХ КАМЕРИ',font=FONT(29),fill='#fdf5ec')
    d.text((24,57),f'{dur:.1f} с  ·  25 fps  ·  1080 × 1920  ·  кадри з готового відео',font=FONT(17),fill='#aeb8c2')
    for i,(k,label) in enumerate(picks):
        u=24+(i%3)*352;v0=104+(i//3)*452
        im=Image.fromarray(f[k]).crop(box);im.thumbnail((325,399),Image.Resampling.LANCZOS)
        q.paste(im,(u+(325-im.width)//2,v0+29))
        d.text((u,v0),f'{label}  /  {k/25:.2f} с',font=FONT(17),fill='#e8f4ed')
    dest=out/'sheets'/f'{id}-idle.webp';q.save(dest,quality=91,method=6)
    return id,dict(file=str(p.relative_to(out)),seconds=dur,frames=n,fps=25,
      blink_seconds=blinks,blink_cyclic_intervals_seconds=[round((blinks[(i+1)%len(blinks)]-s)%dur,3) for i,s in enumerate(blinks)],
      glance_seconds=look,glance_direction=side,adjacent_270_luma_mae_min=round(float(diffs.min()),3),
      adjacent_270_luma_mae_p95=round(q95,3),last_to_first_270_luma_mae=round(last,3),decoded_face_window_seam_luma_mae=round(crease,3),
      camera_dx_px_minmax=[round(min(z['dx'] for z in angles),2),round(max(z['dx'] for z in angles),2)],
      camera_dy_px_minmax=[round(min(z['dy'] for z in angles),2),round(max(z['dy'] for z in angles),2)],
      camera_roll_deg_absmax=round(max(abs(z['tilt']) for z in angles),3),
      sha256=hashlib.sha256(p.read_bytes()).hexdigest())

def main():
    a=argparse.ArgumentParser()
    a.add_argument('--src',type=Path,required=True)
    a.add_argument('--rig',type=Path,default=HERE.parent/'neural-v8-clips/render.py')
    a.add_argument('--out',type=Path,default=HERE)
    p=a.parse_args();m=r.load_model(p.rig);(p.out/'sheets').mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(4) as e:
        rows=dict(e.map(lambda id:qa(id,p.src,p.out,m),r.IDS))
    (p.out/'idle-motion.json').write_text(json.dumps(rows,indent=2)+'\n')
    print(json.dumps({id:[v['seconds'],v['last_to_first_270_luma_mae'],v['adjacent_270_luma_mae_p95'],v['decoded_face_window_seam_luma_mae']] for id,v in rows.items()},indent=2))
if __name__=='__main__':main()
