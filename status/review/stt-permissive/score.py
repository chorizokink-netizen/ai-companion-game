"""Summarize exact-corpus browser and native diagnostics without mixing their clocks."""
import argparse
import importlib.util
import json
import math
from pathlib import Path
import statistics
import sys
sys.dont_write_bytecode = True

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('endpoints',type=Path)
p.add_argument('runs',nargs='+',type=Path)
a=p.parse_args()
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('reference_wer',here.parents[2]/'scripts/review-uk-wer.py')
wer=importlib.util.module_from_spec(spec)
spec.loader.exec_module(wer)
manifest=wer.load(here.parent/'stt/corpus.json')
ends=wer.load(a.endpoints)
assert len(ends)==len(manifest['entries'])==20
assert {r['id'] for r in manifest['entries']}==set(ends)

def stats(values):
    x=sorted(values)
    if not x:return None
    return dict(p50=statistics.median(x)/1000,p95=x[math.ceil(.95*len(x))-1]/1000,max=x[-1]/1000)

models={}
for path in a.runs:
    info=wer.load(path)
    name=path.stem
    assert name not in models
    rows=info['records']
    assert 0<=len(rows)<=20 and len({r['id'] for r in rows})==len(rows)
    is_browser='browser' in info
    for original,r in zip(manifest['entries'],rows):
        assert original['id']==r['id'] and original['condition']==r['condition']
        e=ends[r['id']]
        assert abs(e['audioMs']-r['durationMs'])<.1
        r['outcome']='ok' if wer.tokens(r['text']) else 'no-match'
        if r['outcome']=='no-match':r['text']=''
        if is_browser:
            r['speechEndMs']=e['voicedEndMs']
            r['fromSpeechMs']=r['elapsedMs']-e['voicedEndMs']
            r['premature']=e['voicedEndMs']>r['sentUntilMs']
            r['within']=r['outcome']=='ok' and not r['premature'] and 0<=r['fromSpeechMs']<=1500
    info['metrics']=wer.score(manifest,rows) if len(rows)==20 else None
    if is_browser:
        info['early']=sum(r['premature'] for r in rows)
        info['within']=sum(r['within'] for r in rows)
        info['latency']=stats([r['fromSpeechMs'] for r in rows if not r['premature']])
        info['gate']=len(rows)==20 and info['metrics']['wer_percent']<=12 and info['within']>=18
    else:
        info['latency']=stats([r['decodeMs'] for r in rows])
        info['gate']=False
    models[name]=info

def fmt(n):return f'{n:.2f}'.replace('.',',')
def trio(values):return ' / '.join(fmt(values[k]) for k in ('p50','p95','max')) if values else '—'
(here/'results.json').write_text(json.dumps(models,ensure_ascii=False,indent=2)+'\n')
lines=['# Той самий корпус: 20 фраз Павла','',
       'Поріг: **≤12% WER** і **≥18/20 до 1,5 с від кінця мовлення** у профілі WebKit iPhone 13. Часи в секундах (p50 / p95 / max).','',
       '| Модель | Режим | Фраз | WER, % | Затримка | До 1,5 с | Ранні обрізи | Розмір, МБ | Поріг |',
       '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |']
display_names={
    'nano':'Vosk UK v3 nano', 'small':'Vosk UK v3 small',
    'native-big':'Vosk UK v3 big', 'native-lgraph':'Vosk UK v3 lgraph',
    'parakeet':'Parakeet Ultra int8','parakeet-window':'Parakeet Ultra int8, вікна',
    'parakeet-q4-window':'Parakeet Ultra q4, вікна',
    'omni':'Omnilingual CTC 300M v2 int8',
    'citrinet':'Citrinet-512 UK int8','fastconformer':'FastConformer UK FP32',
    'geode':'Whisper Turbo UK / Geode int8',
    'xlsr':'Wav2Vec2 XLSR-53 UK int8','xlsr-window':'Wav2Vec2 XLSR-53 UK int8, вікна',
    'redux':'Parakeet Redux w2a8','redux-window':'Parakeet Redux w2a8, вікна',
}
for name,r in models.items():
    n=len(r['records']); m=r['metrics']; is_browser='browser' in r
    w=fmt(m['wer_percent']) if m else '—'
    hit=f"{r['within']}/{n}" if is_browser else '—'
    mode='WebKit, потік' if is_browser and ('streaming' in r['engine'] or r['engine'].startswith('vosk-')) else 'WebKit, повний фінал' if is_browser else 'нативний CPU, лише декодування'
    early=r['early'] if is_browser else '—'
    gate='так' if r['gate'] else 'ні' if is_browser else 'н/з'
    label=display_names.get(r['variant'],r['variant'])
    lines.append(f"| {label} | {mode} | {n}/20 | {w} | {trio(r['latency'])} | {hit} | {early} | {fmt(r['modelBytes']/1e6)} | {gate} |")
(here/'table.md').write_text('\n'.join(lines)+'\n')
