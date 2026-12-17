"""Exact-corpus XLSR ONNX Runtime CPU diagnostic; not an iPhone measurement."""
import argparse
import hashlib
import json
from pathlib import Path
import time
import wave
import numpy as np
import onnxruntime as ort

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('fixture',type=Path)
p.add_argument('model',type=Path)
p.add_argument('output',type=Path)
a=p.parse_args()
here=Path(__file__).resolve().parent
entries=json.loads((here.parent/'stt/corpus.json').read_text())['entries']
assert len(entries)==20
model=a.model/'model_int8.onnx'
vocab=json.loads((a.model/'vocab.json').read_text())
labels={v:k for k,v in vocab.items()}
blank=vocab['[PAD]']
started=time.perf_counter()
opts=ort.SessionOptions()
opts.intra_op_num_threads=4
engine=ort.InferenceSession(str(model),opts,providers=['CPUExecutionProvider'])
keys=[x.name for x in engine.get_inputs()]
report=dict(engine='XLSR ONNX Runtime native CPU',variant='xlsr',library=ort.__version__,
            warmupMs=(time.perf_counter()-started)*1000,
            modelBytes=model.stat().st_size+(a.model/'vocab.json').stat().st_size,records=[])
for row in entries:
    path=a.fixture/row['wav']
    assert hashlib.sha256(path.read_bytes()).hexdigest()==row['testWavSha256']
    with wave.open(str(path),'rb') as w:
        assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(16000,2,1)
        x=np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype('float32')/32768
    started=time.perf_counter()
    x=(x-x.mean())/np.sqrt(x.var()+1e-7)
    feed={'input_values':x[None,:]}
    if 'attention_mask' in keys:feed['attention_mask']=np.ones((1,len(x)),dtype=np.int64)
    logits=engine.run(None,feed)[0][0]
    ids=np.argmax(logits,axis=-1)
    previous=blank
    chars=[]
    for i in ids:
        token=labels.get(i,'')
        if i!=blank and i!=previous and not token.startswith(('<','[')):chars.append(' ' if token=='|' else token)
        previous=i
    record=dict(id=row['id'],condition=row['condition'],text=''.join(chars).strip(),
                durationMs=len(x)/16,decodeMs=(time.perf_counter()-started)*1000)
    report['records'].append(record)
    stage=a.output.with_suffix('.tmp')
    stage.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    stage.replace(a.output)
    print(json.dumps(record,ensure_ascii=False),flush=True)
