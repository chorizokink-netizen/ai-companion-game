#!/usr/bin/env python3
"""Regenerate voiced Ukrainian v3 fragments and keep existing v2 states exact.

Uses measured Piper decoder-duration spans, a conservative motion correction
and the existing licensed v2 HD renderer. Output contains no neural weights.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import hashlib
import json
import math
import shutil
import sys
import time
import os

import av
import cv2
import mediapipe as mp
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0,str(HERE))
sys.path.insert(0,str(ROOT/"server/neural-stream"))
from neural_pack_voice_v3 import AlignedPiper, PROFILES, RATE
from render_neural_pack import encode as sd_encode, audit_clip as sd_audit, PHRASES
from render_neural_pack_hd import render_clip, roi_from_reference, Upscaler
from ampixa_adapter import Adapter

FPS, STEP=25, RATE//25
IDS=[f"{actor}-{i}" for i in range(1,4) for actor in ("mira","marko")]
FACE_SHA="64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
PHRASE_EMOTION={e[0]:e[3] for e in PHRASES}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(data):
    return (json.dumps(data,ensure_ascii=False,indent=2)+"\n").encode()


def write_json(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    t=path.with_suffix(".tmp")
    t.write_bytes(json_bytes(data))
    t.replace(path)


def mouth_jobs(events,pcm):
    """Eligible video ticks from actual VITS conditioning intervals.

    For stops only the lowest-energy covered tick is a closure candidate, not
    the later release burst. Ignore sub-resolution windows, don't shift AV.
    """
    jobs, counts={}, {}
    for e in events:
        start,end=e["startSample48k"],e["endSample48k"]
        if not (0 <= start < end <= len(pcm)):
            raise ValueError("invalid aligned sample interval")
        windows=[]
        for j in range(start//STEP, min(len(pcm)//STEP,(end+STEP-1)//STEP)):
            a=max(start,j*STEP); b=min(end,(j+1)*STEP)
            length=b-a
            if length<min(STEP*.37,(end-start)*.68) or length<RATE*.012:
                continue
            rms=float(np.sqrt(np.mean(np.square(pcm[a:b].astype(np.float32)))))
            windows.append((j,length/STEP,rms))
        if not windows:
            counts[e["symbol"]]=counts.get(e["symbol"],0)+1
            continue
        if e["kind"]=="bilabial-stop":
            windows=[min(windows,key=lambda q:q[2])]
        for j,coverage,_ in windows:
            score=min(1.,coverage*1.35)
            move={"symbol":e["symbol"],"kind":e["kind"],"strength":score}
            if j not in jobs or jobs[j]["strength"]<score:
                jobs[j]=move
    return jobs,counts


class LipHint:
    """Conservative source-image mouth motion guide, no identity re-render.

    Leave surrounding cheek, jaw, face color and backgrounds untouched.
    On a low-confidence face measurement or already-matching mouth, skip.
    Do not retain a correction that the same landmark proxy says moved in the
    opposite direction. Downstream independent metrics are reported separately.
    """
    def __init__(self, path):
        settings=mp.tasks.vision.FaceLandmarkerOptions(
          base_options=mp.tasks.BaseOptions(model_asset_path=str(path)),num_faces=1,
          min_face_detection_confidence=.70,min_face_presence_confidence=.70)
        self.landmarker=mp.tasks.vision.FaceLandmarker.create_from_options(settings)
    def close(self):
        self.landmarker.close()
    def probe(self,frame):
        result=self.landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(frame)))
        if len(result.face_landmarks)!=1:
            return None
        h,w=frame.shape[:2]
        points=result.face_landmarks[0]
        q=np.array([[points[i].x*w,points[i].y*h] for i in (61,291,13,14,0,17)],np.float32)
        width=float(np.linalg.norm(q[1]-q[0]))
        if width<12 or width>95:
            return None
        return q,width,float(np.linalg.norm(q[2]-q[3]))
    def guide(self,frame,job):
        measured=self.probe(frame)
        if measured is None:
            return frame,{"status":"no-confident-landmark"}
        p,width,gap=measured
        center=p[2:4].mean(0)
        x0,y0=float(center[0]),float(center[1])
        rr=job["kind"]=="rounded-vowel"
        if not rr and gap<1.10:
            return frame,{"status":"already-near-closed","beforeGapPx":round(gap,3)}
        radius_x,radius_y=width*.66,max(8.,width*.36)
        h,w=frame.shape[:2]
        if x0<radius_x or x0>=w-radius_x or y0<radius_y or y0>=h-radius_y:
            return frame,{"status":"near-frame-boundary"}
        a,b=int(x0-radius_x),int(y0-radius_y)
        c,d=math.ceil(x0+radius_x),math.ceil(y0+radius_y)
        rgb=frame[b:d,a:c]
        Y,X=np.mgrid[b:d,a:c].astype(np.float32)
        dx,dy=X-x0,Y-y0
        soft=(np.cos(np.minimum(1,np.abs(dx)/radius_x)*np.pi/2)**2 *
              np.cos(np.minimum(1,np.abs(dy)/radius_y)*np.pi/2)**2)
        if rr:
            # Marginally narrower lips; never synthesize teeth or open the jaw.
            strength=min(1.40,width*.043)*job["strength"]
            mx=X+strength*np.tanh(dx/max(1.,width*.13))*soft
            my=Y
        else:
            strength=min(1.85,(gap-.7)*.46)*job["strength"]
            mx=X
            my=Y+strength*np.tanh(dy/1.05)*soft
        result=frame.copy()
        result[b:d,a:c]=cv2.remap(rgb,mx-a,my-b,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        final=self.probe(result)
        if final is None:
            return frame,{"status":"correction-not-observable"}
        _,new_width,new_gap=final
        if (rr and new_width>=width-.04) or (not rr and new_gap>=gap-.04):
            return frame,{"status":"rejected-opposite-or-tiny"}
        return result,{"status":"accepted","beforeGapPx":round(gap,3),"afterGapPx":round(new_gap,3),
            "beforeWidthPx":round(width,3),"afterWidthPx":round(new_width,3),"boundedDisplacementPx":round(strength,3)}


def checked_asset(root,entry):
    p=root/entry["file"]
    blob=p.read_bytes()
    if sha(blob)!=entry["sha256"] or len(blob)!=entry["bytes"]:
        raise ValueError(f"{p}: source artifact mismatch")
    return p


def copy_states(src,dst,manifest):
    for entry in manifest["assets"].values():
        old=checked_asset(src,entry)
        shutil.copyfile(old,dst/old.name)
        checked_asset(dst,entry)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models",type=Path,required=True,help="Existing pinned neural-stream models install")
    parser.add_argument("--onnx-deps",type=Path,help="Optional onnx 1.17 wheel installed outside the repository")
    parser.add_argument("--weights",type=Path,required=True)
    parser.add_argument("--portraits",type=Path,required=True,help="Selected, SHA-pinned portrait-source manifest")
    parser.add_argument("--source",type=Path,default=ROOT/"public/neural-packs/v2")
    parser.add_argument("--out",type=Path,default=ROOT/"public/neural-packs/v3")
    parser.add_argument("--missing-lines",type=Path,help="Render a v4 extension from Pavel's pinned Git JSON; use v3 as --source")
    parser.add_argument("--source-revision",help="Pinned Git commit containing the missing-lines JSON")
    parser.add_argument("--resume",action="store_true",help="Reuse fully audited v4 portraits from this exact source and render")
    parser.add_argument("--report",type=Path,default=ROOT/"status/review/neural-pack-v3/render-audit.json")
    parser.add_argument("--alignment",type=Path,default=ROOT/"status/review/neural-pack-v3/piper-conditioning-timing.json")
    parser.add_argument("--portrait",action="append",choices=IDS)
    parser.add_argument("--phrase",action="append",choices=tuple(PHRASE_EMOTION),help="Only with --calibrate: export selected phrases for safe repair")
    parser.add_argument("--calibrate",action="store_true",help="Render only intro-day and together; no manifest is published")
    args=parser.parse_args()
    if args.missing_lines and (args.calibrate or not args.source_revision):
        parser.error("--missing-lines needs --source-revision and cannot use --calibrate")
    extension = None
    if args.missing_lines:
        raw = args.missing_lines.read_bytes()
        source_lines = json.loads(raw)
        rows = source_lines["lines"]
        import re
        if source_lines["language"] != "uk-UA" or source_lines["lineCount"] != len(rows) or len(rows) != 60:
            raise ValueError("Expected 60 ranked Ukrainian replies")
        if not re.fullmatch(r"[a-f0-9]{40}",args.source_revision) or len({e["id"] for e in rows}) != 60:
            raise ValueError("Expected pinned commit and unique reply IDs")
        extension = {p:[] for p in IDS}
        for e in rows:
            persona=e["persona"]
            if persona not in ("mira","marko") or sorted(e["portraitIds"]) != [f"{persona}-{i}" for i in range(1,4)]:
                raise ValueError("Unexpected cross-persona line assignment")
            if e["actor"] != ("mira" if persona=="mira" else "mark") or e["piper"]["speakerId"] != PROFILES[e["portraitIds"][0]]["sid"]:
                raise ValueError("Unexpected character or Piper assignment")
            if not re.fullmatch(r"[a-z][a-z0-9-]{0,40}",e["id"]) or not 1<=len(e["text"])<=160:
                raise ValueError("Unexpected phrase ID or transcript length")
            for p in e["portraitIds"]:
                extension[p].append(e)
        if any(sorted(e["rankWithinPersona"] for e in q)!=list(range(1,31)) for q in extension.values()):
            raise ValueError("Expected ranks 1–30 for every portrait")
    elif args.resume:
        parser.error("--resume is supported only in v4 mode")
    if args.phrase and not args.calibrate:
        parser.error("--phrase requires isolated --calibrate")
    if args.source.resolve()==args.out.resolve() or (args.calibrate and args.out.resolve()==(ROOT/"public/neural-packs/v3").resolve()):
        raise ValueError("Source and test output must be separate from the published pack")
    face=args.models/"ampixa/common/face_landmarker.task"
    if sha(face.read_bytes())!=FACE_SHA:
        raise ValueError("Expected pinned landmark asset")
    cv2.setNumThreads(1)
    os.environ["AMPIXA_TH_WEIGHTS"]=str(args.models/"ampixa")
    os.environ["NEURAL_VIDEO_HEIGHT"]="640"
    os.environ.pop("NEURAL_TEST_TONE",None)
    aligned=AlignedPiper(args.models/"piper",args.onnx_deps)
    ultr=Upscaler(args.weights,batch=4)
    guide=LipHint(face)
    start=time.perf_counter()
    report={"description":"Exact copied HD states; fresh Piper/Ampixa phrase tracks, HD stabilization and AAC remux",
        "profiles":PROFILES,"packages":[],"gpu":ultr.device,
        "durationScope":"VITS model/text-token conditioning, not independent human phonetic annotation",
        "motionScope":"Small source-pixel corrections only on verified condition-duration windows; mouth landmark proxy, not a categorical Ukrainian phoneme score",
        "audioScope":"No tail trim; exact-duration pre-render pitch shift; AAC PCM and HD SD packet copy audited; technical stream clocks not perceptual lip alignment"}
    align={"sampleRate":RATE,"meaning":"VITS conditioning-token spans in the final 48k leading-pad timeline, not independent ground truth",
           "portraits":{}}
    if extension is not None:
        report["source"]={"revision":args.source_revision,"path":"status/review/neural-preview/missing-lines.json","sha256":sha(raw)}
        report["description"]="v4: exact v3 core; 180 persona-assigned replies via verified Piper and Ampixa, stabilized HD, identical AAC remux"
        align["source"]=report["source"]
        if args.resume and args.report.exists() and args.alignment.exists():
            previous=json.loads(args.report.read_bytes())
            saved_align=json.loads(args.alignment.read_bytes())
            if previous.get("source")!=report["source"] or saved_align.get("source")!=report["source"]:
                raise ValueError("Resume source mismatch")
            report["packages"]=previous["packages"]
            align["portraits"]=saved_align["portraits"]
    try:
        for i in range(1,4):
            pair={"mira":f"mira-{i}","mark":f"marko-{i}"}
            if args.portrait and not any(p in args.portrait for p in pair.values()):
                continue
            adapter=Adapter(portrait_pack=args.portraits, portrait_ids=pair, installed_piper_root=args.models/"piper")
            adapter.warm()
            for actor,ident in pair.items():
                if args.portrait and ident not in args.portrait:
                    continue
                t=time.perf_counter()
                source=args.source/ident
                old=json.loads((source/"manifest.json").read_bytes())
                source_version=3 if extension is not None else 2
                if (old["version"],old["portraitId"],old["width"],old["height"],len(old["assets"]),len(old["phrases"]))!=(source_version,ident,720,1280,6,23):
                    raise ValueError(f"{ident}: unexpected source pack")
                out=args.out/ident
                if (out/"manifest.json").exists():
                    if args.resume and any(x["portraitId"]==ident for x in report["packages"]):
                        manifest=json.loads((out/"manifest.json").read_bytes())
                        for entry in list(manifest["assets"].values())+manifest["phrases"]:
                            checked_asset(out,entry)
                        if manifest["version"]!=4 or len(manifest["phrases"])!=53:
                            raise ValueError(f"{out}: invalid v4 resume shape")
                        print("REUSED",ident,flush=True)
                        continue
                    raise ValueError(f"{out}: existing destination; choose a fresh --out")
                out.mkdir(parents=True,exist_ok=True)
                profile=PROFILES[ident]
                fresh={**old,"version":4 if extension is not None else 3,"voiceProfile":profile,"phrases":[]}
                entries=old["phrases"]
                if extension is not None:
                    fresh["phrases"]=list(entries)
                    for e in entries:
                        shutil.copyfile(checked_asset(source,e),out/e["file"])
                        checked_asset(out,e)
                    entries=[{"id":e["id"],"text":e["text"],"file":f'say-{e["id"]}.mp4',
                        "tags":[e["intent"]],"tier":"background","rankWithinPersona":e["rankWithinPersona"],
                        "mood":e["mood"],"voiceStyle":e["voiceStyle"],"gesture":e["gesture"]}
                        for e in sorted(extension[ident],key=lambda e:e["rankWithinPersona"])]
                acc={"portraitId":ident,"voiceProfile":profile,"clips":{}}
                align["portraits"][ident]={}
                if not args.calibrate:
                    copy_states(source,out,old)
                with TemporaryDirectory(prefix="neural-voice-v3-") as tmp:
                    tmp=Path(tmp)
                    ref=adapter.idle_frame(actor)
                    # Region comes from canonical v1 listening clip (same portrait
                    # and same render pose), not from altered HD edge contrast.
                    reg,keep,boxes=roi_from_reference(ROOT/"public/neural-packs/v1"/ident/old["assets"]["listen"]["file"],guide.landmarker)
                    for e in entries:
                        p=e["id"]
                        if args.calibrate and p not in (args.phrase or {"intro-day","together"}):
                            continue
                        if extension is None:
                            checked_asset(source,e)
                        for attempt in range(5):
                            pcm,events,voice=aligned.utterance(e["text"],ident)
                            if voice["firstActiveRmsMs"] <= 280:
                                break
                        else:
                            raise ValueError(f"{ident}/{p}: protected onset still too late")
                        events=[{**x} for x in events]
                        jobs,sub=mouth_jobs(events,pcm)
                        n=len(pcm)//STEP
                        history={}; idx=-1
                        emotion=PHRASE_EMOTION.get(p,"neutral")
                        if extension is not None:
                            emotion={"sad":"sad","happy":"happy","surprised":"surprise"}.get(e["mood"],"neutral")
                        motion={"emotion":emotion,"yaw":1.2,"pitch":1.5,"roll":.6,"cycles":1}
                        def drive():
                            for idx,frame in enumerate(adapter.render(pcm,RATE,actor,FPS,motion_profile=motion)):
                                if idx in jobs:
                                    job=jobs[idx]
                                    frame,data=guide.guide(frame,job)
                                    history[idx]={**job,**data}
                                yield frame
                        sd=tmp/e["file"]
                        sd_encode(sd,drive(),pcm,ref,n,True,cv2,av)
                        sd_entry,sd_qa,_=sd_audit(sd,pcm,True,ref,n,cv2,av,np)
                        if abs(sd_qa["pcmLagMs"])>40:
                            raise ValueError(f"{ident}/{p}: exceeded 40ms technical PCM timing offset")
                        entry={**e,**sd_entry}
                        codec="nvenc-tight" if extension is not None else "nvenc"
                        result,hd_qa=render_clip(sd,out/e["file"],entry,reg,keep,boxes,ultr,1,codec,p=="intro-day" or (extension is not None and e["rankWithinPersona"]==1))
                        result={**e,**result}
                        fresh["phrases"].append(result)
                        accepted=[v for v in history.values() if v["status"]=="accepted"]
                        acc["clips"][p]={"sourceHDv2Sha256":e.get("sha256"),"voice":voice,"sdAudit":sd_qa,"hdAudit":hd_qa,
                                         "targetEvents":len(events),"trackedFrames":len(history),
                                         "acceptedBilabialFrames":sum(x["kind"].startswith("bilabial") for x in accepted),
                                         "acceptedRoundedFrames":sum(x["kind"]=="rounded-vowel" for x in accepted),
                                         "subFrameOrUncertainEvents":sub}
                        align["portraits"][ident][p]={"text":e["text"],"events":events,"guidedFrames":history}
                        print(ident,p,len(pcm),len(accepted),"offset",sd_qa["pcmLagMs"],"tail",voice["lastActiveRmsToEndMs"],flush=True)
                owned=[out/e["file"] for e in fresh["phrases"]]
                if not args.calibrate:
                    owned.extend(out/e["file"] for e in fresh["assets"].values())
                total=sum(x.stat().st_size for x in owned)+len(json_bytes(fresh))
                if extension is not None:
                    primary=sum(e["bytes"] for e in list(fresh["assets"].values())+fresh["phrases"] if e.get("tier")!="background")+len(json_bytes(fresh))
                    if primary>12_000_000 or total>32_000_000 or len(fresh["phrases"])!=53:
                        raise ValueError(f"{ident}: bad v4 pack size/shape (primary={primary}, total={total})")
                    acc["startupBytes"]=primary
                    acc["backgroundBytes"]=total-primary
                elif total>8_000_000:
                    raise ValueError(f"{ident}: v3 pack over 8 MB: {total}")
                acc["bytes"]=total
                acc["seconds"]=round(time.perf_counter()-t,2)
                if not args.calibrate:
                    write_json(out/"manifest.json",fresh)
                report["packages"].append(acc)
                report["totalSeconds"]=round(time.perf_counter()-start,2)
                write_json(args.alignment,align)
                write_json(args.report,report)
                print("READY",ident,len(acc["clips"]),total,acc["seconds"],flush=True)
            del adapter
    finally:
        guide.close()


if __name__=="__main__":
    main()
