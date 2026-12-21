#!/usr/bin/env python3
"""Verify decoded 12-frame seams and compose one close frame per state."""
import argparse, concurrent.futures,hashlib, json,subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image,ImageDraw,ImageFont
from render import Person,RIG,STATES,LABELS,W,H,FPS
cv.setNumThreads(1)
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONT=lambda n:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',n)
def read(*cmd):return subprocess.check_output(cmd)
def inspect(path,N,indices,color=False):
    meta=json.loads(read('ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration','-of','json',str(path)))['streams']
    assert len(meta)==1,meta
    s=meta[0];assert (s['codec_name'],s['codec_type'],s['width'],s['height'],s['avg_frame_rate'],int(s['nb_frames']))==('h264','video',W,H,'25/1',N),meta
    assert abs(float(s['duration'])-N/FPS)<.001
    fmt='rgb24' if color else 'gray'
    f='select='+'+'.join(f'eq(n\\,{n})' for n in indices)+f',format={fmt}'
    raw=read('ffmpeg','-nostdin','-v','error','-threads','2','-i',str(path),'-map','0:v:0','-vf',f,'-fps_mode','passthrough','-threads','1','-f','rawvideo','-')
    nbytes=W*H*(3 if color else 1);assert len(raw)==len(indices)*nbytes,(len(raw),path)
    dims=(H,W,3) if color else (H,W)
    return dict(zip(indices,np.frombuffer(raw,np.uint8).reshape((len(indices),*dims))))
def mae(a,b,region):
    q=np.abs(a.astype(np.int16)-b)
    x,y,r,d=region
    return (round(float(q.mean()),3),round(float(q[y:d,x:r].mean()),3))
def luma(x):return cv.cvtColor(x,cv.COLOR_RGB2GRAY)
def detail(x):
    p=x.astype(np.float32)
    return float((p-cv.GaussianBlur(p,(0,0),1.2)).std())
def one(id,root,src):
    base=root/'clips'/id
    states=json.loads((base/'rig.json').read_text())
    actor=Person(id,src/f'{id}.png')
    (l,r,m,chin,_)=RIG[id];cx=int((l[0]+r[0])*.5); yy=int((l[1]+r[1])*.5)
    crop=(max(0,cx-320),max(0,yy-270),min(W,cx+320),min(H,chin+102))
    variants={}; frames={}; heads={}; tails={}; guards={}; stats={}
    for s,N in STATES.items():
        p=base/(s+'.mp4')
        num=states[s]['contact_frame']
        idx=sorted({*range(6),*range(N-6,N),num})
        rows=inspect(p,N,idx,True)
        frames[s]=rows[num].copy()
        head,tail=luma(rows[0]),luma(rows[N-1])
        heads[s]=head;tails[s]=tail
        chin2=min(H,chin); sel=(slice(yy+35,chin2-90),slice(cx-125,cx+130))
        src_y=luma(actor.night if s.startswith('night-') else actor.day)
        retain=detail(head[sel])/max(.001,detail(src_y[sel]))
        guards[s]=max(max(mae(luma(rows[ix]),luma(rows[ix+1]),crop)) for ix in [0,1,2,3,4,N-6,N-5,N-4,N-3,N-2])
        stats[s]={'frames':N,'fractional_detail_rms_at_neutral':round(retain,3),'guard_motion_mae':guards[s],
           'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'review_frame':num}
        assert retain>.68,(id,s,retain)
        assert guards[s]<3,(id,s,guards[s])
    diff={}
    for br in ('day-to-night','night-to-day'):
        rr=inspect(base/(br+'.mp4'),12,list(range(12)))
        first,last=rr[0],rr[11]
        steps=[mae(rr[i],rr[i+1],crop) for i in range(11)]
        stat={'first_to_last_luma_mae_frame_and_face':mae(first,last,crop),'max_step_luma_mae_frame_and_face':[max(s[0] for s in steps),max(s[1] for s in steps)]}
        diff[br]=(first,last,stat)
    checks=[]
    # Shared neutral endpoints; the six decoded frames on each side and their adjacent deltas
    # were already verified above. Check every ordered state pair including self.
    for a in STATES:
        for b in STATES:
            aa=a.startswith('night-');bb=b.startswith('night-')
            if aa==bb:
                e=mae(tails[a],heads[b],crop)
                assert max(e)<4.0,(id,a,b,e)
                checks.append({'from':a,'to':b,'clip':'neutral guards (6+6 frames)','mae':e})
            else:
                br='night-to-day' if aa else 'day-to-night'
                f,l,d=diff[br]
                e=(mae(tails[a],f,crop),mae(l,heads[b],crop))
                assert max(max(k) for k in e)<4.0,(id,a,b,e)
                checks.append({'from':a,'to':b,'clip':br,'bridge_edge_mae':e})
    img=Image.new('RGB',(1408,1780),'#101318');pen=ImageDraw.Draw(img)
    pen.text((22,17),f'{id.upper()}  /  NEURAL V8',font=FONT(29),fill='#f7f3e9')
    pen.text((23,58),'13 станів · кадри з готових MP4 · одна затверджена база',font=FONT(16),fill='#aeb8c2')
    for s,(k,N) in zip(STATES,enumerate(STATES.values())):
        xx=23+(k%4)*346; y=98+(k//4)*415
        p=Image.fromarray(frames[s]).crop(crop)
        p.thumbnail((322,363),Image.Resampling.LANCZOS)
        img.paste(p,(xx+(322-p.width)//2,y+26))
        pen.text((xx,y),f'{k+1:02d} / {LABELS[s]}',font=FONT(19),fill='#e8f4ed')
        pen.text((xx,y+395),f'{stats[s]["review_frame"]/FPS:.2f} с  ·  25 fps',font=FONT(14),fill='#93b2b1')
    (root/'sheets').mkdir(exist_ok=True)
    img.save(root/'sheets'/f'{id}-states.webp',quality=92,method=6)
    return id,{'states':stats,'bridges':{k:v[2] for k,v in diff.items()},'pairs':checks}

p=argparse.ArgumentParser()
p.add_argument('--src',type=Path,required=True);p.add_argument('--root',type=Path,required=True)
a=p.parse_args()
with concurrent.futures.ThreadPoolExecutor(5) as w:
    results=dict(w.map(lambda id:one(id,a.root,a.src),RIG))
day=max(max(x['mae']) for q in results.values() for x in q['pairs'] if 'mae' in x)
lit=max(max(max(k) for k in x['bridge_edge_mae']) for q in results.values() for x in q['pairs'] if 'bridge_edge_mae' in x)
sumclips=sum(len(x['states']) for x in results.values())
summary={'state_clips':sumclips,'light_bridges':12,'ordered_pairs':sum(len(q['pairs']) for q in results.values()),
'worst_same_light_edge_luma_mae_8bit':day,'worst_bridge_edge_luma_mae_8bit':lit,
'worst_guard_adjacent_mae_8bit':max(s['guard_motion_mae'] for p in results.values() for s in p['states'].values()),
'min_neutral_detail_ratio':min(s['fractional_detail_rms_at_neutral'] for p in results.values() for s in p['states'].values())}
assert summary['state_clips']==78 and summary['ordered_pairs']==1014
(a.root/'decoded-qa.json').write_text(json.dumps({'summary':summary,'portraits':results},indent=2)+'\n')
print(json.dumps(summary,indent=2))
