"""Measure standalone native sherpa-onnx inference against the exact shared fixture."""
from pathlib import Path
import argparse, json, statistics, time, wave
import numpy as np
import sherpa_onnx

p=argparse.ArgumentParser()
p.add_argument('work', type=Path)
p.add_argument('model', choices=['citrinet','geode','fastconformer','zipfa'])
p.add_argument('output', type=Path)
args=p.parse_args()
root=args.work
d=root/'models'/args.model
opts=dict(num_threads=4, sample_rate=16000, feature_dim=80, provider='cpu', debug=False)
start=time.monotonic()
if args.model=='zipfa':
    r=sherpa_onnx.OfflineRecognizer.from_zipformer_ctc(model=str(d/'model.int8.onnx'),tokens=str(d/'tokens.txt'),**opts)
elif args.model in ('citrinet','fastconformer'):
    r=sherpa_onnx.OfflineRecognizer.from_nemo_ctc(model=str(d/('model.int8.onnx' if args.model=='citrinet' else 'model.onnx')),tokens=str(d/'tokens.txt'),**opts)
else:
    r=sherpa_onnx.OfflineRecognizer.from_whisper(encoder=str(d/'turbo-encoder.int8.onnx'),decoder=str(d/'turbo-decoder.int8.onnx'),tokens=str(d/'turbo-tokens.txt'),language='uk',task='transcribe',**{k:v for k,v in opts.items() if k not in ("sample_rate","feature_dim")})
load=(time.monotonic()-start)*1000

def decode(a):
    s=r.create_stream()
    s.accept_waveform(16000,a)
    r.decode_stream(s)
    return s.result.text.strip()

start=time.monotonic()
decode(np.zeros(16000,dtype=np.float32))
warm=(time.monotonic()-start)*1000
records=[]
result=dict(model=args.model,device='cpu',dtype='fp32' if args.model=='fastconformer' else 'q8',mode='sherpa-native',loadMs=load,warmMs=warm,records=records)
for e in json.loads((root/'fixture/corpus.json').read_text())['entries']:
    with wave.open(str(root/'fixture'/e['wav'])) as f:
        assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,16000)
        pcm=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(np.float32)/32768
    t=time.monotonic(); text=decode(pcm); elapsed=(time.monotonic()-t)*1000
    row=dict(id=e['id'],condition=e['condition'],text=text,durationMs=elapsed,outcome='ok' if text else 'no-match')
    records.append(row)
    print(json.dumps(row,ensure_ascii=False),flush=True)
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
