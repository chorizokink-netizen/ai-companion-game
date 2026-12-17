"""Vosk CPU accuracy reference for large archives that did not start in WebKit."""
import argparse
import hashlib
import json
from pathlib import Path
import time
import wave
from vosk import Model, KaldiRecognizer, SetLogLevel

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('fixture',type=Path)
p.add_argument('model',type=Path)
p.add_argument('output',type=Path)
p.add_argument('--archive',type=Path,required=True)
a=p.parse_args()
here=Path(__file__).resolve().parent
entries=json.loads((here.parent/'stt/corpus.json').read_text())['entries']
assert len(entries)==20
SetLogLevel(-1)
started=time.perf_counter()
model=Model(str(a.model))
report=dict(engine='Vosk 0.3.45 native CPU, chunk decode compute only',
            variant=a.output.stem, warmupMs=(time.perf_counter()-started)*1000,
            modelBytes=a.archive.stat().st_size, records=[])
for row in entries:
    path=a.fixture/row['wav']
    assert hashlib.sha256(path.read_bytes()).hexdigest()==row['testWavSha256']
    with wave.open(str(path),'rb') as w:
        assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(16000,2,1)
        pcm=w.readframes(w.getnframes())
    rec=KaldiRecognizer(model,16000)
    start=time.perf_counter()
    parts=[]
    for i in range(0,len(pcm),5120):
        if rec.AcceptWaveform(pcm[i:i+5120]):parts.append(json.loads(rec.Result())['text'])
    parts.append(json.loads(rec.FinalResult())['text'])
    record=dict(id=row['id'],condition=row['condition'],
                text=' '.join(s for s in parts if s),durationMs=len(pcm)/32,
                decodeMs=(time.perf_counter()-start)*1000)
    report['records'].append(record)
    stage=a.output.with_suffix('.tmp')
    stage.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    stage.replace(a.output)
    print(json.dumps(record,ensure_ascii=False),flush=True)
