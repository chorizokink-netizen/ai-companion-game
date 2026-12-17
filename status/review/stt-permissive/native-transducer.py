"""Exact-corpus CPU screening, not an iPhone benchmark."""
import argparse
import hashlib
import json
from pathlib import Path
import time
import wave
import numpy as np
import sherpa_onnx

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('fixture', type=Path)
p.add_argument('model', type=Path)
p.add_argument('output', type=Path)
p.add_argument('--threads', type=int, default=4)
a = p.parse_args()
here = Path(__file__).resolve().parent
entries = json.loads((here.parent/'stt/corpus.json').read_text())['entries']
assert len(entries)==20
assets = dict(encoder='encoder.int8.onnx', decoder='decoder.int8.onnx',
              joiner='joiner.int8.onnx', tokens='tokens.txt')
now = time.perf_counter()
app = sherpa_onnx.OfflineRecognizer.from_transducer(
    **{k:str(a.model/v) for k,v in assets.items()}, num_threads=a.threads,
    sample_rate=16000, feature_dim=128, decoding_method='greedy_search',
    model_type='nemo_transducer')
result = dict(engine='sherpa-onnx native CPU', variant=a.model.name,
              library=sherpa_onnx.__version__, threads=a.threads,
              warmupMs=(time.perf_counter()-now)*1000, records=[],
              modelBytes=sum((a.model/v).stat().st_size for v in assets.values()))
for row in entries:
    path=a.fixture/row['wav']
    assert hashlib.sha256(path.read_bytes()).hexdigest()==row['testWavSha256']
    with wave.open(str(path),'rb') as wav:
        assert (wav.getframerate(),wav.getsampwidth(),wav.getnchannels())==(16000,2,1)
        pcm=np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2').astype(np.float32)/32768
    start=time.perf_counter()
    stream=app.create_stream()
    stream.accept_waveform(16000,pcm)
    app.decode_stream(stream)
    record=dict(id=row['id'],condition=row['condition'],text=stream.result.text,
                durationMs=len(pcm)/16,decodeMs=(time.perf_counter()-start)*1000)
    result['records'].append(record)
    stage=a.output.with_suffix('.tmp')
    stage.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    stage.replace(a.output)
    print(json.dumps(record,ensure_ascii=False),flush=True)
