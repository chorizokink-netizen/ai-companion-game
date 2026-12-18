"""Fixed two-portrait, twenty-utterance lip-sync comparison corpus."""
import argparse
import hashlib
import json
from pathlib import Path

SHORT=("intro-day","understand","sorry","good-night")
RICH=("general-01","food-01","goodbye-01","persona-01","sadness-01","work-02")
BASE="968e394e5beb6fdbd04a83bb4cffa091547f57c8"

def load(p):
    return json.loads(p.read_bytes())

def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def select(repo,all_speech=False):
    packs=repo/"public/neural-packs/v4"
    out=[]
    for person in ("mira","marko"):
        for n in ((1,2,3) if all_speech else (1,)):
            portrait=f"{person}-{n}"
            d=load(packs/portrait/"manifest.json")
            q={e["id"]:e for e in d["phrases"]}
            ids=list(q) if all_speech else [*SHORT,*[f"rich-{person}-{x}" for x in RICH]]
            for k in ids:
                e=q[k]
                src=packs/portrait/e["file"]
                if src.stat().st_size!=e["bytes"] or sha(src)!=e["sha256"]:
                    raise ValueError(f"{portrait}/{k}: source mismatch")
                out.append({**e,"portraitId":portrait})
    if len(out)!=(318 if all_speech else 20):
        raise ValueError("Unexpected corpus size")
    return out

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--all",action="store_true")
    a=p.parse_args()
    a.out.write_bytes((json.dumps({"base":BASE,"clips":select(a.repo,a.all)},ensure_ascii=False,indent=2)+"\n").encode())
