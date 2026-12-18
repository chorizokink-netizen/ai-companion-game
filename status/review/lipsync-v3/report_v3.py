"""Generate and validate the isolated V3 review bundle."""
import argparse, csv, json, shutil, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import load,select,sha
from evaluate import write
p=argparse.ArgumentParser(description=__doc__)
for k in ('work','repo','out'): p.add_argument('--'+k,type=Path,required=True)
p.add_argument('--candidate',required=True)
p.add_argument('--gfp-observation',required=True)
p.add_argument('--visual-observation',required=True)
a=p.parse_args()
w,o=a.work,a.out
cal,hold,all0=[load(w/f'tune-{n}-scores.json') for n in ('cal','hold','all')]
k=a.candidate
r=all0['summary'][k]; held=hold['summary'][k]; v2=all0['summary']['v2']; v4=all0['summary']['current']
assert (r['evaluated'],r['events'],held['evaluated'],held['events'])==(20,240,10,134)
assert v2['matches']==149 and v4['matches']==105
def pct(x):
    return f'{100*x:.1f}%'.replace('.',',')
def num(x,d=2):
    return f'{x:.{d}f}'.replace('.',',')
def counts(r):
    return f'{r["matches"]}/{r["events"]} ({pct(r["matchRate"])})'
def v(label,candidate):
    h=hold['summary'].get(label)
    x=all0['summary'].get(label)
    return (f"| {label} | {counts(candidate)} | {counts(h) if h else '—'} | "
            f"{counts(x) if x else '—'} | {(num(x['mouthEdgeRms']) if x else num(candidate['mouthEdgeRms']))} | "
            f"{(num(x['skinTemporalHpP95'],3) if x else num(candidate['skinTemporalHpP95'],3))} |")
table='\n'.join(v(label,candidate) for label,candidate in cal['summary'].items())
guide=load(w/'tune-grid.json')
profile=next(q for q in guide if q['label']==k)
clipdir=o/'clips'
clips=sorted(clipdir.glob('*.mp4'))
assert len(clips)==6
assert (o/'mouth-crops-10x4.png').stat().st_size>10000
assert len(load(o/'mouth-crops-index.json'))==10
sys.path.insert(0,str(a.repo/'tools'))
import render_neural_pack_hd as hd
for clip in clips:
    person=clip.name.split('-intro-day')[0]
    old=a.repo/'public/neural-packs/v4'/person/'say-intro-day.mp4'
    assert hd.packets(clip)==hd.packets(old)
    with hd.av.open(str(clip)) as f,hd.av.open(str(old)) as b:
        v=f.streams.video[0]
        assert (v.codec_context.width,v.codec_context.height,float(v.average_rate))==(720,1280,25)
        assert sum(1 for _ in f.decode(video=0))==sum(1 for _ in b.decode(video=0))
rate=load(w/'rate-worst-complete/packing.json')[0]
release=bool((w/'v3-approved-pack.json').exists())
if release:
    package=load(w/'v3-approved-pack.json')
    assert all(x['bytes']<=12000000 and x['speechClips']==53 for x in package) and len(package)==6
    rollout='Оновлено всі 318 мовних кліпів у шести повних пакетах; 36 станів і AAC збережено.'
else:
    rollout='Офлайн-пакети не замінено; 318 мовних кліпів і 36 станів у грі залишено без змін.'
clips_text='\n'.join(f'- [{x.stem}](clips/{x.name})' for x in clips)
s=f'''# Тюнінг MuseTalk 1.5

Найкращий перевірений варіант для огляду: **{k}, {counts(r)} на 20 репліках; {counts(held)} на окремих 10**. Поточний HD v4: {counts(v4)}; MuseTalk із попереднього звіту: {counts(v2)}. {rollout}

## Ті самі репліки й звук

Перші 10 контрольних реплік (два портрети) використано для калібрування, інші 10 залишено для перевірки. MFA взято зі старого аудиту; знаменник зафіксовано на поточних V4-файлах і порівняно у вікні ±40 мс. Лише вхідний індекс аудіо для MuseTalk зсувався на 40, 80 або 120 мс у кожний бік; часові мітки й байти AAC у готових кліпах не зсувалися. На виході 720×1280 / 25 кадрів/с; площу вхідного кропу обличчя та його вертикальну позицію варіювали, тому рот займає більше пікселів у штатному 256×256 вході MuseTalk, без апскейлу всього кадру. Підмішування тільки в м'якій масці рота; перевірено і вузьке ядро, і ширший профіль.

| Варіант | Калібрування | Holdout | Разом | Різкість зони губ ↑ | Несталість шкіри ↓ |
|---|---:|---:|---:|---:|---:|
{table}

Різкість — медіана RMS країв у вирівняній зоні рота; несталість — P95 покадрової різниці високих частот шкіри. За неповним прогоном візуальні індикатори наведено лише для калібрування. Це допоміжні показники, а не підтвердження чітких зубів за форму кожної фонеми. Порогове рішення спирається на ≥70% та окремий перегляд обличчя/мерехтіння, а не на підгонку часів MFA. {a.visual_observation}

Фіксовані параметри кандидата: `{json.dumps(profile,ensure_ascii=False,separators=(',',':'))}`. [Таблиця по кліпах](per-clip.csv), [розбиття калібрування](calibration.json), [holdout](holdout.json), [загальний прогін](paired.json).

[GFPGAN v1.4](https://github.com/TencentARC/GFPGAN/tree/7552a7791caad982045a7bbe5634bbf1cd5c8679), [Apache-2.0](https://github.com/TencentARC/GFPGAN/blob/7552a7791caad982045a7bbe5634bbf1cd5c8679/LICENSE), тільки обмежений високочастотний залишок у зоні рота; решта обличчя не потрапляє у відеовихід. {a.gfp_observation} CodeFormer не використовувався. Ваги не публікуються, [застереження авторів MuseTalk щодо HDTF](https://github.com/TMElyralab/MuseTalk#commercial-use-faq) зберігається.

## Пакети й матеріали

Проба стиснення найважчого на старті дослідження пакета Marko №3: **{rate['bytes']:,} байтів** з 53 мовними кліпами чинного V4, шістьма незмінними станами, збереженим AAC, H.264 720×1280 та маніфестом. Це тест місткості, не заміна новим пакетом і не доказ виконання критерію на всіх портретах.

[Аркуш крупних планів: 10 реплік × 4 парні кадри](mouth-crops-10x4.png) · [часи кадрів і SHA-256](mouth-crops-index.json)

{clips_text}

Ролики мають спільний оригінальний звук, ліворуч HD v4, праворуч тюнінг. Кожен портрет наведено в одному ролику. Контрольні ролики не є встановленими кліпами гри.
'''
(o/'README.md').write_bytes(s.encode('utf-8'))
for name,source in (('calibration.json',w/'tune-cal-scores.json'),('holdout.json',w/'tune-hold-scores.json'),
                    ('paired.json',w/'tune-all-scores.json'),('per-clip.csv',w/'tune-all-scores.csv'),
                    ('rate-probe.json',w/'rate-worst-complete/packing.json')):
    shutil.copyfile(source,o/name)
for name in ('musetalk_tune.py','make_musetalk_tune.py','offset_scout.py','evaluate_v3.py','holdout_v3.py',
             'pack_v3.py','sheet_v3.py','compare_v3.py','gfp_mouth.py','tune-grid.json','offset-scout.json','report_v3.py'):
    shutil.copyfile(w/name,o/name)
print(json.dumps({'candidate':k,'all':r['matches'],'hold':held['matches'],'events':r['events'],
                  'holdEvents':held['events'],'edge':r['mouthEdgeRms'],'flicker':r['skinTemporalHpP95'],
                  'full-v4-pack-probe':rate['bytes'],'verifiedReels':len(clips),'released':release},ensure_ascii=True))
