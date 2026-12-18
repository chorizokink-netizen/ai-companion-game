"""Bind all MFA phone intervals to exact V4 manifest hashes for offline scoring."""
import argparse
import csv
import json
from pathlib import Path
import math
from score import read

def tier(grid,name):
    tiers=grid["tiers"]
    if isinstance(tiers,list):
        return next(v["entries"] for v in tiers if v["name"]==name or v["name"].endswith(" - "+name))
    return next(v["entries"] for k,v in tiers.items() if k==name or k.endswith(" - "+name))

def intervals(grid,name,kind):
    out=[]
    prev=-1.
    for a,b,q in tier(grid,name):
        if not q.strip():
            continue
        if not (math.isfinite(a) and math.isfinite(b) and 0<=a<b<=grid["end"]+.005 and a>=prev-.001):
            raise ValueError(f"{name}: invalid interval {a},{b},{q}")
        prev=b
        out.append({kind:q,"startMs":round(a*1000,3),"endMs":round(b*1000,3)})
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("packs","aligned","out"):
        p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args()
    records={}
    analysis=a.aligned/"alignment_analysis.csv"
    with analysis.open(encoding="utf-8",newline="") as f:
        metrics={(r["speaker"],r["file"]):r for r in csv.DictReader(f)}
    for m in sorted(a.packs.glob("*/manifest.json")):
        j=read(m); ident=j["portraitId"]
        for q in j["phrases"]:
            grid=read(a.aligned/ident/(q["id"]+".json"))
            phones=intervals(grid,"phones","phone")
            words=intervals(grid,"words","word")
            if not phones or not words:
                raise ValueError(f"Empty alignment {ident}/{q['id']}")
            if any(z["phone"] in {"spn","<unk>","<eps>"} for z in phones):
                raise ValueError(f"Unknown-phone alignment {ident}/{q['id']}")
            quality=metrics.get((ident,q["id"]),{})
            records[f"{ident}/{q['id']}"]={"sha256":q["sha256"],"phones":phones,"words":words,
                "durationMs":round(grid["end"]*1000,3),
                "speechLogLikelihood":float(quality["speech_log_likelihood"]) if quality.get("speech_log_likelihood") else None}
    if len(records)!=318:
        raise ValueError(f"Expected all 318 spoken files, got {len(records)}")
    a.out.write_text(json.dumps(records,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    print(f'{len(records)} aligned clips, {sum(len(x["phones"]) for x in records.values())} aligned phones')
if __name__=="__main__":
    main()
