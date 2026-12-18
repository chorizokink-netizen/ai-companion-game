"""Attach a reproducible Ukrainian report once all 20 exact pairs finish."""
import argparse, csv, json, shutil
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--out',type=Path,required=True)
p.add_argument('--review',type=Path)
a=p.parse_args()
o=a.out
q=json.loads((o/'scores.json').read_bytes())['summary']
assert all(x['events']==240 and x['evaluated']==20 for x in q.values())
labels={
'v4':'V4 оригінал, без перекодування','muse':'MuseTalk tight, оригінал (попередня база v2)',
'v3':'MuseTalk tuned +120 мс, оригінал V3','v4-lo':'V4, контрольне кодування',
'muse-lo':'MuseTalk tight, контрольне кодування','v3-lo':'V3 tuned, контрольне кодування',
'v4-sharp-lo':'V4, маска зубів перед контрольним кодуванням',
'muse-sharp-lo':'MuseTalk tight, маска перед контрольним кодуванням',
'v3-sharp-lo':'V3 tuned, маска перед контрольним кодуванням',
'v4-hi':'V4, кодування з вищим бітрейтом',
'v4-sharp-hi':'V4, маска перед кодуванням з вищим бітрейтом',
'v4-post-lo':'V4, маска після декодування контрольного H.264',
'v4-post-hi':'V4, маска після декодування H.264 з вищим бітрейтом',
'v3-post-lo':'V3 tuned, маска після декодування контрольного H.264',
}
def dec(x,d=3): return f'{x:.{d}f}'.replace('.',',') if x is not None else '—'
t=[]
for k,v in q.items():
    b=round(v['videoBps']/1000) if v['videoBps'] is not None and '-post-' not in k else '—'
    t.append(f"| {labels[k]} | {v['matched']}/240 ({dec(v['matched']/2.4,2)}%) | {dec(v['toothEdgeRms'])} ({v['toothFrames']}) | {dec(v['toothFlickerP95'])} ({v['toothFramePairs']}) | {b} |")
f=lambda k:q[k]['matched']
pct=lambda k:dec(f(k)/2.4,2)+'%'
rgb=lambda k:q[k]['commonRgbMatched']
assert all(rgb(k) is not None for k in ('v4-lo','v4-hi','v3-lo','v4-post-lo','v4-post-hi','v3-post-lo'))
spec=f"""# Ліпсинк: контроль кодування й різкості зубів на CPU

Ті самі **20 реплік, 240 зафіксованих подій MFA**, 720×1280, сталі 25 кадрів/с; точні SHA‑256 трьох вихідних наборів звірено з попереднім Windows-аудитом. Розрізняються початковий MuseTalk tight зі звіту v2, дотюнований V3 `lead-p120` і старі V4-відео з пакета. V3: tight, зсув лише кондиціонування +120 мс, bbox shift 0, crop 1, tight mask, localDetail 0. Всі нові рядки виміряні на CPU з побайтово незмінним AAC та часовими мітками.

| Варіант | Фонемні збіги | RMS країв у масці зубів (кадри) | P95 зміни високих частот між кадрами (пари) | Медіана відеобітрейту, кбіт/с |
|---|---:|---:|---:|---:|
{chr(10).join(t)}

Контроль: CPU libx264, ultrafast, baseline, CRF 18, обмеження 810 кбіт/с; вища якість: CRF 14, обмеження 3000 кбіт/с. Бітрейт у таблиці — виміряна медіана по кліпах, а не заданий максимум.

Для V4 оригінал → кодування без різкості: **{f('v4')} → {f('v4-lo')}**; додавання різкості перед тим самим кодуванням: **{f('v4-lo')} → {f('v4-sharp-lo')}**. Вищий бітрейт без фільтра: **{f('v4-hi')}**, з фільтром перед кодуванням: **{f('v4-sharp-hi')}**. Маска після декодування дає **{f('v4-post-lo')}** у звичайній якості й **{f('v4-post-hi')}** у вищій. Для tuned V3 контроль, фільтр до та після кодування: **{f('v3-lo')}/{f('v3-sharp-lo')}/{f('v3-post-lo')}**. Зміни оцінок є виміром чутливості геометричного детектора, а не доказом зміни звуку.

Єдиний RGB-зменшувач перед MediaPipe для постдекодерної перевірки (240 подій): V4 звичайний **{rgb('v4-lo')} → {rgb('v4-post-lo')}**, V4 вищої якості **{rgb('v4-hi')} → {rgb('v4-post-hi')}**, V3 **{rgb('v3-lo')} → {rgb('v3-post-lo')}**. Так усунено різницю між YUV- та RGB-масштабуванням декодера.

Маску вимірювання фіксовано за оригінальним відео кожного набору і застосовано до всіх його варіантів. Контраст і часова метрика оцінюють світлі малонасичені пікселі всередині контуру губ; це наближення, не гарантована сегментація зубів. Часова метрика включає природний рух губ і зубів, не дорівнює людській оцінці мерехтіння. Контраст не доводить появи нових деталей.

Постдекодерний тест застосовує CPU-фільтр безпосередньо до RGB, розкодованого із фінального H.264. Файли з цими RGB — **діагностичні lossless-копії**, усі кадри звірено побайтно, не формат пакета і не реалізація відтворення в застосунку. V4 не є фінальним варіантом; пакети та стани не змінено.

[Покліпові виміри](scores.csv), [метрики JSON](scores.json), [підтвердження кодування і SHA‑256](encoding.json).
"""
review=a.review or o
review.mkdir(parents=True,exist_ok=True)
if review.resolve()!=o.resolve():
    for name in ('scores.json','scores.csv','encoding.json'):
        shutil.copyfile(o/name,review/name)
(review/'README.md').write_bytes(spec.encode('utf-8'))
for name in ('codec_study_encode.py','codec_study_score.py','codec_study_report.py','teeth_unsharp.py'):
    shutil.copyfile(Path(__file__).with_name(name),review/name)
print('REPORT_READY',str(review/'README.md'),flush=True)
