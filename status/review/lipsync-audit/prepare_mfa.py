"""Generate MFA's corpus from final MP4s and their exact manifest transcripts."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import subprocess
import unicodedata

def prepare(packs,out):
    jobs=[]
    for path in sorted(packs.glob("*/manifest.json")):
        m=json.loads(path.read_bytes())
        outdir=out/m["portraitId"]
        outdir.mkdir(parents=True,exist_ok=True)
        for q in m["phrases"]:
            src=path.parent/q["file"]
            if hashlib.sha256(src.read_bytes()).hexdigest()!=q["sha256"]:
                raise ValueError(f"{src}: asset hash mismatch")
            jobs.append((src,outdir/q["id"],q["text"]))
    def task(x):
        src, dest,text=x
        t=unicodedata.normalize("NFC",text.lower()).replace("’","'").replace("ʼ","'")
        t=" ".join(re.findall(r"[а-щьюяєіїґ]+(?:'[а-щьюяєіїґ]+)*",t))
        if not t:
            raise ValueError(f"No text in {src}")
        subprocess.run(["ffmpeg","-v","error","-nostdin","-y","-i",str(src),"-vn","-ac","1","-ar","16000",
                        "-c:a","pcm_s16le",str(dest.with_suffix(".wav"))],check=True)
        dest.with_suffix(".lab").write_text(t+"\n",encoding="utf-8")
    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(task,jobs))
    print("MFA corpus:",len(jobs))
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--packs",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    prepare(a.packs,a.out)
