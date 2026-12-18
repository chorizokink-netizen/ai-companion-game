"""Verify all full-coverage proof and attach compact package findings to the review."""
import argparse, csv, json, shutil
from pathlib import Path
from corpus import load, select, sha
from evaluate import write
p=argparse.ArgumentParser(description=__doc__)
for k in ('work','repo','out'): p.add_argument('--'+k,type=Path,required=True)
a=p.parse_args()
w,r,o=a.work,a.repo,a.out
root=w/'speech-v3-packed'
orig=r/'public/neural-packs/v4'
raw=w/'speech-v3-full'
old=select(r,True)
rawrows=load(raw/'render.json')
assert len(old)==len(rawrows)==318 and all(x['audioExact'] for x in rawrows)
full=load(w/'tune-full-packed-scores.json')
cur=full['summary']['current']
new=full['summary']['v3-packed']
assert cur['expected']==new['expected']==cur['evaluated']==new['evaluated']==318
assert cur['events']==new['events'] and cur['events']>0
data=load(root/'packing.json')
assert len(data)==6
size_by={x['portrait']:x['bytes'] for x in data}
scored={(q['portraitId'],q['file']):q for q in full['clips'] if q['model']=='v3-packed'}
for person,sz in size_by.items():
    md=root/person/'manifest.json'
    newm,oldm=load(md),load(orig/person/'manifest.json')
    assert set(newm['assets'])==set(oldm['assets']) and len(newm['assets'])==6
    assert {q['id'] for q in newm['phrases']}=={q['id'] for q in oldm['phrases']} and len(newm['phrases'])==53
    measured=md.stat().st_size
    for row in [*newm['assets'].values(),*newm['phrases']]:
        f=md.parent/row['file']
        assert sha(f)==row['sha256'] and f.stat().st_size==row['bytes']
        measured+=row['bytes']
    for k,row in newm['assets'].items():
        assert row==oldm['assets'][k] and sha(orig/person/row['file'])==row['sha256']
    for row in newm['phrases']:
        q=scored[person,row['file']]
        assert not q.get('error') and q['artifactSha256']==row['sha256']
    assert measured==sz and sz<=12000000
write(o/'full-package-summary.json',{'packs':data,'score':full['summary'],'untouchedStates':36})
shutil.copyfile(w/'tune-full-packed-scores.csv',o/'full-package-clips.csv')
alltext=(o/'README.md').read_text(encoding='utf-8')
def counts(q): return f"{q['matches']}/{q['events']} ({100*q['matchRate']:.1f}%)".replace('.',',')
rows=[]
for person,sz in sorted(size_by.items()):
    x,y=cur['byPortrait'][person],new['byPortrait'][person]
    rows.append(f"| {person} | {sz:,} | {x['match']}/{x['n']} | {y['match']}/{y['n']} |".replace(',',' '))
block=f"""
## Перевірка повних пакетів

Варіант зі зразків прогнали на всіх **318 мовних кліпах** і повторно оцінили після стиснення. Поточний V4: **{counts(cur)}**; MuseTalk після стиснення: **{counts(new)}**. Кожен пакет містить 53 мовні кліпи, 6 станів і маніфест; усі 36 станів і AAC перевірено на побайтову незмінність.

| Портрет | Повний розмір, байти | V4, фонеми | MuseTalk, фонеми |
|---|---:|---:|---:|
{chr(10).join(rows)}

[Розміри й оцінки](full-package-summary.json) · [Результати покліпово](full-package-clips.csv)
"""
(o/'README.md').write_bytes((alltext.split('\n## Перевірка повних пакетів\n')[0].rstrip()+'\n'+block).encode('utf-8'))
print(json.dumps({'current':cur['matches'],'tuned':new['matches'],'events':new['events'],'sizeBy':size_by},ensure_ascii=True))
