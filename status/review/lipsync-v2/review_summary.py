"""Record frozen-run comparisons. A qualifying research score never auto-publishes packs."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--root',type=Path,required=True)
p.add_argument('--work',type=Path,required=True)
a=p.parse_args()
def read(p):
    return json.loads(p.read_bytes())
def pct(n):
    return f'{100*n:.1f}%'.replace('.',',')
keys=['current','musetalk','echomimic','latentsync']
files={k:a.work/n for k,n in zip(keys,['muse-vs-current.json','muse-vs-current.json','echo-vs-current.json','latent-vs-current.json'])}
measured={}
for k in keys:
    if files[k].exists():
        measured[k]=read(files[k])['summary'][k]
b=measured['current']
assert (b['evaluated'],b['matches'],b['events'])==(20,105,240),b
note={'current':'Контроль на тому самому наборі; не плутати з 47,5% на всіх 318.',
      'musetalk':'Підвищив фонемний збіг; у крупному плані зуби й межа губ м’якші.',
      'echomimic':'Компактний локальний профіль: у крупному плані на окремих кадрах контури губ м’якші, зуби нерівномірно висвітлені.',
      'latentsync':'OpenRAIL++; дослідницький контроль, не для підміни пакетів.',
      'wav2lip':'Публічні GAN-ваги некомерційні; дозвільних HD-ваг не підтверджено. Не запускався.'}
full=[]
for k,v in measured.items():
    if v['evaluated']==20:
        assert v['events']==240,(k,v)
        if k!='current':
            full.append((v['matchRate'],k))
    elif k!='current':
        note[k]+=' Неповний прогін: оцінка лише доступних пар.'
best,k=max(full)
name={'musetalk':'MuseTalk 1.5','echomimic':'EchoMimic V1','latentsync':'LatentSync 1.5'}[k]
sizes=read(a.root/'unchanged-pack-sizes.json')
lo,hi=min(x['fullBytes'] for x in sizes),max(x['fullBytes'] for x in sizes)
if any(k in measured and measured[k]['evaluated']==20 and measured[k]['matchRate']>=.75 and
       measured[k]['mouthEdgeRms'] >= .9*b['mouthEdgeRms'] and
       measured[k]['skinTemporalHpP95'] <= 1.2*b['skinTemporalHpP95'] for k in ('musetalk','echomimic')):
    raise ValueError('A potentially eligible candidate requires independent visual and license review before this report can be finalized.')
reason = ('не досяг 75%' if best < .75 else 'не пройшов сукупний відбір за якістю та ліцензією')
decision=f'Найвищий показник серед повних прогонів: **{name}, {pct(best)} проти {pct(b["matchRate"])} у поточного HD v4**. Він {reason}. Мовлення й стани шести пакетів не змінено; нових пакетів для інтеграції немає. Поточні повні пакети займають {lo/1e6:.2f}–{hi/1e6:.2f} МБ, окремо від стартового кешу; ціль 12 МБ на повний пакет не виконано.'
decision=decision.replace(f'{lo/1e6:.2f}',f'{lo/1e6:.2f}'.replace('.',',')).replace(f'{hi/1e6:.2f}',f'{hi/1e6:.2f}'.replace('.',','))
runtime='RTX 4060 8 ГБ, Windows; генерація моделей послідовна, LSE на CPU. Результати стосуються саме перевірених налаштувань. Розміри чинних пакетів і перевірку 36 станів за SHA-256 див. у [розмірах пакетів](unchanged-pack-sizes.json).'
lses={'current':'current','musetalk':'muse-tight','echomimic':'echo','latentsync':'latent'}
cmd=[sys.executable,str(a.work/'assemble.py'),'--out',str(a.root),'--decision',decision,'--runtime-note',runtime,'--sample-file',str(a.root/'samples.json')]
for key,val in note.items(): cmd+=['--note',key+'='+val]
for key in measured:
    cmd+=['--run',key+'='+str(files[key])]
    lse=a.work/'latent-bench'/f'lse-{lses[key]}.json'
    if lse.exists(): cmd+=['--lse',key+'='+str(lse)]
subprocess.run(cmd,check=True)
subprocess.run([sys.executable,str(a.work/'report.py'),'--root',str(a.root),'--data',str(a.root/'decision.json')],check=True)
report=a.root/'README.md'
s=report.read_text(encoding='utf-8')
extra=['','## Розбивка збігів','',
       '| Модель | Міра №1 | Марко №1 | м | п | б | о | у | а |',
       '|---|---:|---:|---:|---:|---:|---:|---:|---:|']
for row in read(a.root/'decision.json')['models']:
    if not row.get('evaluated'): continue
    def cell(d,k):
        v=d.get(k,{})
        return f'{v["match"]}/{v["n"]}' if v.get('n') else '—'
    vals=[cell(row['byPortrait'],key) for key in ('mira-1','marko-1')]+[cell(row['byPhone'],key) for key in 'мпбоуa'.replace('a','а')]
    extra+=['| '+row['name']+' | '+' | '.join(vals)+' |']
detail_names=['musetalk-mouth-detail.png','musetalk-marko-mouth-detail.png','echomimic-mouth-detail.png','echomimic-marko-mouth-detail.png','latentsync-mouth-detail.png','latentsync-marko-mouth-detail.png']
extra+=['','### Крупні плани','']
extra.extend('- ['+x+']('+x+')' for x in detail_names if (a.root/x).exists())
if (a.root/'latentsync-mouth-detail.png').exists():
    extra+=['','На вибраних кадрах LatentSync межі губ і деталі зубів м’якші, ніж у поточного HD v4.']
extra+=['','[Параметри відтворення](REPRODUCE.md).','']
report.write_bytes((s+'\n'.join(extra)).encode('utf-8'))
print(json.dumps(read(a.root/'decision.json')['models'],ensure_ascii=True))
