#!/usr/bin/env python3
"""Check exact time bases and original AAC, then measure decoded boundaries."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,subprocess,sys
import cv2 as cv
import numpy as np
from grade import HERE,BASE,W,H,X0,X1,Y0,Y1,CENTRES,sheet

TARGET=Path(sys.argv[1])
info=json.loads((TARGET/'frame-audit.json').read_text())
legacy=json.loads((BASE/'blink-metrics.json').read_text())
expected={"listening":1500,"light-bridges":12,"demos":250}

def call(*args):return subprocess.check_output(args)

def probe(p):
    return json.loads(call('ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration','-of','json',str(p)))['streams']

def frames(p,idx):
    select='+'.join(f'eq(n\\,{n})' for n in idx)
    output=call('ffmpeg','-nostdin','-v','error','-threads','2','-i',str(p),
                '-map','0:v:0','-vf',f'select={select},format=gray','-fps_mode','passthrough',
                '-threads','1','-f','rawvideo','-')
    vals=np.frombuffer(output,np.uint8).reshape((len(idx),H,W))
    return dict(zip(sorted(idx),vals))

def mae(x,y):
    d=np.abs(x.astype(np.int16)-y)
    return [round(float(d.mean()),3),round(float(d[Y0:Y1,X0:X1].mean()),3)]

def one(entry):
    name,report=entry
    rawname=name.removeprefix('detail-')
    source=next((x for x in expected if (BASE/x/rawname).exists()),None)
    assert source,name
    src=BASE/source/rawname; dst=TARGET/name
    a,b=probe(src),probe(dst)
    v=next(x for x in b if x['codec_type']=='video')
    n=expected[source]
    assert (v['codec_name'],v['width'],v['height'],v['avg_frame_rate'],int(v['nb_frames']),float(v['duration']))==('h264',720,1280,'25/1',n,n/25),v
    aa=next((r for r in a if r['codec_type']=='audio'),None)
    bb=next((r for r in b if r['codec_type']=='audio'),None)
    assert bool(aa)==bool(bb)
    same_audio=None
    if aa:
        def aac_data(q):return call('ffmpeg','-nostdin','-v','error','-i',str(q),'-map','0:a:0','-c:a','copy','-f','data','-')
        assert aac_data(src)==aac_data(dst),name
        same_audio=True
    pairs=[]
    if source=='listening': pairs=[(n-1,0)]
    if source=='demos': pairs=[(r['frame']-1,r['frame']) for r in report['cuts']]
    if source=='light-bridges':pairs=[(i,i+1) for i in range(n-1)]
    idx=sorted({x for t in pairs for x in t})
    x,y=frames(src,idx),frames(dst,idx)
    zz=[{'from':i,'to':j,'before':mae(x[i],x[j]),'after':mae(y[i],y[j])} for i,j in pairs]
    if source=='listening':
        assert max(zz[0]['after'])<2.25,(name,zz)
    if source=='demos':
        assert all(m['after'][0]-m['before'][0]<1.0 and m['after'][1]-m['before'][1]<1.5 for m in zz),name
    return name,{'frames':n,'duration_s':n/25,'identical_original_aac_packets':same_audio,'luma_mae_frame_and_face_window':zz,
                 **({'inherited_blink_marks_per_minute':len(legacy['clips'][rawname]['plannedBlinkFrames'])} if source=='listening' else {})}

with ThreadPoolExecutor(4) as pool:
    out=dict(pool.map(one, info.items()))
assert sum(x['frames'] for x in out.values())==18644
assert {x.get('inherited_blink_marks_per_minute') for x in out.values() if 'inherited_blink_marks_per_minute' in x}=={15,18}
(TARGET/'decoded-qa.json').write_text(json.dumps(out,indent=2)+'\n')
print(f"{len(out)} files, {sum(x['frames'] for x in out.values())} frames, decoded boundaries and both original AAC streams verified")
def shot(p):
    raw=call('ffmpeg','-nostdin','-v','error','-ss','1.08','-i',str(p),'-frames:v','1','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-')
    return np.frombuffer(raw,np.uint8).reshape((H,W,3))

scene={}
for id in CENTRES:
    name=f'{id}-listen.mp4'
    scene[id]=(shot(BASE/'listening'/name),shot(TARGET/('detail-'+name)))
sheet(scene,TARGET/'portraits-before-after.webp')
