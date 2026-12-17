"""Exact-corpus WER plus two latency clocks; incomplete runs cannot qualify."""
import importlib.util
import json
import math
from pathlib import Path
import statistics
import sys
sys.dont_write_bytecode = True

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('reference_wer', here.parents[2] / 'scripts/review-uk-wer.py')
wer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wer)
manifest = wer.load(here.parent / 'stt/corpus.json')
ends = wer.load(Path(sys.argv[1]))
runs = [Path(p) for p in sys.argv[2:]]
assert len(ends) == len(manifest['entries']) == 20
assert set(ends) == {row['id'] for row in manifest['entries']}

def times(rows, key):
    t = sorted(row[key]/1000 for row in rows if not row['premature'])
    if not t:
        return dict(p50=None, p95=None, maximum=None, within=0)
    return dict(p50=statistics.median(t),
                p95=t[math.ceil(.95*len(t))-1],
                maximum=t[-1],
                within=sum(row['outcome']=='ok' and not row['premature'] and 0<=row[key]<=1500 for row in rows))

def summarize(run):
    rows = run['records']
    expected = manifest['entries'][:len(rows)]
    assert len({r['id'] for r in rows}) == len(rows) <= 20
    for row, original in zip(rows, expected):
        assert original['id']==row['id'] and original['condition']==row['condition']
        ends_row = ends[row['id']]
        assert abs(ends_row['audioMs'] - row['durationMs']) < .1
        assert math.isfinite(row['tailMs'])
        row['speechEndMs'] = ends_row['voicedEndMs']
        row['elapsedFromSpeechMs'] = row['tailMs'] + row['durationMs'] - row['speechEndMs']
        row['premature'] = row.get('sentUntilMs',row['durationMs']) < row['speechEndMs']
        row['outcome'] = 'ok' if wer.tokens(row['text']) else 'no-match'
        if row['outcome']=='no-match':
            row['text']=''
    run['metrics'] = wer.score(manifest, rows) if len(rows)==20 else None
    run['premature'] = sum(r['premature'] for r in rows)
    run['afterSpeech'] = times(rows, 'elapsedFromSpeechMs') if rows else None
    run['afterWav'] = times(rows, 'tailMs') if rows else None
    run['gate'] = bool(run['metrics'] and run['metrics']['wer_percent']<=12 and run['afterSpeech']['within']>=18)
    return run

data = {p.stem.removeprefix('stt-fast-'):summarize(wer.load(p)) for p in runs}
(here/'results.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n')
def fmt(n):
    return f'{n:.2f}'.replace('.',',')
with (here/'table.md').open('w', encoding='utf-8') as out:
    print('Поріг: **WER ≤12%** і **≤1,5 с для ≥18/20** від оцінки кінця мовлення. p50 / p95 / max наведено в секундах.', file=out)
    print('',file=out)
    print('| Q4, режим | Фраз | WER, % | Від кінця мовлення p50 / p95 / max | ≤1,5 с | Ранній обрив | Від кінця WAV p50 / p95 / max | Тест пройдено |',file=out)
    print('| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |',file=out)
    for name,row in data.items():
        n=len(row['records']); s=row['afterSpeech']; w=row['afterWav']
        def trio(t): return ' / '.join(fmt(t[k]) for k in ('p50','p95','maximum')) if t and t['p50'] is not None else '—'
        accuracy=fmt(row['metrics']['wer_percent']) if row['metrics'] else '—'
        quick=f"{s['within']}/{n}" if s else '—'
        print(f"| `{name}` | {n}/20 | {accuracy} | {trio(s)} | {quick} | {row['premature']} | {trio(w)} | {'так' if row['gate'] else 'ні'} |",file=out)
