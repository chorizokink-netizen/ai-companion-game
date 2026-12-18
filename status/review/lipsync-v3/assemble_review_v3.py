from pathlib import Path
import json,shutil,subprocess,sys
w=Path(__file__).resolve().parent
r=w.parent/'quiet-neural-pack-v4'
o=w/'report-v3'
obs=json.loads((w/'v3-review-observations.json').read_text(encoding='utf-8-sig'))
candidate=json.loads((o/'examples-selection.json').read_bytes())['candidate']
subprocess.run([sys.executable,str(w/'report_v3.py'),'--work',str(w),'--repo',str(r),'--out',str(o),'--candidate',candidate,'--gfp-observation',obs['gfp'],'--visual-observation',obs['visual']],check=True)
if (w/'tune-full-packed-scores.json').exists():
    subprocess.run([sys.executable,str(w/'append_full_v3.py'),'--work',str(w),'--repo',str(r),'--out',str(o)],check=True)
for f in ('corpus.py','evaluate.py','make_v3_examples.py','append_full_v3.py','assemble_review_v3.py','v3-review-observations.json'):
    shutil.copyfile(w/f,o/f)
