"""Fetch pinned public artifacts, never audio or personal data, and verify exact size and HF LFS SHA-256."""
import concurrent.futures, hashlib, json, os, subprocess, sys, time, urllib.request
from pathlib import Path
models=json.loads(Path(__file__).with_name('models.json').read_text())
configs=('config.json','preprocessor_config.json','tokenizer.json','tokenizer_config.json','generation_config.json')
sherpa={'geode':['turbo-encoder.int8.onnx','turbo-decoder.int8.onnx','turbo-tokens.txt'],
        'citrinet':['model.int8.onnx','tokens.txt'], 'fastconformer':['model.onnx','tokens.txt'], 'zipfa':['model.int8.onnx','tokens.txt']}
root=Path(sys.argv[1]).resolve(); ids=sys.argv[2:] or list(models)
def get(spec):
 name, details, entry=spec; path=entry['rfilename']
 target=root/name/path; target.parent.mkdir(parents=True,exist_ok=True)
 sz=entry.get('size')
 def valid(p):
  if not p.is_file() or (sz is not None and p.stat().st_size!=sz): return False
  sha=(entry.get('lfs') or {}).get('sha256')
  if not sha:return True
  with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()==sha
 if not valid(target):
  temp=target.with_name(target.name+'.part')
  for try_ in range(3):
   url=f"https://huggingface.co/{details['repo']}/resolve/{details['revision']}/{path}?download=true&verify={int(time.time())}"
   rc=subprocess.call(['curl','-fsSL','--max-time','500','--retry','2','--retry-delay','2',url,'-o',str(temp)])
   if rc==0 and valid(temp):
    temp.replace(target);break
  else:raise RuntimeError('download not verified: '+str(target))
 print(name,path,target.stat().st_size,flush=True)
files=[]
for name in ids:
 d=models[name]
 with urllib.request.urlopen(f"https://huggingface.co/api/models/{d['repo']}/revision/{d['revision']}?blobs=true",timeout=30) as f:meta=json.load(f)
 assert meta['sha']==d['revision']
 e={a['rfilename']:a for a in meta['siblings']}
 if name in sherpa:paths=sherpa[name]
 else:
  paths=list(configs)
  for variant in d['variants']:
   suffix={'q4':'_q4','q8':'_quantized'}[variant]
   paths.extend(f'onnx/{stem}{suffix}.onnx' for stem in ('encoder_model','decoder_model_merged'))
 files.extend((name,d,e[p]) for p in paths if p in e)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(get,files))
