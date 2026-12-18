"""Decode the V4 media and extract independently aligned audio + mouth trajectories."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import threading
import sys

def load(x):
    return json.loads(x.read_bytes())

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def save(path, data):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",",":")),encoding="utf-8")
    tmp.replace(path)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo",type=Path,required=True)
    p.add_argument("--packs",type=Path)
    p.add_argument("--aligner",type=Path,required=True)
    p.add_argument("--landmarker",type=Path,required=True)
    p.add_argument("--cache",type=Path,required=True)
    p.add_argument("--reuse",type=Path,help="Prior full audit of exact file SHA, transcript, and identical weights")
    p.add_argument("--worker-count",type=int,default=3)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--portraits",nargs="*")
    a=p.parse_args()
    sys.path.insert(0,str(a.repo/"status/review/neural-pack-hd"))
    import audit_neural_pack_v4 as v4
    b=v4.base
    b.cv2.setNumThreads(1)
    ident=(b.HASH,b.LANDMARK_HASH)
    if digest(a.aligner/"model_int8.onnx")!=ident[0] or digest(a.landmarker)!=ident[1]:
        raise ValueError("Unexpected model weights")
    aliases={}
    if a.reuse:
        prior=load(a.reuse)
        if prior.get("landmarkerSha256")!=ident[1] or ident[0] not in json.dumps(prior.get("aligner")):
            raise ValueError("Reuse input does not advertise identical weights")
        for r in prior["clips"]:
            if not r["voiced"] or (r.get("ctc") and r.get("mouthSeries") and r.get("landmarksFound",0)>0):
                aliases[(r["sha256"],r["text"])]=r
    a.cache.mkdir(parents=True,exist_ok=True)
    a.out.parent.mkdir(parents=True,exist_ok=True)
    packs=a.packs or a.repo/"public/neural-packs/v4"
    poses=a.portraits or b.PORTRAITS
    work=[]
    for portrait in poses:
        m=load(packs/portrait/"manifest.json")
        if m["portraitId"]!=portrait or len(m["assets"])!=6 or len(m["phrases"])!=53:
            raise ValueError("Expected complete V4 portrait inventory")
        for kind, entries in (("silent",m["assets"].items()),("voiced",((q["id"],q) for q in m["phrases"]))):
            for key,entry in entries:
                path=packs/portrait/entry["file"]
                if not path.is_file() or path.parent.name!=portrait or path.stat().st_size!=entry["bytes"] or digest(path)!=entry["sha256"]:
                    raise ValueError(f"Unverified media: {path}")
                work.append((portrait,key,path,entry.get("text"),entry["sha256"],kind=="voiced"))
    local=threading.local()
    version=digest(Path(__file__)) + digest(Path(b.__file__)) + digest(a.aligner/"vocab.json")
    def extract(item):
        portrait,key,path,transcript,sha,voiced=item
        k=hashlib.sha256(json.dumps((version,ident,sha,transcript)).encode()).hexdigest()
        cached=a.cache/(k+".json")
        if cached.exists():
            row=load(cached)
        elif (sha,transcript) in aliases:
            row=dict(aliases[(sha,transcript)],source="exact-hash prior audit")
        else:
            if voiced and not hasattr(local,"models"):
                local.models=v4.open_models(a.landmarker,a.aligner)
            x,audio=b.audio(path)
            if (voiced and x is None) or (not voiced and x is not None):
                raise ValueError(f"Audio classification does not match manifest: {path}")
            vv=b.video(path,local.models[0] if voiced else None)
            row={**audio,**vv,"source":"fresh decode"}
            if voiced:
                _,session,vocab=local.models
                y=b.resample_poly(x,1,3)
                y=(y-y.mean())/b.np.sqrt(y.var()+1e-7)
                feeds={"input_values":y[None].astype(b.np.float32),
                       "attention_mask":b.np.ones((1,len(y)),b.np.int64)}
                logits=session.run(None,{m.name:feeds[m.name] for m in session.get_inputs()})[0][0]
                row["ctc"]=b.force_ctc(logits,b.normalized(transcript,vocab),vocab)
            save(cached,row)
        out={**row,"portraitId":portrait,"id":key,"file":path.name,"text":transcript,"sha256":sha,"voiced":voiced}
        return out
    with ThreadPoolExecutor(max_workers=a.worker_count) as pool:
        out=[]
        for r in pool.map(extract,work):
            out.append(r)
            if len(out)%10==0 or len(out)==len(work):
                print(f"{len(out)}/{len(work)} {r['portraitId']}/{r['id']}",flush=True)
    save(a.out,{"clips":out,"alignerSha256":ident[0],"landmarkerSha256":ident[1],"vocabSha256":digest(a.aligner/"vocab.json"),"fps":25})
if __name__=="__main__":
    main()
