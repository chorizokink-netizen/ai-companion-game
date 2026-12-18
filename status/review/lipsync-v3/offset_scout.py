"""Calibration only: estimate offsets worth re-rendering, never a release score."""
import argparse,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import select,load
from evaluate import init,face,write
p=argparse.ArgumentParser()
for n in ('repo','landmarker','candidate','out'):
    p.add_argument('--'+n,type=Path,required=True)
a=p.parse_args()
base,hd,score,mp=init(a.repo,a.landmarker)
det=face(mp,a.landmarker)
mfa=load(a.repo/'status/review/lipsync-audit/phone-times.json')
cached=load(Path(__file__).with_name('muse-vs-current.json'))
keys={(x['portraitId'],x['id']):set(x['scoredOrdinals']) for x in cached['clips'] if x['model']=='current' and not x.get('error')}
out={o:[0,0] for o in range(-120,121,40)}
for e in select(a.repo):
    k,actor=e['id'],e['portraitId']
    if not (k in ('intro-day','sorry') or k.endswith(('general-01','goodbye-01','sadness-01'))):
        continue
    f=a.candidate/actor/e['file']
    old=a.repo/'public/neural-packs/v4'/actor/e['file']
    assert hd.packets(f)==hd.packets(old)
    _,aa=base.audio(old)
    row={**aa,**base.video(f,det),'id':k,'voiced':True}
    fixed=keys[actor,k]
    for o in out:
        s=score.score_clip(row,mfa[actor+'/'+k]['phones'],control_ms=o)
        out[o][0]+=sum(q['ordinal'] in fixed and q['match'] is True for q in s['events'])
        out[o][1]+=len(fixed)
write(a.out,out)
print(out,flush=True)
