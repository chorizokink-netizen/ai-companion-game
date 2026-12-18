"""Combine independent paired-run JSON and research LSE evidence without inflating coverage."""
import argparse
import csv
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
import statistics
import shutil
from corpus import load
from evaluate import write

NAMES={"current":"Поточний HD v4","musetalk":"MuseTalk 1.5","latentsync":"LatentSync 1.5","echomimic":"EchoMimic V1",
       "wav2lip":"Wav2Lip GAN / HD"}

def split(x):
    key,value=x.split("=",1)
    if key not in NAMES:
        raise ValueError(f"Unknown model: {key}")
    return key,value

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--run",action="append",default=[],help="modelKey=path to paired scorer JSON")
    p.add_argument("--lse",action="append",default=[],help="modelKey=path to SyncNet JSON")
    p.add_argument("--note",action="append",default=[])
    p.add_argument("--sample-file",type=Path)
    p.add_argument("--decision",required=True)
    p.add_argument("--runtime-note",default="")
    a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    runs=dict(split(x) for x in a.run)
    lse=dict(split(x) for x in a.lse)
    notes=dict(split(x) for x in a.note)
    models=[]
    clips=[]
    for key,name in NAMES.items():
        data=load(Path(runs[key])) if key in runs else {}
        r=dict(data.get("summary",{}).get(key,{}))
        source_rows=[x for x in data.get("clips",[]) if x["model"]==key]
        checked={(x["portraitId"],x["id"]):x.get("artifactSha256") for x in source_rows if not x.get("error")}
        if len(checked)!=r.get("evaluated",0):
            raise ValueError(f"Duplicate or absent measured artifacts for {key}")
        if key in lse and checked:
            raw=load(Path(lse[key]))
            valid=[x for x in raw if x.get("lseC") is not None and
                     (x.get("portrait"),x.get("id")) in checked and
                     x.get("sha256")==checked[(x.get("portrait"),x.get("id"))]]
            if len(valid)==len(checked):
                r.update(lseC=statistics.mean(x["lseC"] for x in valid),
                         lseD=statistics.mean(x["lseD"] for x in valid),
                         lseClips=len(valid))
            shutil.copyfile(lse[key],a.out/f"lse-{key}.json")
        models.append({"id":key,"name":name,**r,"note":notes.get(key,"Не виміряно")})
        clips.extend(source_rows)
    cols=["model","portraitId","id","matchCount","denominator","targetEvents","scoredCandidateEvents",
          "mouthEdgeRms","brightLowChromaEdgeRms","skinTemporalHpP95","error"]
    with (a.out/"per-clip.csv").open("w",encoding="utf-8",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=cols,extrasaction="ignore")
        writer.writeheader()
        writer.writerows(clips)
    write(a.out/"paired-evidence.json",{"models":models,"clips":clips})
    write(a.out/"decision.json",{"decision":a.decision,"runtimeNote":a.runtime_note,"models":models,
          "samples":load(a.sample_file) if a.sample_file else []})
if __name__=="__main__":
    main()
