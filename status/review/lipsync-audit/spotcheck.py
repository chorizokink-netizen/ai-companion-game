"""Make a deterministic contact sheet of the largest accepted mouth adjustments."""
import argparse
import json
from pathlib import Path
import sys
import av
import cv2
import numpy as np
from rerender import make_renderer

def frame(path,ms):
    with av.open(str(path)) as mux:
        for i,v in enumerate(mux.decode(video=0)):
            if i>=round(ms/40):
                return v.to_ndarray(format="rgb24")
    raise ValueError(f"{path}: missing frame {ms}")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("repo","candidates","baseline","landmarker","out"):
        p.add_argument("--"+key,type=Path,required=True)
    a=p.parse_args()
    base,_,tracker=make_renderer(a.repo,a.landmarker)
    winners=json.loads((a.candidates/"candidates.json").read_bytes())
    baseline={r["portraitId"]+"/"+r["id"]:r for r in json.loads(a.baseline.read_bytes())["clips"]}
    selected={}
    for q in sorted(winners,key=lambda x:(-x.get("maxDeltaMouthWidths",0),x["key"])):
        if q["promotable"]:
            selected.setdefault(q["key"].split("/")[0],q)
    rows=[]
    for ident,q in sorted(selected.items()):
        clip=q["key"].split("/")[1]
        new=a.candidates/ident
        packs=a.repo/"public/neural-packs/v4"/ident
        m=json.loads((packs/"manifest.json").read_bytes())
        filename=next(e["file"] for e in m["phrases"] if e["id"]==clip)
        before_failed={v["ordinal"] for v in baseline[q["key"]]["events"] if v["match"] is False}
        best=[v for v in q["validation"]["events"] if v["match"] is True and v["ordinal"] in before_failed]
        e=max(best,key=lambda t:t["margin"])
        ms=e["bestVideoMs"]
        before=frame(packs/filename,ms)
        after=frame(new/filename,ms)
        land,mp=tracker()
        half=cv2.resize(before,(360,640),interpolation=cv2.INTER_AREA)
        det=land.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(half)))
        if not det.face_landmarks:
            raise ValueError(f"{ident} not visible at spot-check frame")
        pts=det.face_landmarks[0]
        x=int((pts[13].x+pts[14].x)*.5*720);y=int((pts[13].y+pts[14].y)*.5*1280)
        x0,x1=max(0,x-125),min(720,x+125)
        y0,y1=max(0,y-53),min(1280,y+53)
        image=np.zeros((140,520,3),np.uint8)
        cv2.putText(image,f"{ident}/{clip}  {ms:.0f} ms  old / candidate",(3,21),
                    cv2.FONT_HERSHEY_SIMPLEX,.45,(245,245,245),1,cv2.LINE_AA)
        image[29:135,4:254]=cv2.resize(before[y0:y1,x0:x1],(250,106))
        image[29:135,266:516]=cv2.resize(after[y0:y1,x0:x1],(250,106))
        rows.append(image)
    if not rows:
        raise ValueError("No candidates for a contact sheet")
    a.out.write_bytes(cv2.imencode(".png",cv2.cvtColor(np.concatenate(rows),cv2.COLOR_RGB2BGR))[1].tobytes())
    print(f"{len(rows)} portrait comparisons")

if __name__=="__main__":
    main()
