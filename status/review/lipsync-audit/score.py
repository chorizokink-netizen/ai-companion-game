"""Score six lip-visible Ukrainian phone families against decoded frame geometry."""
import argparse
from collections import Counter
import csv
import json
from pathlib import Path
import math
import statistics
import unicodedata

TARGET="мпбоуa".replace("a","а")
PHONE=dict(m="м",p="п",b="б",o="о",u="у",a="а",ɑ="а",ɐ="а",ɔ="о",ʊ="у")
LIMIT=.80
RADIUS=40.0

def read(path):
    return json.loads(path.read_bytes())

def phone_group(label):
    t="".join(q for q in unicodedata.normalize("NFD",label) if not unicodedata.combining(q))
    return PHONE.get(t.replace("ʲ","").replace("ː","").replace("ˈ","").replace("ˌ",""))

def reference(row):
    # The caller records 25 fps and separately checks the actual PTS grid.
    first,last=row.get("speechStartMs"),row.get("speechEndMs")
    timed=[(row["videoStartMs"]+40*i,v) for i,v in enumerate(row["mouthSeries"]) if v is not None]
    quiet=[v for t,v in timed if first is not None and last is not None and (t<first-50 or t>last+50)]
    if not quiet:
        return timed,None
    return timed,tuple(statistics.median(v[k] for v in quiet) for k in range(3))

def geom_margin(let,p,neutral):
    """Signed simultaneous distances: >=0 meets all criteria of this shape."""
    gap,width,opening=p
    n_gap,n_width,n_open=neutral
    if let in "мпб":
        return .095-gap
    if let in "оу":
        # Narrower than rest AND visibly open/rounded: closed narrow lips
        # do not count as a rounded vowel; use both normalized measures.
        oval=max(.075,n_gap+.010)
        return min(.94-width/n_width,gap-oval)
    if let=="а":
        return min(gap-.20,opening-max(n_open+.025,.080))
    raise ValueError(let)

def events(row,mfa=None):
    if mfa is not None:
        for i,q in enumerate(mfa):
            let=phone_group(q["phone"])
            if let:
                a,b=q["startMs"],q["endMs"]
                phase=.32 if let in "пб" else .50
                yield dict(letter=let,label=q["phone"],ordinal=i,startMs=a,endMs=b,centerMs=a+(b-a)*phase,
                           confident=b-a>=20,scope="MFA phone")
        return
    ctc=row.get("ctc")
    if not ctc:
        return
    for q in ctc["letters"]:
        let=q["letter"]
        if let not in TARGET:
            continue
        a,b=float(q["spanStartMs"]),float(q["spanEndMs"])
        if let in "пб":
            center=min(float(q["peakMs"])-12,(a+b)*.5)
        else:
            center=float(q["peakMs"])
        yield dict(letter=let,label=let,ordinal=q["textIndex"],startMs=a,endMs=b,centerMs=center,
                   confident=ctc["greedyCer"]<=.30 and q["peakPosterior"]>=.15,scope="CTC grapheme proxy")

def score_clip(row,mfa=None,control_ms=0.):
    if not row["voiced"]:
        return dict(matches=0,eligible=0,targetCount=0,ratio=None,status="silent",events=[])
    if mfa is None and not row.get("ctc"):
        return dict(matches=0,eligible=0,targetCount=0,ratio=None,status="no-alignment",events=[])
    if row["maxVideoGridErrorMs"]>1.0:
        raise ValueError(f"{row['id']}: cannot score on an irregular PTS grid")
    source=row.get("audioStartMs") or 0
    timed,ref=reference(row)
    result=[]
    for e in events(row,mfa):
        center=source+e["centerMs"]+control_ms
        # Do not reward a neighbouring phoneme: stay adjacent to its acoustic interval.
        a,b=source+e["startMs"]+control_ms-20,source+e["endMs"]+control_ms+20
        allowed=[(t,p) for (t,p) in timed if a<=t<=b and abs(t-center)<=RADIUS+.001]
        if e["confident"] and ref and allowed:
            choice=max(allowed,key=lambda x:(geom_margin(e["letter"],x[1],ref),-abs(x[0]-center)))
            margin=geom_margin(e["letter"],choice[1],ref)
            result.append({**e,"match":margin>=0,"margin":round(margin,5),
                           "bestVideoMs":choice[0],"residualMs":round(choice[0]-center,3),"centerVideoMs":center})
        else:
            result.append({**e,"match":None,"reason":"alignment" if not e["confident"] else "landmarks/reference",
                           "centerVideoMs":center})
    good=sum(q["match"] is True for q in result)
    denom=sum(q["match"] is not None for q in result)
    ratio=good/denom if denom else None
    status=("pass" if ratio>=LIMIT else "retry") if ratio is not None else "not-scored"
    return dict(matches=good,eligible=denom,targetCount=len(result),ratio=ratio,status=status,events=result)

def summarize(rows):
    by={}
    for r in rows:
        rec=by.setdefault(r["portraitId"],{k:Counter() for k in TARGET})
        for q in r["events"]:
            d=rec[q["letter"]]
            d["target"]+=1
            if q["match"] is not None:
                d["scored"]+=1
                d["matched"]+=q["match"]
    return by

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--raw",type=Path,required=True)
    p.add_argument("--mfa",type=Path,help="JSON of verified phone intervals keyed by portrait/clip")
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    mfa=read(a.mfa) if a.mfa else {}
    raw=read(a.raw)
    rows=[]
    for r in raw["clips"]:
        key=r["portraitId"]+"/"+r["id"]
        aligned=mfa.get(key)
        if aligned is not None and aligned["sha256"]!=r["sha256"]:
            raise ValueError(f"Stale phoneme alignment for {key}")
        aligned=aligned["phones"] if aligned else None
        row=score_clip(r,aligned)
        control=score_clip(r,aligned,control_ms=160) if r["voiced"] else None
        rows.append({**{x:r[x] for x in ("portraitId","id","text","sha256","voiced")},"alignment":"MFA" if aligned is not None else "CTC",
                     **row,"control160ms":{"matches":control["matches"],"eligible":control["eligible"]} if control else None})
    by=summarize(rows)
    tally=dict(Counter(r["status"] for r in rows))
    out={"radiusMs":RADIUS,"clipPassThreshold":LIMIT,"totals":tally,"byPortrait":by,"clips":rows}
    a.out.parent.mkdir(parents=True,exist_ok=True)
    a.out.write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    with a.out.with_suffix(".csv").open("w",newline="",encoding="utf-8") as f:
        cols=["portraitId","phone","matched","scored","target","percentScored"]
        w=csv.writer(f); w.writerow(cols)
        for portrait,rec in sorted(by.items()):
            for k,c in rec.items():
                w.writerow([portrait,k,c["matched"],c["scored"],c["target"],
                            round(100*c["matched"]/c["scored"],2) if c["scored"] else ""])
    print(json.dumps({"clips":tally,"counted":sum(r["eligible"] for r in rows),"matched":sum(r["matches"] for r in rows),
                      "mfaClips":sum(r["alignment"]=="MFA" for r in rows),"geometry":by},ensure_ascii=False),flush=True)
if __name__=="__main__":
    main()
