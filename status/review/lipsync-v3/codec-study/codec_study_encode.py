"""CPU-only isolated H.264 and post-decode ablation; no changes to input folders."""
import argparse, concurrent.futures, hashlib, inspect, json, os, sys, threading
from collections import deque
from fractions import Fraction
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
for k in ('work','repo','landmarker','out'): p.add_argument('--'+k,type=Path,required=True)
p.add_argument('--workers',type=int,default=2)
p.add_argument('--quick',action='store_true',help='First 4 rows in isolated smoke output')
a=p.parse_args()
sys.path[:0]=[str(a.work/'muse-deps'),str(a.work),str(a.repo/'status/review/lipsync-v2')]
from teeth_unsharp import detail
from corpus import select,load,sha
from evaluate import init,face,write
env=init(a.repo,a.landmarker)
base,hd,_,mp=env; av,np,cv=base.av,base.np,base.cv2
cv.setNumThreads(1)
srcs={'v4':a.repo/'public/neural-packs/v4','muse':a.work/'muse-tight','v3':a.work/'tune-hold/lead-p120'}
frozen=load(a.work/'tune-all-scores.json')
proof={(q['model'],q['portraitId'],q['file']):q['artifactSha256'] for q in frozen['clips'] if not q.get('error')}
rows=select(a.repo)
if a.quick: rows=rows[:1]
out=a.out
local=threading.local()
def make_encode(high):
    ns=dict(hd.__dict__)
    ns['codec_options']=lambda _:('libx264',dict(preset='ultrafast',profile='baseline',level='3.1',
                            threads='2',crf='14' if high else '18'))
    source=inspect.getsource(hd.encode)
    if high:
        src='target,maxrate,buf = 650_000,810_000,360_000'
        assert source.count(src)==1
        source=source.replace(src,'target,maxrate,buf = 2_500_000,3_000_000,1_400_000')
    exec(compile(source,'<codec-study>','exec'),ns)
    return ns['encode']
lo,hi=make_encode(False),make_encode(True)
def frame_sequence(src, sharpen, hashes=None):
    if sharpen and not hasattr(local,'det'):
        local.det,_=face(mp,a.landmarker)
    with av.open(str(src)) as f:
        v=f.streams.video[0]; v.codec_context.thread_count=2
        if (v.codec_context.width,v.codec_context.height,v.average_rate)!=(720,1280,25): raise ValueError(f'Bad source video: {src}')
        for i,fr in enumerate(f.decode(video=0)):
            if Fraction(fr.pts)*fr.time_base!=Fraction(i,25): raise ValueError(f'Bad PTS: {src}')
            original=np.ascontiguousarray(fr.to_ndarray(format='rgb24'))
            if sharpen:
                half=cv.resize(original,(360,640),interpolation=cv.INTER_AREA)
                d=local.det.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(half)))
                if d.face_landmarks:
                    coords=np.array([(z.x*720,z.y*1280) for z in d.face_landmarks[0]],np.float32)
                    original,_=detail(original,coords,env,.85)
            if hashes is not None: hashes.append(hashlib.sha256(original).hexdigest())
            yield original
def rgb_lossless(dest,src,frames):
    # This file serializes *post*-delivery-decoder RGB only; decoded hashes below
    # prove no additional video loss and exact synchronized AAC.
    tmp=dest.with_suffix('.tmp')
    audio,extra=hd.packets(src)
    q=deque(audio)
    def feed(t):
        while q and (t is None or q[0][2]*q[0][4]<=t):
            raw,pts,dts,duration,tb=q.popleft()
            k=av.Packet(raw); k.pts,k.dts,k.duration,k.time_base,k.stream=pts,dts,duration,tb,astream
            mux.mux(k)
    with av.open(str(src)) as old, av.open(str(tmp),'w',format='mp4',options={'movflags':'+empty_moov+default_base_moof+frag_keyframe','frag_duration':'1000000'}) as mux:
        v=mux.add_stream('libx264rgb',rate=25,options={'qp':'0','preset':'ultrafast','threads':'2'})
        vc=v.codec_context; vc.width,vc.height,vc.pix_fmt=720,1280,'rgb24'
        vc.gop_size,vc.max_b_frames=25,0
        astream=mux.add_stream_from_template(old.streams.audio[0])
        for i,pixels in enumerate(frames):
            f=av.VideoFrame.from_ndarray(pixels,format='rgb24'); f.pts,f.time_base=i,Fraction(1,25)
            mux.mux(v.encode(f)); feed(Fraction(i,25))
        mux.mux(v.encode(None)); feed(None)
    if hd.packets(tmp)!=(audio,extra): raise ValueError('Lossless post-decode AAC proof failed')
    size,digest=hd.ascertain_format(tmp)
    tmp.replace(dest)
    return size,digest
def video_bitrate(path):
    with av.open(str(path)) as mux:
        v=mux.streams.video[0]
        if v.duration is None or not v.time_base: return None
        sec=float(v.duration*v.time_base)
        return round(sum(p.size for p in mux.demux(v) if p.dts is not None)*8/sec) if sec>0 else None
def job(row):
    person,file,key=row['portraitId'],row['file'],row['id']
    sources={m:d/person/file for m,d in srcs.items()}
    protected=hd.packets(sources['v4'])
    for m in srcs:
        atom=proof[({'v4':'current','muse':'v2','v3':'lead-p120'}[m],person,file)]
        if sha(sources[m])!=atom or hd.packets(sources[m])!=protected:
            raise ValueError(f'{m}/{person}/{file}: native source digest/AAC mismatch')
    recipes=[(m+'-lo',m,'lo',False) for m in srcs]+[(m+'-sharp-lo',m,'lo',True) for m in srcs]
    recipes += [('v4-hi','v4','hi',False),('v4-sharp-hi','v4','hi',True),
                ('v4-post-lo','v4-lo','post',True),('v4-post-hi','v4-hi','post',True),
                ('v3-post-lo','v3-lo','post',True)]
    result=[]
    for label,source,mode,apply in recipes:
        old=sources[source]
        d=out/label/person/file
        d.parent.mkdir(parents=True,exist_ok=True)
        if mode=='post':
            hashes=[]
            size,digest=rgb_lossless(d,old,frame_sequence(old,apply,hashes))
            actual=[hashlib.sha256(x).hexdigest() for x in frame_sequence(d,False)]
            if actual!=hashes: raise ValueError(f'{d}: postdecode RGB wasn\'t lossless')
        else:
            encoder=lo if mode=='lo' else hi
            size,digest=encoder(d,old,None,frame_sequence(old,apply),True,'nvenc-tight')
        if hd.packets(d)!=protected: raise ValueError(f'{d}: AAC verification failed')
        sources[label]=d
        result.append(dict(model=label,portraitId=person,id=key,file=file,parent=source,mode=mode,
                           inputSha256=sha(old),artifactSha256=digest,bytes=size,exactAAC=True,
                           videoBps=video_bitrate(d),decodedRgbLossless=(mode=='post')))
    print('ENCODE',person,key,len(result),flush=True)
    return result
with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as pool:
    results=[x for q in pool.map(job,rows) for x in q]
write(out/'encoding.json',results)
