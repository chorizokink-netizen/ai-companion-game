"""Shortlist on calibration only, then render and score a frozen disjoint holdout."""
import argparse, json, shutil, subprocess, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import select,load
from evaluate import write
p=argparse.ArgumentParser(description=__doc__)
for k in ('repo','landmarker','work'): p.add_argument('--'+k,type=Path,required=True)
a=p.parse_args()
w=a.work
runs=load(w/'tune-cal-scores.json')['summary']
grid={g['label']:g for g in load(w/'tune-grid.json')}
baseline=runs['current']
good=[(k,v) for k,v in runs.items() if k in grid and v['evaluated']==10 and v['events']==106]
assert good and baseline['events']==106
rank=sorted(good,key=lambda r:(r[1]['matchRate'],r[1]['mouthEdgeRms'],-r[1]['skinTemporalHpP95']),reverse=True)
quality=sorted(good,key=lambda r:(r[1]['mouthEdgeRms'],r[1]['matchRate']),reverse=True)
shift=next((k for k,_ in rank if k.startswith('lead-')),None)
crop=next((k for k,_ in rank if not k.startswith('lead-')),None)
choice=list(dict.fromkeys(k for k in (rank[0][0],crop,quality[0][0],shift) if k))[:3]
assert len(choice)>=2
print('CALIBRATION_LIST',[(k,v['matches'],v['events'],v['mouthEdgeRms'],v['skinTemporalHpP95']) for k,v in rank],flush=True)
print('SHORTLIST',choice,flush=True)
short=w/'shortlist-grid.json';write(short,[grid[k] for k in choice])
hold=[r['id'] for r in select(a.repo) if r['id'] not in ('intro-day','sorry')
      and not r['id'].endswith(('general-01','goodbye-01','sadness-01'))]
args=[sys.executable,'-u',str(w/'musetalk_tune.py'),'--repo',str(a.repo),'--musetalk',str(w/'MuseTalk'),
      '--weights',str(w/'models'),'--deps',str(w/'muse-deps'),'--landmarker',str(a.landmarker),'--batch','6']
subprocess.run(args+['--out',str(w/'tune-hold'),'--grid',str(short),'--ids',*sorted(set(hold))],check=True)
op=[]
for k in choice:
    out=w/'tune-hold'/k
    for person in ('mira-1','marko-1'):
        for f in (w/'tune-cal'/k/person).glob('*.mp4'):
            dest=out/person/f.name
            if dest.exists():raise ValueError(f'Calibration and holdout overlap: {person}/{f.name}')
            shutil.copyfile(f,dest)
    op+=['--candidate',k+'='+str(out)]
ev=[sys.executable,'-u',str(w/'evaluate_v3.py'),'--repo',str(a.repo),'--landmarker',str(a.landmarker),
    '--workers','3','--candidate','v2='+str(w/'muse-tight')]
for scope in ('hold','all'):
    mode=['--split','hold'] if scope=='hold' else []
    subprocess.run(ev+['--out',str(w/f'tune-{scope}-scores.json'),*mode,*op],check=True)
print('HOLDOUT_AND_PAIRED_DONE',flush=True)
