"""Decode the delivered MP4s, make close-up sheets and verify state cues."""
import argparse, hashlib, io, json, math, subprocess as sp
from pathlib import Path
import cv2, mediapipe as mp, numpy as np
from PIL import Image,ImageDraw,ImageFont
from render import STATES,NAMES,ID
p=Path(__file__).parent
KEY={'listen':.40,'think':.84,'smile':.88,'empathy':.84,'hello':.68,'goodbye':1.04}
MOTION={'listen':(.4,1.12,1.68,4.84),'think':(.04,.44,1.08,1.60),'smile':(.08,.44,.88,1.84),
        'empathy':(.08,.48,1.08,1.84),'hello':(.12,.48,.72,1.64),'goodbye':(.12,.80,1.12,1.72)}
FF=['ffmpeg','-hide_banner','-loglevel','error','-nostdin','-threads','1','-filter_threads','1']
def probe(a): return json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(a)]))['streams']
def still(a,t):
    b=sp.check_output(FF+['-ss',str(t),'-i',str(a),'-frames:v','1','-f','image2pipe','-c:v','png','-'])
    return Image.open(io.BytesIO(b)).convert('RGB')
def ratio(q,i,j,k,l):
    up=q[j]-q[i]; axis=q[l]-q[k]; w=np.linalg.norm(axis); n=np.array([-axis[1],axis[0]])/w
    return float(abs(up@n)/w)
def audit(a,task,expected):
    [v]=probe(a)
    assert (v['width'],v['height'],v['pix_fmt'],v['codec_name'],v['avg_frame_rate'],int(v['nb_frames']))==(720,1280,'yuv420p','h264','25/1',expected)
    f=sp.Popen(FF+['-i',str(a),'-an','-vf','scale=360:640','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=sp.PIPE)
    cfg=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(task)),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,output_face_blendshapes=True,output_facial_transformation_matrixes=True)
    data=[]; rgb=[]
    with mp.tasks.vision.FaceLandmarker.create_from_options(cfg) as d:
      for i in range(expected):
        b=f.stdout.read(360*640*3); assert len(b)==360*640*3
        im=np.frombuffer(b,dtype=np.uint8).reshape((640,360,3))
        res=d.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB,data=im),i*40)
        assert len(res.face_landmarks)==1,(a,i)
        q=np.array([(e.x*360,e.y*640) for e in res.face_landmarks[0]])
        bs={e.category_name:e.score for e in res.face_blendshapes[0]}
        matrix=res.facial_transformation_matrixes[0]
        roll=math.degrees(math.atan2(matrix[1,0],matrix[0,0]))
        pitch=math.degrees(math.atan2(-matrix[1,2],math.hypot(matrix[0,2],matrix[2,2])))
        yaw=math.degrees(math.atan2(matrix[0,2],matrix[2,2]))
        ex=[];ey=[]
        for start,end,iris in [(33,133,468),(362,263,473)]:
            edge=q[end]-q[start];norm=np.linalg.norm(edge)
            ax=edge/norm; ay=np.array([-ax[1],ax[0]]); off=q[iris]-(q[start]+q[end])/2
            ex.append(float(off@ax/norm));ey.append(float(off@ay/norm))
        data.append(dict(mouth=ratio(q,13,14,61,291),smile=(bs['mouthSmileLeft']+bs['mouthSmileRight'])/2,
            blink=min(bs['eyeBlinkLeft'],bs['eyeBlinkRight']),cheek=(bs['cheekSquintLeft']+bs['cheekSquintRight'])/2,
            brow=bs['browInnerUp'],roll=roll,pitch=pitch,yaw=yaw,gazeX=np.mean(ex),gazeY=np.mean(ey),
            eyeOpen=(ratio(q,159,145,33,133)+ratio(q,386,374,362,263))/2))
        rgb.append(im[95:275,102:260].copy())
    assert f.wait()==0
    d={k:np.array([x[k] for x in data]) for k in data[0]}
    image=np.array(rgb).astype(np.int16); delta=np.mean(np.abs(np.diff(image,axis=0)),axis=(1,2,3))
    def rd(z): return round(float(z),5)
    stats={k:{'min':rd(val.min()),'p05':rd(np.percentile(val,5)),'median':rd(np.median(val)),'p95':rd(np.percentile(val,95)),'max':rd(val.max())} for k,val in d.items()}
    seam={'lastToFirstRGBMAE':rd(np.abs(image[-1]-image[0]).mean()),'adjacentRGBP95':rd(np.percentile(delta,95))}
    return stats,{k:[rd(x) for x in v] for k,v in d.items()},seam
def show(name,source,ix,out):
    im=still(source,ix)
    im.save(out/f'{name}.webp',quality=92)
    return im

def run():
    cli=argparse.ArgumentParser()
    cli.add_argument('--task',type=Path,required=True)
    cli.add_argument('--out',type=Path,default=p/'gallery')
    cli.add_argument('--id',nargs='+',choices=ID,default=list(ID))
    cli.add_argument('--partial',action='store_true')
    a=cli.parse_args();d=a.out
    for x in ['frames','sheets']:(d/x).mkdir(parents=True,exist_ok=True)
    all_stats={}
    font=lambda n:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',n)
    for who in a.id:
        full=Image.new('RGB',(1010,843),'#f4efe6'); labels=ImageDraw.Draw(full);labels.text((16,12),ID[who]+' · шість станів',font=font(25),fill='#181512')
        strip=Image.new('RGB',(805,1511),'#f4efe6'); line=ImageDraw.Draw(strip)
        for k,key in enumerate(STATES):
            name=f'{who}-{key}';src=d/'clips'/f'{name}.mp4'; m=d/'logs'/f'{name}.json'
            if a.partial and not (src.is_file() and m.is_file()):continue
            base=json.loads(m.read_text())
            st,curve,seam=audit(src,a.task,base['frames'])
            chosen=KEY[key]; im=show(name,src,chosen,d/'frames')
            # Same face-centered window for all six states of the same digital character.
            box=(206,182,514,534) if who=='mira-1' else (202,205,510,557)
            close=im.crop(box).resize((308,352),Image.Resampling.LANCZOS)
            col,row=k%3,k//3;x,y=19+331*col,58+387*row
            full.paste(close,(x,y+22));labels.text((x,y),NAMES[key]+f' · {chosen:.2f} с',font=font(16),fill='#181512')
            line.text((14,12+249*k),NAMES[key],font=font(17),fill='#181512')
            for j,t in enumerate(MOTION[key]):
                f=still(src,t);sub=f.crop(box).resize((184,210),Image.Resampling.LANCZOS)
                strip.paste(sub,(12+198*j,38+249*k));line.text((14+198*j,231+249*k),f'{t:.2f} с',font=font(12),fill='white',stroke_fill='#181512',stroke_width=2)
                if (key=='listen' and j in [1,2]) or (key in ('hello','goodbye') and j==2):
                    f.save(d/'frames'/f'{name}-{j}.webp',quality=91)
            st0={k:v[round(chosen*25)] for k,v in curve.items()}
            previous=all_stats.get(who+'-listen',{}).get('selected',{})
            base.update(sha256=hashlib.sha256(src.read_bytes()).hexdigest(),seconds=round(base['frames']/25,2),
                details=st,selected=st0,selectedSecond=chosen,decodeSeam=seam if key=='listen' else None)
            all_stats[name]=base
            # Lip distance is normalized to mouth width; both QA samples and render are silent.
            if key=='listen':
                assert st['mouth']['p95']<.10,(name,st['mouth'])
                assert st['mouth']['p95']-st['mouth']['p05']<.055,(name,st['mouth'])
                assert st['blink']['max']>st['blink']['median']+.12,(name,st['blink'])
                assert st['pitch']['max']-st['pitch']['min']>2.,(name,st['pitch'])
                assert seam['lastToFirstRGBMAE'] < max(.15,seam['adjacentRGBP95']),(name,seam)
            if key in ['think','empathy','smile']:
                assert st0['mouth']<.10,(name,st0)
            if key=='think':
                assert st['gazeX']['max']-st['gazeX']['min']>.035,(name,st['gazeX'])
                assert st['gazeY']['max']-st['gazeY']['min']>.008 and st['pitch']['max']-st['pitch']['min']>2.5,(name,st['gazeY'])
            if key=='empathy':
                assert abs(st['roll']['max']-st['roll']['min'])>3,(name,st['roll'])
            if key in ('hello','goodbye'):
                assert st['pitch']['max']-st['pitch']['min']>2.,(name,st['pitch'])
        if not a.partial:
            normal=all_stats[who+'-listen']['selected']
            assert all_stats[who+'-smile']['selected']['smile']>normal['smile']+.08,who
            assert all_stats[who+'-empathy']['selected']['brow']>normal['brow']+.06,who
            full.save(d/'sheets'/f'{who}.webp',quality=94)
            strip.save(d/'sheets'/f'{who}-motion.webp',quality=91)
    o=d/('metrics-partial.json' if a.partial else 'metrics.json')
    o.write_text(json.dumps({'artifacts':all_stats},indent=2,ensure_ascii=False)+'\n')
if __name__=='__main__':run()
