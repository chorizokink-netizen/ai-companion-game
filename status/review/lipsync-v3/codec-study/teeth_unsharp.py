"""CPU-only conservative tooth-detail probe on a frozen 20-utterance corpus.

Use the checkout's pinned lipsync-v2 evaluator and the same face_landmarker.task.
For exact V3, point --input at tune-hold/lead-p120 with both portrait folders.
Never writes into an input/production pack. No model beyond the existing landmarker.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
import json
from pathlib import Path
import statistics
import sys
import threading
import time

INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
CHOSEN = [61, 291, 13, 14, *INNER]

def ramp(np, x, lo, hi):
    u = np.clip((x-lo)/(hi-lo), 0, 1)
    return u*u*(3-2*u)

def detail(rgb, pts, env, amount):
    base, _, _, _ = env
    np, cv = base.np, base.cv2
    if len(pts) <= max(CHOSEN) or not np.isfinite(pts[CHOSEN]).all():
        return rgb, None
    h, w = rgb.shape[:2]
    width = float(np.linalg.norm(pts[291]-pts[61]))
    inner_width = float(np.linalg.norm(pts[308]-pts[78]))
    gap = float(np.linalg.norm(pts[13]-pts[14]))
    if inner_width < 12 or gap < 2.4 or gap/width < .036:
        return rgb, None
    poly = pts[INNER]
    if np.any(poly.min(axis=0) < 3) or np.any(poly.max(axis=0)>[w-4, h-4]):
        return rgb, None
    lo = np.floor(poly.min(0)).astype(int)-4
    hi = np.ceil(poly.max(0)).astype(int)+5
    x0,y0 = lo; x1,y1=hi
    region = rgb[y0:y1,x0:x1,:]
    if region.shape[0]<8 or region.shape[1]<11:
        return rgb, None
    aperture = np.zeros(region.shape[:2], np.uint8)
    cv.fillPoly(aperture, [np.round((poly-lo)*16).astype(np.int32)], 1, shift=4)
    if int(aperture.sum())<18:
        return rgb, None
    dist = cv.distanceTransform(aperture,cv.DIST_L2,5)
    y = cv.cvtColor(region, cv.COLOR_RGB2GRAY).astype(np.float32)
    chroma = np.ptp(region.astype(np.float32),axis=2)
    soft_open = ramp(np,gap,2.4,6.0)
    # Whiteness gates are only for routing existing detail, never a color change.
    mask = ramp(np,y,101.0,162.0) * (1-ramp(np,chroma,18.0,44.0))
    mask *= ramp(np,dist,.65,2.25)*soft_open
    mask = cv.GaussianBlur(mask,(0,0),.55)*aperture
    use=(mask>.10)
    if int(use.sum())<8:
        return rgb, None
    hp=y-cv.GaussianBlur(y,(0,0),1.0)
    d=np.rint(np.clip(amount*hp,-9.0,9.0)*mask).astype(np.int16)
    if not d.any():
        return rgb, None
    assert not d[aperture==0].any()
    # Restrict to a common change across R/G/B to avoid shifting chroma by clipping.
    src=region.astype(np.int16)
    d=np.minimum(np.maximum(d,-np.min(src,axis=2)),255-np.max(src,axis=2))
    dest=rgb.copy()
    dest[y0:y1,x0:x1,:]=(src+d[:,:,None]).astype(np.uint8)
    assert np.abs(d).max()<=9 and not d[aperture==0].any()
    def edge(z):
        g=np.hypot(cv.Sobel(z,cv.CV_32F,1,0),cv.Sobel(z,cv.CV_32F,0,1))
        return float(np.sqrt(np.mean(g[use]**2)))
    return dest,(int(np.count_nonzero(d)),edge(y),edge(y+d.astype(np.float32)),int(np.abs(d).max()))

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("repo","input","out","landmarker"): p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--source-label",required=True)
    p.add_argument("--workers",type=int,default=3)
    p.add_argument("--amount",type=float,default=.85)
    a=p.parse_args()
    if not (0<=a.amount<=1.2 and 0<a.workers<=6):
        raise SystemExit("Unsafe probe tuning")
    if a.input.resolve()==a.out.resolve() or a.out.resolve().is_relative_to(a.input.resolve()):
        raise SystemExit("Use a separate output directory")
    evdir=a.repo/"status/review/lipsync-v2"
    sys.path.insert(0,str(evdir))
    from corpus import select,sha
    from evaluate import init,face,write
    env=init(a.repo,a.landmarker)
    base,hd,_,mp=env
    av,cv,np=base.av,base.cv2,base.np
    cv.setNumThreads(1)
    hd.codec_options=lambda _: ("libx264",{"preset":"ultrafast","profile":"baseline","level":"3.1","crf":"18","threads":"2"})
    local=threading.local()
    qa=[]
    def task(row):
        person,file=row["portraitId"],row["file"]
        src=a.input/person/file
        canon=a.repo/"public/neural-packs/v4"/person/file
        packets=hd.packets(canon)
        if packets!=hd.packets(src): raise ValueError(f"{person}/{file}: AAC differs from frozen source")
        if not hasattr(local,"tracker"):
            local.tracker,_=face(mp,a.landmarker)
        out=a.out/person/file
        out.parent.mkdir(parents=True,exist_ok=True)
        started=time.monotonic()
        fs=[]
        def produce():
            with av.open(str(src)) as f:
                stream=f.streams.video[0]
                if (stream.codec_context.width,stream.codec_context.height,stream.average_rate)!=(720,1280,25):
                    raise ValueError(f"{src}: expected an original full-frame 720x1280 clip, not an A/B reel")
                stream.codec_context.thread_count=2
                n=0
                picks=[]
                for i,fr in enumerate(f.decode(video=0)):
                    if Fraction(fr.pts)*fr.time_base!=Fraction(i,25): raise ValueError(f"{src}: noncanonical frame PTS")
                    original=fr.to_ndarray(format="rgb24")
                    half=cv.resize(original,(360,640),interpolation=cv.INTER_AREA)
                    det=local.tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=half))
                    output=original
                    if a.amount and det.face_landmarks:
                        coords=np.array([(z.x*720,z.y*1280) for z in det.face_landmarks[0]],np.float32)
                        output,res=detail(original,coords,env,a.amount)
                        if res:
                            fs.append((i,*res))
                            cx,cy=np.mean(coords[[61,291]],axis=0).astype(int)
                            if 42<=cx<678 and 27<=cy<1253:
                                crops=[cv.resize(im[cy-27:cy+27,cx-42:cx+42],(168,108),interpolation=cv.INTER_CUBIC) for im in (original,output)]
                                picks.append((i,crops))
                    n+=1
                    yield output
                qa.append((person,row["id"],n,picks))
        size,dig=hd.encode(out,src,None,produce(),True,"nvenc-tight")
        assert hd.packets(out)==packets
        stats={"portraitId":person,"id":row["id"],"inputSHA":sha(src),"outputSHA":dig,
               "changedFrames":len(fs),"changedPixels":sum(f[1] for f in fs),"maxDelta":max((f[4] for f in fs),default=0),
               "nativeEdgeBefore":statistics.median(f[2] for f in fs) if fs else None,
               "nativeEdgeAfter":statistics.median(f[3] for f in fs) if fs else None,
               "encodeBytes":size,"elapsedSeconds":round(time.monotonic()-started,3)}
        print(json.dumps(stats),flush=True)
        return stats
    rows=select(a.repo)
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        results=list(pool.map(task,rows))
    qa.sort()
    canvas=np.full((60+len(qa)*143,1360,3),22,np.uint8)
    def title(msg,x,y,s=.55): cv.putText(canvas,msg,(x,y),cv.FONT_HERSHEY_SIMPLEX,s,(235,235,235),1,cv.LINE_AA)
    title(f"{a.source_label}: CPU tooth-only detail | BEFORE / AFTER | pre-encode at identical timestamps",12,29,.65)
    for k,(person,utterance,n,picks) in enumerate(qa):
        y=60+k*143
        title(f"{person} / {utterance} | {len(picks)}/{n} eligible frames",9,y+13,.46)
        if not picks:
            title("No confident enamel; unchanged",10,y+65)
        for column,ind in enumerate(np.linspace(0,max(len(picks)-1,0),min(4,len(picks)),dtype=int)):
            i,imgs=picks[ind]
            x=column*340
            title(f"{i*40} ms  BEFORE",x+5,y+29,.42)
            title("AFTER",x+173,y+29,.42)
            canvas[y+31:y+139,x+2:x+170]=imgs[0]
            canvas[y+31:y+139,x+171:x+339]=imgs[1]
    cv.imwrite(str(a.out/"mouth-detail.png"),cv.cvtColor(canvas,cv.COLOR_RGB2BGR))
    write(a.out/"tooth-metrics.json",{"source":a.source_label,"amount":a.amount,"clips":results})
if __name__=="__main__": main()
