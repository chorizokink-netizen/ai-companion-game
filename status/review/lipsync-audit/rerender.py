"""Re-render failed HD clips with bounded mouth-only motion, keeping the exact AAC."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import math
import sys
import threading
from score import score_clip, read

def geom_jobs(scored,n,first_ms,strength):
    jobs={}
    guarded=set()
    for e in scored["events"]:
        if e["match"] is True:
            guarded.add(round((e["bestVideoMs"]-first_ms)/40))
    for e in scored["events"]:
        if e["match"] is not False:
            continue
        i=round((e["centerVideoMs"]-first_ms)/40)
        # Re-render at the timed phoneme, not in an adjacent word's silence.
        for frame,gain in ((i,1.),(i-1,.46),(i+1,.46)):
            if not 0<frame<n-1 or frame in guarded:
                continue
            v=jobs.get(frame)
            if v is None or v[1]<gain*strength:
                jobs[frame]=(e["letter"],gain*strength)
    return jobs

def make_renderer(repo,landmark):
    sys.path.insert(0,str(repo/"status/review/neural-voice"))
    sys.path.insert(0,str(repo/"tools"))
    import audit_neural_voice as base
    import render_neural_pack_hd as hd
    import mediapipe as mp
    base.cv2.setNumThreads(1)
    if base.sha(landmark)!=base.LANDMARK_HASH:
        raise ValueError("Unexpected landmark weights")
    local=threading.local()
    def tracker():
        if not hasattr(local,"pair"):
            opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(landmark)),
                running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,min_face_detection_confidence=.55,
                min_face_presence_confidence=.55)
            local.pair=(mp.tasks.vision.FaceLandmarker.create_from_options(opts),mp)
        return local.pair
    return base,hd,tracker

def reshape(rgb,job,pair,np,cv2):
    let,gain=job
    half=cv2.resize(rgb,(360,640),interpolation=cv2.INTER_AREA)
    mark,mp=pair
    result=mark.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(half)))
    if len(result.face_landmarks)!=1:
        return rgb,0.
    h,w=rgb.shape[:2]
    pts=result.face_landmarks[0]
    def pt(i): return np.array([pts[i].x*w,pts[i].y*h],np.float32)
    left,right,lip1,lip2,up,down=[pt(i) for i in (61,291,13,14,0,17)]
    axis=right-left
    width=float(np.linalg.norm(axis))
    if not 30<=width<=170:
        return rgb,0.
    axis/=width
    normal=np.array([-axis[1],axis[0]],np.float32)
    cx,cy=((lip1+lip2)*.5)
    gap=abs(float(np.dot(lip2-lip1,normal)))
    outer=abs(float(np.dot(down-up,normal)))
    rx,ry=width*.69,max(15.,min(width*.40,outer*.92))
    if cx-rx<1 or cx+rx>=w-1 or cy-ry<1 or cy+ry>=h-1:
        return rgb,0.
    a,b,c,d=int(cx-rx),int(cy-ry),math.ceil(cx+rx),math.ceil(cy+ry)
    xx,yy=np.meshgrid(np.arange(a,c,dtype=np.float32),np.arange(b,d,dtype=np.float32))
    x=(xx-cx)*axis[0]+(yy-cy)*axis[1]
    y=(xx-cx)*normal[0]+(yy-cy)*normal[1]
    weight=np.clip(1.-(x/rx)**2-(y/ry)**2,0.,1.)**2
    if let in "мпб":
        along=0.
        across=min(width*.115,max(0.,gap-width*.035)*.72)*gain
    elif let in "оу":
        along=width*(.100 if let=="у" else .082)*gain
        across=-min(.050*width,max(0.,.128*width-gap)*.64)*gain
    else:
        along=0.
        across=-min(.111*width,max(0.,.276*width-gap)*.59)*gain
    ax=along*np.tanh(x/max(2.,width*.15))*weight
    ay=across*np.tanh(y/max(2.,width*.09))*weight
    dx=ax*axis[0]+ay*normal[0]
    dy=ax*axis[1]+ay*normal[1]
    scaled=max(float(np.hypot(dx,dy).max()),0.)
    if scaled<.20:
        return rgb,0.
    patch=cv2.remap(rgb[b:d,a:c],xx+dx-a,yy+dy-b,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    rgb[b:d,a:c]=patch
    return rgb,scaled/width

def eligible(baseline,after):
    if after["eligible"]!=baseline["eligible"] or after["ratio"] is None or after["ratio"]<.80:
        return False
    a={e["ordinal"]:e["match"] for e in after["events"]}
    # Never sacrifice previously verified cues just to increase a percentage.
    return after["matches"]>baseline["matches"] and all(a.get(e["ordinal"]) is True for e in baseline["events"] if e["match"] is True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("repo","raw","baseline","landmarker","out"):
        p.add_argument("--"+key,type=Path,required=True)
    p.add_argument("--mfa",type=Path)
    p.add_argument("--workers",type=int,default=3)
    p.add_argument("--limit",type=int)
    p.add_argument("--strength",type=float,default=1.)
    a=p.parse_args()
    if not .4<=a.strength<=1.:
        p.error("strength is outside the tested displacement range")
    a.out.mkdir(parents=True,exist_ok=True)
    audit=read(a.baseline)
    geometry=read(a.raw)
    lookup={(r["portraitId"],r["id"]):r for r in geometry["clips"]}
    mfa=read(a.mfa) if a.mfa else {}
    base,hd,tracker=make_renderer(a.repo,a.landmarker)
    chosen=[q for q in audit["clips"] if q["status"]=="retry"]
    chosen=chosen[:a.limit] if a.limit is not None else chosen

    def retry(q):
        ident,clip=q["portraitId"],q["id"]
        key=f"{ident}/{clip}"
        r=lookup[ident,clip]
        aligned=mfa.get(key)
        if aligned is not None and aligned["sha256"]!=r["sha256"]:
            raise ValueError(f"{key}: invalid audio/timing provenance")
        aligned=aligned["phones"] if aligned else None
        src=a.repo/"public/neural-packs/v4"/ident/r["file"]
        out=a.out/ident/r["file"]
        out.parent.mkdir(parents=True,exist_ok=True)
        proof={"key":key,"baselineSha256":r["sha256"],"beforeMatches":q["matches"],
               "scored":q["eligible"],"beforeRatio":q["ratio"],"selector":q["alignment"]}
        if base.sha(src)!=r["sha256"] or r["audioStartMs"]!=0 or r["videoStartMs"]!=0:
            raise ValueError(f"{key}: stale or shifted source")
        jobs=geom_jobs(q,r["frames"],r["videoStartMs"],a.strength)
        peaks=[]
        def frames():
            with base.av.open(str(src)) as f:
                for i,fr in enumerate(f.decode(video=0)):
                    rgb=fr.to_ndarray(format="rgb24")
                    if i in jobs:
                        rgb,delta=reshape(rgb,jobs[i],tracker(),base.np,base.cv2)
                        peaks.append(delta)
                    yield rgb
        try:
            size,sha=hd.encode(out,src,None,frames(),True,"nvenc-tight")
            vv=base.video(out,tracker())
            ref={**r,**vv}
            after=score_clip(ref,aligned)
            independent0=score_clip(r) if aligned is not None else None
            independent1=score_clip(ref) if aligned is not None else None
            paired_ok=independent0 is None or (independent1["eligible"]==independent0["eligible"] and
                independent1["matches"]>=independent0["matches"]-max(0,math.floor(independent0["eligible"]*.05)))
            if vv["frames"]!=r["frames"] or vv["videoEndMs"]!=r["videoEndMs"] or vv["minFrameRgbMean"]<16:
                raise ValueError("frames/end/visible pixel guard failed")
            proof.update(candidateSha256=sha,bytes=size,afterMatches=after["matches"],afterRatio=after["ratio"],
                         afterScored=after["eligible"],aacExact=True,pairedControlOK=paired_ok,warpedFrames=sum(d>0 for d in peaks),
                         maxDeltaMouthWidths=round(max(peaks,default=0.),5),
                         passThreshold=after["status"]=="pass",promotable=eligible(q,after) and paired_ok,
                         validation=after)
        except Exception as exc:
            proof.update(error=str(exc),promotable=False)
        out.with_suffix(".json").write_text(json.dumps(proof,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        return proof

    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        out=[]
        for q in pool.map(retry,chosen):
            out.append(q)
            if len(out)%5==0 or len(out)==len(chosen):
                print(f"{len(out)}/{len(chosen)} repaired; {sum(x['promotable'] for x in out)} promotable",flush=True)
    (a.out/"candidates.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":
    main()
