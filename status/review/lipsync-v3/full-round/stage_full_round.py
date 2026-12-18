"""Verify the completed V3 handoff, then assemble review-only experimental packs."""
import argparse
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

def read(p):
    return json.loads(p.read_text(encoding="utf-8-sig"))

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def content_path(root, filename):
    p = Path(filename)
    if p.is_absolute() or p.drive or '..' in p.parts or p.suffix.lower() != '.mp4':
        raise ValueError(f'Unexpected asset path: {filename}')
    return root / p

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resume", required=True, type=Path)
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    o = args.resume.resolve()
    repo = args.repo.resolve()
    result = read(o / 'result.json')
    reports = result['packs']
    base = repo/'public/neural-packs/v4'
    expected = {f'{name}-{i}' for name in ('mira','marko') for i in range(1,4)}
    assert len(reports) == 6 and {x['portrait'] for x in reports} == expected
    assert reports == read(o / 'packed' / 'packing.json')
    earlier, new = result['earlierVerified'], result['separatelyRendered']
    assert earlier + new == 318
    inventory = read(o/'inventory.json')
    assembly = read(o/'verified-input/render.json')
    assert inventory['priorVerified'] == earlier and len(set(inventory['prior'])) == earlier
    assert len(assembly) == 318
    assemblies = {(x['portraitId'],x['id']): x for x in assembly}
    assert len(assemblies) == 318
    preserved = set(inventory['prior'])
    assert len(preserved) == earlier
    scores = read(o/'full-scores.json')
    assert result['audit'] == scores['summary']
    audit = result['audit']
    assert all(audit[x]['evaluated'] == 318 for x in ('current','v3-packed'))
    assert audit['v3-packed']['events'] == audit['current']['events'] > 0
    assert (o/'full-scores.csv').is_file()
    checked = []
    packages = []
    states = speech = 0
    for report in sorted(reports,key=lambda item:item['portrait']):
        person = report['portrait']
        assert report['exactAac'] is True and not report['probe']
        packed = o/'packed'/person
        original = base/person
        m = packed/'manifest.json'
        m1, m0 = read(m), read(original/'manifest.json')
        assert len(m1['assets']) == 6 and m1['assets'] == m0['assets']
        assert set(m1) == set(m0) and all(m1[k] == m0[k] for k in m1 if k != 'phrases')
        states += len(m1['assets'])
        clips = {x['id']:x for x in m1['phrases']}
        originals = {x['id']:x for x in m0['phrases']}
        assert clips.keys() == originals.keys() and len(clips) == len(m1['phrases']) == report['speechClips']
        speech += len(clips)
        files = [m]
        sizes = m.stat().st_size
        for cid,row in clips.items():
            older = originals[cid]
            assert all(row[k] == older[k] for k in older if k not in ('bytes','sha256'))
            assert set(row) == set(older)
            verified = assemblies[person,cid]
            assert verified['inputSha256'] == older['sha256'] and verified['audioExact'] is True
            rel = (Path(person) / row['file']).as_posix()
            raw = content_path(o.parent/'speech-v3-full' if rel in preserved else o/'new', rel)
            assert raw.stat().st_size == verified['bytes'] and digest(raw) == verified['sha256'], rel
            f = content_path(packed,row['file'])
            assert f.stat().st_size == row['bytes'] and digest(f) == row['sha256'], f
            files.append(f)
            sizes += row['bytes']
        for row in m1['assets'].values():
            f = content_path(packed,row['file'])
            assert f.stat().st_size == row['bytes'] and digest(f) == row['sha256']
            assert digest(content_path(original,row['file'])) == row['sha256']
            files.append(f)
            sizes += row['bytes']
        assert sizes == report['bytes'] <= 12_000_000 and len(set(files)) == len(files)
        packages.append((person,packed,files))
        checked.append((person,len(clips),sizes))
    assert speech == 318 and states == 36
    print(json.dumps({'originals':earlier, 'new':new, 'speech':speech, 'states':states, 'packages':checked, 'audit':audit},ensure_ascii=False),flush=True)
    if not args.apply:
        return
    review = repo/'status/review/lipsync-v3'
    dest = review/'full-round'
    if dest.exists():
        raise FileExistsError('Refusing to overwrite an existing V3 full-round handoff')
    rows = '\n'.join(f'| {name} | {n} | {size:,} |' for name,n,size in checked)
    before, after = audit['current'],audit['v3-packed']
    warning = ('Below the 70% phoneme gate. ' if after['matchRate'] < .70 else '') + 'Tooth softness still blocks integration; this is a review-only handoff.'
    md = f"""# MuseTalk V3: verified full experimental round

**Pavel: review only. No replacement of the active packs.** {warning}

The {earlier} previously verified source renders stayed in place. The {new} missing clips were rendered to a separate directory; all 318 are represented exactly once. MP4 audio is preserved packet-for-packet, and the 36 existing state files are byte-identical.

| Portrait | Spoken clips | Package bytes including manifest and states |
|---|---:|---:|
{rows}

On the full set, the current reference scored {before['matches']}/{before['events']} ({before['matchRate']:.2%}), experimental encoded V3 {after['matches']}/{after['events']} ({after['matchRate']:.2%}). The 20-line review/CPU assay has a different denominator and is not interchangeable. V4 is a reference only and not a final candidate for this task.

The per-clip scores and exact packaging receipts are included. Keep this subtree separate from active packs and do not merge to main.
"""
    with tempfile.TemporaryDirectory(prefix='v3-handoff-',dir=review) as td:
        tmp = Path(td)/'full-round'
        tmp.mkdir()
        (tmp/'README.md').write_text(md, encoding='utf-8',newline='\n')
        for f in ('result.json', 'inventory.json','full-scores.csv','full-scores.json'):
            shutil.copyfile(o/f,tmp/f)
        shutil.copyfile(o/'packed/packing.json',tmp/'packing.json')
        shutil.copyfile(Path(__file__),tmp/'stage_full_round.py')
        for person,packed,files in packages:
            for src in files:
                dst = tmp/'experimental-packs'/person/src.relative_to(packed)
                dst.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(src,dst)
                assert digest(src) == digest(dst)
        tmp.rename(dest)
    print(f'V3_HANDOFF_STAGED {dest}',flush=True)

if __name__ == '__main__':
    main()
