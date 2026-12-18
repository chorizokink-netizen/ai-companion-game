"""Verify release scope, link benchmark media, and record unchanged pack sizes."""
import argparse
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
import json
import shutil
import sys
import av
from corpus import select, sha
from evaluate import write

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--repo', type=Path, required=True)
p.add_argument('--root', type=Path, required=True)
p.add_argument('--work', type=Path, required=True)
a = p.parse_args()
a.root.mkdir(parents=True, exist_ok=True)
clips = a.root / 'clips'
clips.mkdir(exist_ok=True)
samples = []
frozen = {(r['portraitId'], r['id']): r for r in select(a.repo)}
for key, label in [('muse','MuseTalk'),('echo','EchoMimic'),('latent','LatentSync')]:
    for src in sorted((a.work / (key+'-comparison')).glob('*.mp4')):
        person, phrase = next((p,n) for p,n in frozen if src.stem == p+'-'+n)
        row = frozen[(person,phrase)]
        base = a.repo / 'public/neural-packs/v4' / person / row['file']
        sys.path.insert(0,str(a.repo/'tools'))
        from render_neural_pack_hd import packets
        assert packets(src) == packets(base), src
        with av.open(str(src)) as video:
            stream = video.streams.video[0]
            assert (stream.codec_context.width,stream.codec_context.height,float(stream.average_rate)) == (720,1280,25), src
            n = sum(1 for _ in video.decode(stream))
        with av.open(str(base)) as video:
            assert n == sum(1 for _ in video.decode(video=0)), src
        dst = clips / f'{label.lower()}-{src.name}'
        shutil.copyfile(src,dst)
        samples.append({'label':f'{label}, {person}: {phrase}', 'path':f'clips/{dst.name}',
                        'frames':n,'sha256':sha(dst),'bytes':dst.stat().st_size})
write(a.root/'samples.json',samples)
measures = []
for m in sorted((a.repo/'public/neural-packs/v4').glob('*/manifest.json')):
    d = json.loads(m.read_bytes())
    all_files = list(d['assets'].values()) + d['phrases']
    for r in all_files:
        f = m.parent/r['file']
        assert f.stat().st_size == r['bytes'] and sha(f) == r['sha256'], f
    state_bytes = sum(r['bytes'] for r in d['assets'].values())
    speech_bytes = sum(r['bytes'] for r in d['phrases'])
    measures.append({'portrait': m.parent.name, 'speechClips':len(d['phrases']),
                     'stateClips':len(d['assets']), 'speechBytes':speech_bytes,
                     'stateBytes':state_bytes,'manifestBytes':m.stat().st_size,
                     'fullBytes':speech_bytes + state_bytes + m.stat().st_size})
write(a.root/'unchanged-pack-sizes.json',measures)
print(f'Verified {len(samples)} A/B reels, {len(measures)} packs, and {sum(r["speechClips"] for r in measures)} protected speech clips')
