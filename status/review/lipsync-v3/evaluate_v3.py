"""Score paired candidates on the prior MFA / MediaPipe metric and image proxies."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
from collections import defaultdict
import json
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
import statistics
import sys
import threading
from corpus import select,load,sha

def write(path,o):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes((json.dumps(o,ensure_ascii=False,indent=2)+"\n").encode())

def init(repo,landmark):
    sys.path[:0]=[str(repo/"status/review/lipsync-audit"),str(repo/"status/review/neural-voice"),str(repo/"tools")]
    import audit_neural_voice as base
    import render_neural_pack_hd as hd
    import score
    import mediapipe as mp
    if base.sha(landmark)!=base.LANDMARK_HASH:
        raise ValueError("Landmarker model hash mismatch")
    base.cv2.setNumThreads(1)
    return base,hd,score,mp

def face(mp,landmark):
    return mp.tasks.vision.FaceLandmarker.create_from_options(mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(landmark)),num_faces=1,min_face_detection_confidence=.45,
        running_mode=mp.tasks.vision.RunningMode.IMAGE)),mp

def quality_coords(src,env,tracker):
    base,_,_,mp=env
    av,cv2,np=base.av,base.cv2,base.np
    arr=[]
    with av.open(str(src)) as f:
        for v in f.decode(video=0):
            rgb=v.reformat(width=360,height=640,format="rgb24").to_ndarray()
            det=tracker[0].detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(rgb)))
            if not det.face_landmarks:
                arr.append(None)
                continue
            pts=np.array([(p.x*720,p.y*1280) for p in det.face_landmarks[0]],np.float32)
            x=pts[291]-pts[61]
            d=float(np.linalg.norm(x)); x/=max(d,1.)
            y=np.array([-x[1],x[0]],np.float32)
            c=(pts[61]+pts[291])*0.5
            v=pts[152]
            # Alignment from stable eyes and nose: track head motion, not the changing mouth edge.
            axis=pts[263]-pts[33]; eyes=float(np.linalg.norm(axis)); axis/=max(eyes,1.)
            vertical=np.array([-axis[1],axis[0]],np.float32)
            nose=pts[4]
            arr.append((nose,axis,vertical,eyes))
    return arr

def visuals(path,coords,speech,env):
    base,_,_,_=env
    np,cv2,av=base.np,base.cv2,base.av
    sharp=[]; tooth=[]; jitter=[]; last_h=None
    gx,gy=np.meshgrid(np.linspace(-.75,.75,112),np.linspace(.08,.94,68))
    skin=((np.abs(gx)>.40)&(gy>.17)&(gy<.77))
    lip=(np.abs(gx)<.44)&(gy>.24)&(gy<.80)
    inner=(np.abs(gx)<.31)&(gy>.29)&(gy<.70)
    with av.open(str(path)) as mux:
        for i,v in enumerate(mux.decode(video=0)):
            if i>=len(coords):
                raise ValueError("Quality video is longer than source")
            c=coords[i]
            if c is None:
                last_h=None
                continue
            nose,x,y,eye=c
            a=np.asarray(nose[0]+eye*(gx*x[0]+gy*y[0]),np.float32)
            b=np.asarray(nose[1]+eye*(gx*x[1]+gy*y[1]),np.float32)
            rgb=v.to_ndarray(format="rgb24")
            roi=cv2.remap(rgb,a,b,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
            gray=cv2.cvtColor(roi,cv2.COLOR_RGB2GRAY).astype(np.float32)
            hp=gray-cv2.GaussianBlur(gray,(0,0),1.0)
            if speech[0]<=40*i<=speech[1]:
                grad=np.hypot(cv2.Sobel(gray,cv2.CV_32F,1,0),cv2.Sobel(gray,cv2.CV_32F,0,1))
                sharp.append(float(np.sqrt(np.mean(grad[lip]**2))))
                # Candidate enamel: bright, low-chroma inner-mouth pixels;
                # intentionally not a true tooth mask or proof of visibility.
                r=roi.astype(np.float32)
                enamel=inner&(np.ptp(r,axis=2)<25)&(gray>=120)
                if enamel.sum()>=12:
                    tooth.append(float(np.sqrt(np.mean(grad[enamel]**2))))
                if last_h is not None:
                    jitter.append(float(np.mean(np.abs(hp[skin]-last_h[skin]))))
                last_h=hp
            else:
                last_h=None
    return {"mouthEdgeRms":round(statistics.median(sharp),4) if sharp else None,
            "brightLowChromaEdgeRms":round(statistics.median(tooth),4) if tooth else None,
            "brightLowChromaFrames":len(tooth),
            "skinTemporalHpP95":round(float(np.percentile(jitter,95)),4) if jitter else None}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("repo","landmarker","out"):
        p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--candidate",action="append",default=[],help="Label=folder; exact current audio is required")
    p.add_argument("--workers",type=int,default=3)
    p.add_argument("--all",action="store_true")
    p.add_argument('--split',choices=['cal','hold'])
    a=p.parse_args()
    base,hd,score,mp=env=init(a.repo,a.landmarker)
    report=a.repo/"status/review/lipsync-audit"
    mfa=load(report/"phone-times.json")
    proofs={(q["portraitId"],q["id"]):q for q in load(report/"paired-clips.json")}
    srcfolder=a.repo/"public/neural-packs/v4"
    candidates=[("current",srcfolder)]+[(s.split("=",1)[0],Path(s.split("=",1)[1])) for s in a.candidate]
    clips=select(a.repo,a.all)
    def is_cal(e):
        k=e["id"]
        return k in ("intro-day","sorry") or k.endswith(("general-01","goodbye-01","sadness-01"))
    if a.split:
        clips=[e for e in clips if is_cal(e)==(a.split=="cal")]
    local=threading.local()
    def task(e):
        person,k,f=e["portraitId"],e["id"],e["file"]
        if not hasattr(local,"tracker"):
            local.tracker=face(mp,a.landmarker)
        source=srcfolder/person/f
        alignment=mfa[person+"/"+k]
        current=e["sha256"]
        if alignment["sha256"]!=current:
            q=proofs[(person,k)]
            if not (q["result"]=="replaced" and q["aacExact"] is True and q["baselineHash"]==alignment["sha256"] and q["candidateHash"]==current):
                raise ValueError(f"{person}/{k}: stale MFA alignment and no exact-AAC proof")
        xa,aa=base.audio(source)
        frames=quality_coords(source,env,local.tracker)
        protected=hd.packets(source)
        checked=[]
        for label,root in candidates:
            out=root/person/f
            result={"model":label,"portraitId":person,"id":k,"file":f,"baselineSHA":current,"targetEvents":None}
            try:
                if not out.exists():
                    raise ValueError("Candidate not generated")
                if label!="current" and hd.packets(out)!=protected:
                    raise ValueError("AAC packets or timing changed; no paired evaluation")
                vv=base.video(out,local.tracker)
                if vv["frames"]!=len(frames) or vv["videoStartMs"]!=0 or vv["minFrameRgbMean"]<16:
                    raise ValueError("Frame count, initial presentation time or black frame guard failed")
                row={**aa,**vv,"id":k,"voiced":True}
                st=score.score_clip(row,alignment["phones"])
                obs=visuals(out,frames,(aa["speechStartMs"],aa["speechEndMs"]),env)
                slot=checked[0].get("scoredOrdinals",[]) if checked else [d["ordinal"] for d in st["events"] if d["match"] is not None]
                fixed=sum(v["ordinal"] in slot and v["match"] is True for v in st["events"])
                groups={}
                for v in st["events"]:
                    if v["ordinal"] in slot:
                        d=groups.setdefault(v["letter"],{"match":0,"n":0})
                        d["n"]+=1
                        d["match"]+=v["match"] is True
                result.update(matchCount=fixed, denominator=len(slot), targetEvents=st["targetCount"], perPhone=groups,
                              scoredOrdinals=slot, scoredCandidateEvents=st["eligible"], artifactSha256=sha(out),
                              **obs)
            except Exception as ex:
                result["error"]=str(ex)
            checked.append(result)
        return checked
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        out=[]
        for result in pool.map(task,clips):
            out.extend(result)
            print("audit",result[0]["portraitId"],result[0]["id"],[(r["model"],r.get("matchCount"),r.get("error")) for r in result],flush=True)
    by={}
    for label,root in candidates:
        rows=[r for r in out if r["model"]==label and not r.get("error")]
        def med(k):
            v=[q[k] for q in rows if q[k] is not None]
            return round(statistics.median(v),4) if v else None
        matched=sum(v["matchCount"] for v in rows); n=sum(v["denominator"] for v in rows)
        by_phone={}
        by_portrait={}
        for row in rows:
            d=by_portrait.setdefault(row["portraitId"],{"match":0,"n":0})
            d["match"]+=row["matchCount"]
            d["n"]+=row["denominator"]
            for phone,value in row["perPhone"].items():
                a0=by_phone.setdefault(phone,{"match":0,"n":0})
                a0["match"]+=value["match"]
                a0["n"]+=value["n"]
        by[label]={"evaluated":len(rows),"expected":len(clips),"matches":matched,"events":n,"byPhone":by_phone,"byPortrait":by_portrait,
                   "matchRate":matched/n if n else None,"mouthEdgeRms":med("mouthEdgeRms"),
                   "brightLowChromaEdgeRms":med("brightLowChromaEdgeRms"),
                   "skinTemporalHpP95":med("skinTemporalHpP95")}
    write(a.out,{"summary":by,"clips":out})
    with a.out.with_suffix(".csv").open("w",encoding="utf-8",newline="") as f:
        cols=["model","portraitId","id","file","matchCount","denominator","targetEvents","scoredCandidateEvents",
              "mouthEdgeRms","brightLowChromaEdgeRms","skinTemporalHpP95","error"]
        w=csv.DictWriter(f,fieldnames=cols,extrasaction="ignore");w.writeheader()
        w.writerows(out)
    print(json.dumps(by,ensure_ascii=False),flush=True)

if __name__=="__main__":
    main()
