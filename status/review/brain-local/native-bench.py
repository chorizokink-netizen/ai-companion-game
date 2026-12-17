#!/usr/bin/env python3
"""Warm local llama.cpp stream measurements, not emulated handset time."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
import json
import os
import subprocess
import sys
import time
import urllib.request
SCRIPT=Path(__file__).resolve().parent
BASE=Path(os.environ.get("BRAIN_BENCH_BASE",SCRIPT.parents[2]))
ENGINE=BASE/"engine-native/llama-b13435/llama-server"
PROMPTS=json.loads((SCRIPT/"prompts.json").read_text())
MODELS=[x.split('\t') for x in (BASE/'models.tsv').read_text().splitlines()]
def messages(p):
    cast=p["cast"]
    tone="М'яка й уважна." if cast=="Міра" else "Спокійний і з легким гумором."
    context=f" Відоме з пам'яті: {p['memory']}" if "memory" in p else ""
    prompt=f"Ти {cast}, ШІ-співрозмовник у відеодзвінку. {tone} Відповідай природною українською мовою, тепло й прямо, від одного до трьох коротких речень. Не описуй дій, не вигадуй власного реального життя. Якщо людина прощається, попрощайся.{context}"
    return [{"role":"system","content":prompt},*[{"role":r,"content":x} for r,x in p.get("history",[])],{"role":"user","content":p["user"]}]
def bench(model,port):
    ident,repo,rev,file,size=model
    path=BASE/"blobs"/f"{ident}.gguf"
    wait=time.monotonic()+210
    while not path.exists():
        if time.monotonic()>wait: raise TimeoutError(ident)
        time.sleep(1)
    args=[str(ENGINE),"-m",str(path),"--host","127.0.0.1","--port",str(port),"-c","768","-t",os.environ.get("BRAIN_THREADS","2"),"-ngl","0","--parallel","1","--jinja","--reasoning","off"]
    url=f"http://127.0.0.1:{port}"
    with (BASE/f"{ident}.log").open("wb") as log:
        proc=subprocess.Popen(args,stdout=log,stderr=log)
        try:
            for i in range(250):
                if proc.poll() is not None: raise RuntimeError(f"{ident} server exited {proc.returncode}")
                try:
                    if urllib.request.urlopen(url+"/health",timeout=1).status==200: break
                except OSError: pass
                time.sleep(.2)
            else: raise TimeoutError(ident)
            results=[]
            for p in PROMPTS:
                data={"messages":messages(p),"temperature":0.0,"max_tokens":64,"stream":True,"stream_options":{"include_usage":True},"chat_template_kwargs":{"enable_thinking":False},"return_progress":False,"timings_per_token":True,"cache_prompt":False,"seed":44}
                request=urllib.request.Request(url+"/v1/chat/completions",data=json.dumps(data).encode(),headers={"Content-Type":"application/json"})
                start=time.perf_counter(); first=None; chunks=[]; timings={}; usage={}
                with urllib.request.urlopen(request,timeout=60) as response:
                    for raw in response:
                        if not raw.startswith(b"data: "): continue
                        value=raw[6:].strip()
                        if value==b"[DONE]":break
                        packet=json.loads(value)
                        if packet.get("timings"): timings=packet["timings"]
                        if packet.get("usage"): usage=packet["usage"]
                        for choice in packet.get("choices",[]):
                            delta=choice.get("delta",{}).get("content")
                            if delta:
                                if first is None: first=time.perf_counter()
                                chunks.append(delta)
                end=time.perf_counter()
                row={"id":p["id"],"answer":"".join(chunks),"ttft_ms":round((first-start)*1000,1) if first else None,"elapsed_ms":round((end-start)*1000,1),"tokens":usage.get("completion_tokens"),"tokens_sec":timings.get("predicted_per_second"),"timings":timings}
                results.append(row)
                print(ident,row["id"],row["ttft_ms"],row["tokens_sec"],row["answer"],flush=True)
                payload={"model":ident,"repo":repo,"revision":rev,"bytes":int(size),"runner":"llama.cpp b13435 native Linux CPU","threads":int(os.environ.get("BRAIN_THREADS","2")),"rows":results}
                (SCRIPT/f"native-{ident}.json").write_text(json.dumps(payload,ensure_ascii=False,indent=2)+"\n")
        finally:
            proc.terminate(); proc.wait(timeout=10)
if __name__=="__main__":
    selections=[x for x in MODELS if not sys.argv[1:] or x[0] in sys.argv[1:]]
    with ThreadPoolExecutor(max_workers=len(selections)) as pool:
        results=[pool.submit(bench,m,4271+i) for i,m in enumerate(selections)]
        for future in results: future.result()
