"""Generate a reproducible summary; incomplete runs have no corpus WER."""
import argparse, csv, importlib.util, json, statistics, math, sys
from pathlib import Path
sys.dont_write_bytecode=True
here=Path(__file__).resolve().parent
repo=here.parents[2]
spec=importlib.util.spec_from_file_location('pavel_wer',repo/'scripts/review-uk-wer.py')
wer=importlib.util.module_from_spec(spec);spec.loader.exec_module(wer)
p=argparse.ArgumentParser()
p.add_argument('work', type=Path)
p.add_argument('output', type=Path)
a=p.parse_args()
pavel=wer.load(here.parent/'stt/corpus.json')
fixture=wer.load(a.work/'fixture/corpus.json')
keys=('id','text','testWavSha256','sha256','condition')
assert len(pavel['entries'])==len(fixture['entries'])==20
for original,new in zip(pavel['entries'],fixture['entries']):
    assert all(original[k]==new[k] for k in keys),original['id']
files=['config.json','preprocessor_config.json','tokenizer.json','tokenizer_config.json','generation_config.json']

def bytes_for(model,dtype):
    if model=='tinyasr':
        return sum((a.work/'tiny-assets'/f).stat().st_size for f in ('en-ru-uk.tzf','silero_vad.onnx','tinyasr.wasm'))
    loc=a.work/'models'/model
    if model in ('geode','citrinet','fastconformer','zipfa'):
        return sum(f.stat().st_size for f in loc.iterdir() if f.suffix in ('.onnx','.txt'))
    q={'q4':'_q4','q8':'_quantized'}[dtype]
    selected=list(files)+[f'onnx/{n}{q}.onnx' for n in ('encoder_model','decoder_model_merged')]
    return sum((loc/f).stat().st_size for f in selected if (loc/f).is_file())

def aggregate(d):
    rows=d['records']; n=len(rows)
    assert n<=20 and len({r['id'] for r in rows})==n
    w=wer.score(pavel,rows) if n==20 else None
    d['metrics']=w
    t=sorted(r['durationMs']/1000 for r in rows)
    d['times']=None if not t else dict(p50=round(statistics.median(t),3),p95=round(t[math.ceil(.95*n)-1],3),
                                     max=round(max(t),3),under=sum(x<=1.5 for x in t))
    d['assetBytes']=bytes_for(d['model'],d['dtype'])
    return d

group={}
for f in sorted((a.work/'results').glob('*.json')):
    d=aggregate(wer.load(f))
    group[f.stem]=d
a.output.mkdir(exist_ok=True,parents=True)
(a.output/'results.json').write_text(json.dumps(group,ensure_ascii=False,indent=2)+'\n')
def fmt(x):
    return '—' if x is None else f'{x:.2f}'.replace('.',',')
with (a.output/'table.md').open('w',encoding='utf-8') as out:
    print('| Модель / рушій | Успішних вимірів | WER 20 | p50 / p95 / max, с | ≤1,5 с | Активи, МБ |',file=out)
    print('| --- | ---: | ---: | ---: | ---: | ---: |',file=out)
    for name,d in group.items():
        w,t=d['metrics'],d['times']
        n=len(d['records'])
        quick='—' if not t else f"{t['under']}/{n}"
        dt='—' if not t else ' / '.join(fmt(t[k]) for k in ('p50','p95','max'))
        print(f"| `{name}` | {n}/20 | {fmt(w['wer_percent'] if w else None)} | {dt} | {quick} | {fmt(d['assetBytes']/1000000)} |",file=out)
