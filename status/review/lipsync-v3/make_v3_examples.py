"""Make six matched full-frame examples and one review sheet from the measured candidate."""
import argparse, shutil, subprocess, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import load,sha
from evaluate import write
p=argparse.ArgumentParser(description=__doc__)
for k in ('work','repo','landmarker','out'): p.add_argument('--'+k,type=Path,required=True)
p.add_argument('--candidate')
a=p.parse_args()
w=a.work
all0=load(w/'tune-all-scores.json')
hold=load(w/'tune-hold-scores.json')['summary']
grid={g['label']:g for g in load(w/'tune-grid.json')}
qualified=[(k,v) for k,v in all0['summary'].items() if k in grid and v['evaluated']==20 and hold.get(k,{}).get('evaluated')==10]
assert qualified
best=(a.candidate or max(qualified,key=lambda q:(q[1]['matchRate'],q[1]['mouthEdgeRms'],-q[1]['skinTemporalHpP95']))[0])
raw=w/'tune-hold'/best
for item in all0['clips']:
    if item['model']==best and not item.get('error'):
        p0=raw/item['portraitId']/item['file']
        if sha(p0)!=item['artifactSha256']: raise ValueError(f'Candidate changed after scoring {p0.name}')
out=w/'six-v3-samples'
profile=w/'six-v3-config.json';write(profile,[{**grid[best],'label':None}])
runner=[sys.executable,'-u',str(w/'musetalk_tune.py'),'--repo',str(a.repo),'--musetalk',str(w/'MuseTalk'),
      '--weights',str(w/'models'),'--deps',str(w/'muse-deps'),'--landmarker',str(a.landmarker),'--batch','6']
subprocess.run(runner+['--out',str(out),'--grid',str(profile),'--all','--ids','intro-day'],check=True)
for person in ('mira-1','marko-1'):
    shutil.copyfile(raw/person/'say-intro-day.mp4',out/person/'say-intro-day.mp4')
shared=['--repo',str(a.repo),'--landmarker',str(a.landmarker)]
subprocess.run([sys.executable,'-u',str(w/'compare_v3.py'),*shared,'--out',str(a.out/'clips'),'--all-portraits',
                '--candidate',f'MuseTalk tuned={out}','--ids','intro-day','--cpu'],check=True)
subprocess.run([sys.executable,'-u',str(w/'sheet_v3.py'),*shared,'--out',str(a.out),'--input',str(raw)],check=True)
write(a.out/'examples-selection.json',{'candidate':best,'calibrationShortlist':load(w/'shortlist-grid.json'),
      'rule':'Rank the preregistered shortlist by measured 20-clip phoneme agreement for the review, not guaranteed performance outside this corpus.'})
print('SAMPLES_READY',best,flush=True)
