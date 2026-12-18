"""Source-paired 240-event MFA/MediaPipe and native-resolution tooth metrics."""
import argparse, csv, inspect, json, os, statistics, sys, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
for k in ('work','repo','landmarker','out'): p.add_argument('--'+k,type=Path,required=True)
p.add_argument('--workers',type=int,default=3)
p.add_argument('--quick',action='store_true')
a=p.parse_args()
sys.path[:0]=[str(a.work/'muse-deps'),str(a.work),str(a.repo/'status/review/lipsync-v2')]
from corpus import select,load,sha
from evaluate import init,face,write
from teeth_unsharp import INNER
env=init(a.repo,a.landmarker)
base,hd,score,mp=env; av,np,cv=base.av,base.np,base.cv2
cv.setNumThreads(1)
_common_globals=dict(base.__dict__)
_common_src=inspect.getsource(base.video)
_resize="rgb=f.reformat(width=360,height=640,format='rgb24').to_ndarray()"
assert _common_src.count(_resize)==1
exec(compile(_common_src.replace(_resize,"rgb=np.ascontiguousarray(cv2.resize(f.to_ndarray(format='rgb24'),(360,640),interpolation=cv2.INTER_AREA))"),'<fullRGB shared score>','exec'),_common_globals)
common_video=_common_globals['video']
srcs={'v4':a.repo/'public/neural-packs/v4','muse':a.work/'muse-tight','v3':a.work/'tune-hold/lead-p120'}
mfa=load(a.repo/'status/review/lipsync-audit/phone-times.json')
proof={(q['portraitId'],q['id']):q for q in load(a.repo/'status/review/lipsync-audit/paired-clips.json')}
native=load(a.work/'tune-all-scores.json')
olds={(x['model'],x['portraitId'],x['id']):x for x in native['clips']}
meta=load(a.out/'encoding.json')
labels=list(dict.fromkeys(x['model'] for x in meta))
encode={(x['model'],x['portraitId'],x['file']):x for x in meta}
rows=select(a.repo)
if a.quick: rows=rows[:1]
order=['v4','muse','v3',*labels]
assert len(meta)==len(labels)*len(rows)
local=threading.local()
gx,gy=np.meshgrid(np.linspace(-.48,.48,72),np.linspace(-.29,.43,54))
def native_support(path,speech):
    """Anchor positions and masks only from decoded original for each origin."""
    supports=[]
    with av.open(str(path)) as mux:
        mux.streams.video[0].codec_context.thread_count=2
        for i,v in enumerate(mux.decode(video=0)):
            if not speech[0]<=40*i<=speech[1]:
                supports.append(None)
                continue
            rgb=v.to_ndarray(format='rgb24')
            half=np.ascontiguousarray(cv.resize(rgb,(360,640),interpolation=cv.INTER_AREA))
            d=local.det[0].detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=half))
            if not d.face_landmarks:
                supports.append(None)
                continue
            pts=np.array([(z.x*720,z.y*1280) for z in d.face_landmarks[0]],np.float32)
            x=pts[291]-pts[61]; width=float(np.linalg.norm(x)); x/=max(width,1.)
            y=np.array([-x[1],x[0]],np.float32)
            c=(pts[61]+pts[291])*.5
            gap=float(np.dot(pts[14]-pts[13],y))
            if width<12 or gap<2.4 or gap/width<.036:
                supports.append(None)
                continue
            a1=np.asarray(c[0]+width*(gx*x[0]+gy*y[0]),np.float32)
            a2=np.asarray(c[1]+width*(gx*x[1]+gy*y[1]),np.float32)
            roi=cv.remap(rgb,a1,a2,cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
            gray=cv.cvtColor(roi,cv.COLOR_RGB2GRAY)
            # Map actual inner lips to the stable mouth-aligned sampling grid.
            q=pts[INNER]-c
            xs=(q@x/width+.48)/.96*(gx.shape[1]-1)
            ys=(q@y/width+.29)/.72*(gx.shape[0]-1)
            aperture=np.zeros_like(gray)
            cv.fillPoly(aperture,[np.round(np.stack((xs,ys),axis=1)*16).astype(np.int32)],1,shift=4)
            safe=cv.distanceTransform(aperture,cv.DIST_L2,5)>=.95
            threshold=max(104.,float(np.percentile(gray[safe],55))) if safe.any() else 255.
            use=safe&(gray>=threshold)&(np.ptp(roi,axis=2)<=40)
            if int(use.sum())<8:
                supports.append(None)
                continue
            supports.append((a1,a2,use))
    return supports
def toothstats(path,supports):
    grads=[]; flickers=[]; prev=None; count=0
    with av.open(str(path)) as mux:
        mux.streams.video[0].codec_context.thread_count=2
        for i,v in enumerate(mux.decode(video=0)):
            count+=1
            q=supports[i]
            if q is None:
                prev=None
                continue
            a1,a2,use=q
            rgb=v.to_ndarray(format='rgb24')
            roi=cv.remap(rgb,a1,a2,cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
            gray=cv.cvtColor(roi,cv.COLOR_RGB2GRAY).astype(np.float32)
            g=np.hypot(cv.Sobel(gray,cv.CV_32F,1,0),cv.Sobel(gray,cv.CV_32F,0,1))
            grads.append(float(np.sqrt(np.mean(g[use]**2))))
            high=gray-cv.GaussianBlur(gray,(0,0),.9)
            if prev is not None:
                shared=prev[0]&use
                if int(shared.sum())>=8:
                    flickers.append(float(np.abs(high-prev[1])[shared].mean()))
            prev=(use,high)
    assert count==len(supports)
    return dict(toothEdgeRms=round(statistics.median(grads),4) if grads else None,toothFrames=len(grads),
                toothFlickerP95=round(float(np.percentile(flickers,95)),4) if flickers else None,toothFramePairs=len(flickers))
def job(row):
    person,k,file=row['portraitId'],row['id'],row['file']
    if not hasattr(local,'det'): local.det=face(mp,a.landmarker)
    source=srcs['v4']/person/file
    align=mfa[person+'/'+k]
    now=row['sha256']
    if align['sha256']!=now:
        q=proof[person,k]
        assert q['result']=='replaced' and q['aacExact'] and q['candidateHash']==now and q['baselineHash']==align['sha256']
    _,aa=base.audio(source)
    speech=aa['speechStartMs'],aa['speechEndMs']
    protected=hd.packets(source)
    hashes={m:olds[{'v4':'current','muse':'v2','v3':'lead-p120'}[m],person,k]['artifactSha256'] for m in srcs}
    native_info=olds['current',person,k]
    slot=set(native_info['scoredOrdinals'])
    supports={}
    output=[]
    for label in order:
        mode='native'
        origin=label.split('-')[0]
        if label in srcs:
            f=srcs[label]/person/file
            target=hashes[label]
        else:
            f=a.out/label/person/file
            target=encode[label,person,file]['artifactSha256']
            mode=encode[label,person,file]['mode']
        assert sha(f)==target and hd.packets(f)==protected
        if origin not in supports: supports[origin]=native_support(f,speech)
        if mode=='native':
            # Prior Windows audit already scored these exact hashes/240 frozen slots.
            old=olds[{'v4':'current','muse':'v2','v3':'lead-p120'}[origin],person,k]
            assert set(old['scoredOrdinals'])==slot
            matches=old['matchCount']
        else:
            vv=base.video(f,local.det)
            assert vv['frames']==len(supports[origin]) and vv['videoStartMs']==0 and vv['minFrameRgbMean']>=16 and vv['landmarksFound']>0
            st=score.score_clip({**aa,**vv,'id':k,'voiced':True},align['phones'])
            matches=sum(x['ordinal'] in slot and x['match'] is True for x in st['events'])
        common=None
        if label in ('v4-lo','v4-hi','v3-lo','v4-post-lo','v4-post-hi','v3-post-lo'):
            rgb_v=common_video(f,local.det)
            assert rgb_v['frames']==len(supports[origin]) and rgb_v['landmarksFound']>0
            st=score.score_clip({**aa,**rgb_v,'id':k,'voiced':True},align['phones'])
            common=sum(x['ordinal'] in slot and x['match'] is True for x in st['events'])
        tm=toothstats(f,supports[origin])
        output.append(dict(model=label,portraitId=person,id=k,file=file,mode=mode,matchCount=matches,denominator=len(slot),
                           artifactSha256=target,commonRgbMatch=common,**tm))
    print('SCORE',person,k,[(x['model'],x['matchCount'],x['toothFrames']) for x in output],flush=True)
    return output
with ThreadPoolExecutor(max_workers=a.workers) as pool:
    result=[x for q in pool.map(job,rows) for x in q]
summary={}
for label in order:
    q=[x for x in result if x['model']==label]
    assert len(q)==len(rows)
    def med(k):
        vals=[x[k] for x in q if x[k] is not None]
        return round(statistics.median(vals),4) if vals else None
    rates=[encode[label,x['portraitId'],x['file']]['videoBps'] for x in q if (label,x['portraitId'],x['file']) in encode]
    summary[label]=dict(evaluated=len(q),matched=sum(x['matchCount'] for x in q),events=sum(x['denominator'] for x in q),
                        commonRgbMatched=sum(x['commonRgbMatch'] for x in q) if all(x['commonRgbMatch'] is not None for x in q) else None,
                        toothEdgeRms=med('toothEdgeRms'),toothFrames=sum(x['toothFrames'] for x in q),
                        toothFlickerP95=med('toothFlickerP95'),toothFramePairs=sum(x['toothFramePairs'] for x in q),
                        videoBps=round(statistics.median(x for x in rates if x)) if any(rates) else None)
if not a.quick:
    assert all(v['events']==240 and v['evaluated']==20 for v in summary.values())
write(a.out/'scores.json',{'summary':summary,'clips':result})
with (a.out/'scores.csv').open('w',encoding='utf-8',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(result[0])); w.writeheader(); w.writerows(result)
print(json.dumps(summary,ensure_ascii=True),flush=True)
