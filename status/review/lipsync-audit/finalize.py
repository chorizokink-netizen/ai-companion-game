"""Generate auditable paired results and optionally promote validated V4 clips."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import shutil
from score import TARGET, read, summarize

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def encode(x):
    return (json.dumps(x,ensure_ascii=False,indent=2)+"\n").encode()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("packs","baseline","candidates","report"):
        p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--apply",action="store_true",help="Replace only validated v4 candidates and update manifests")
    a=p.parse_args()
    base=read(a.baseline)
    take=read(a.candidates/"candidates.json")
    bykey={q["key"]:q for q in take}
    expected={f'{r["portraitId"]}/{r["id"]}' for r in base["clips"] if r["status"]=="retry"}
    if set(bykey)!=expected or len(bykey)!=len(take):
        raise ValueError("Incomplete retry coverage")
    packages={}
    for path in a.packs.glob("*/manifest.json"):
        m=read(path)
        packages[m["portraitId"]]=(path,m,{e["id"]:e for e in m["phrases"]})
    moves=[]; final=[]; paired=[]
    for row in base["clips"]:
        ident,key=row["portraitId"],row["id"]
        c=bykey.get(f"{ident}/{key}")
        status="not-retried"
        dst=None
        if row["voiced"]:
            path,m,entries=packages[ident]
            e=entries[key]
            dst=path.parent/e["file"]
            if e["sha256"]!=row["sha256"] or digest(dst)!=row["sha256"]:
                raise ValueError(f"{dst}: source changed")
        adopted=False
        if c is not None:
            if c["baselineSha256"]!=row["sha256"]:
                raise ValueError(f"{c['key']}: candidate baseline changed")
            status="render-error" if c.get("error") else "kept-original"
            if c.get("promotable") and c.get("passThreshold") and c["aacExact"] and c["bytes"]<=2*1024*1024:
                src=a.candidates/ident/dst.name
                if c["bytes"]!=src.stat().st_size or c["candidateSha256"]!=digest(src):
                    raise ValueError(f"{src}: corrupt candidate")
                e["bytes"],e["sha256"]=c["bytes"],c["candidateSha256"]
                moves.append((src,dst))
                adopted=a.apply
                status="replaced" if adopted else "available"
        if adopted:
            final.append({**row,**c["validation"],"sha256":c["candidateSha256"]})
        else:
            final.append(row)
        paired.append({"portraitId":ident,"id":key,"baselineStatus":row["status"],"alignment":row["alignment"],
                      "baselineHash":row["sha256"],"candidateHash":c.get("candidateSha256") if c else None,
                      "aacExact":c.get("aacExact") if c else None,
                      "pairedControlOK":c.get("pairedControlOK") if c else None,
                      "passThreshold":c.get("passThreshold") if c else None,
                      "baselineScore":row["ratio"],"candidateScore":c.get("afterRatio") if c else None,
                      "scored":row["eligible"],"candidateScored":c.get("afterScored") if c else None,
                      "result":status,"error":c.get("error") if c else None,
                      "warpedFrames":c.get("warpedFrames") if c else None,
                      "maxDeltaMouthWidths":c.get("maxDeltaMouthWidths") if c else None})
    budget={}
    for ident,(path,m,_) in packages.items():
        e=[*m["assets"].values(),*m["phrases"]]
        total=len(encode(m))+sum(q["bytes"] for q in e)
        priority=len(encode(m))+sum(q["bytes"] for q in e if q.get("tier")!="background")
        if total>32_000_000 or priority>12_000_000:
            raise ValueError(f"{ident}: promoted media would exceed cache budget")
        budget[ident]={"startupBytes":priority,"totalBytes":total}
        # Margin very rarely changes the last AAC duration; neither audio nor
        # presentation timestamps are permitted to change upon promotion.
    if a.apply:
        changed=set()
        for src,dst in moves:
            tmp=dst.with_suffix(".tmp")
            shutil.copyfile(src,tmp)
            tmp.replace(dst)
            changed.add(dst.parent.name)
        for ident in changed:
            path,m,_=packages[ident]
            tmp=path.with_suffix(".tmp")
            tmp.write_bytes(encode(m))
            tmp.replace(path)
    a.report.mkdir(parents=True,exist_ok=True)
    before,after=summarize(base["clips"]),summarize(final)
    def clipstats(rows):
        return dict(Counter(r["status"] for r in rows))
    summary={"mode":"applied" if a.apply else "dry-run","allClips":len(final),"baseline":clipstats(base["clips"]),
           "final":clipstats(final),"candidateResults":dict(Counter(r["result"] for r in paired)),
           "budgetWithValidatedCandidates":budget,"byPortraitBefore":before,"byPortraitAfter":after,
           "mfaVoicedClips":sum(r["voiced"] and r["alignment"]=="MFA" for r in final),
           "targetCount":sum(r["targetCount"] for r in base["clips"]),
           "baselineMatched":sum(r["matches"] for r in base["clips"]),
           "baselineScored":sum(r["eligible"] for r in base["clips"]),
           "finalMatched":sum(r["matches"] for r in final),"finalScored":sum(r["eligible"] for r in final),
           "controlMatched":sum((r["control160ms"] or {}).get("matches",0) for r in base["clips"]),
           "controlScored":sum((r["control160ms"] or {}).get("eligible",0) for r in base["clips"])}
    (a.report/"summary.json").write_bytes(encode(summary))
    (a.report/"paired-clips.json").write_bytes(encode(paired))
    with (a.report/"portrait-phoneme.csv").open("w",encoding="utf-8",newline="") as f:
        w=csv.writer(f)
        w.writerow(["portrait","phoneme","beforeMatched","beforeScored","beforeTargets","beforePercent",
                    "afterMatched","afterScored","afterTargets","afterPercent"])
        def cell(x):
            return [x["matched"],x["scored"],x["target"],round(100*x["matched"]/x["scored"],2) if x["scored"] else ""]
        for ident in sorted(before):
            for phone in TARGET:
                w.writerow([ident,phone,*cell(before[ident][phone]),*cell(after[ident][phone])])
    print(json.dumps({k:v for k,v in summary.items() if not k.startswith("byPortrait")},ensure_ascii=False),flush=True)

if __name__=="__main__":
    main()
