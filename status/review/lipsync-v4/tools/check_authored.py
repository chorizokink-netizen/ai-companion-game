"""Verify final authored files, AAC, row pairing and fixed release score."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def load_csv(path):
    with path.open(newline='') as f:
        rows = list(csv.DictReader(f))
    out = {(r['portrait'], r['id']): r for r in rows}
    assert len(out) == len(rows) == 318, ('row count', path)
    return out

def verify(root, candidate_csv):
    root = Path(root)
    base = load_csv(root / 'status/review/lipsync-v3/post127/candidate-318.csv')
    cand = load_csv(Path(candidate_csv))
    assert cand.keys() == base.keys(), 'different 318-clip corpus'
    source = root / 'assets-src/neural-video/verified-v3-speech'
    audit = json.loads((source / 'audit.json').read_text())
    events = matches = 0
    misses = []
    repaired = []
    altered = []
    for (actor, clip), r in cand.items():
        b = base[(actor, clip)]
        n, m = int(r['events']), int(r['matches'])
        assert n == int(b['events']) and 0 <= m <= n, (actor, clip, 'score denominator')
        events += n
        matches += m
        if int(b['matches']) * 100 < 65 * n:
            (repaired if 100 * m >= 70 * n else misses).append([actor, clip, m, n])
        if r['video_sha256'] != b['video_sha256']:
            altered.append([actor, clip])
        else:
            assert r['matches'] == b['matches'], (actor, clip, 'score changed on byte-identical clip')
        manifest = json.loads((source / actor / 'manifest.json').read_text())
        record = next(p for p in manifest['phrases'] if p['id'] == clip)
        video = source / actor / record['file']
        audio = video.with_suffix('.m4a')
        receipt = audit['portraits'][actor]['speech'][clip]
        assert sha(video) == record['sha256'] == r['video_sha256'] == receipt['sha256'], (actor, clip, 'video hash')
        assert record['bytes'] == int(r['video_bytes']) == video.stat().st_size, (actor, clip, 'video size')
        assert sha(audio) == b['aac_sha256'] == r['aac_sha256'] == receipt['sidecarSha256'], (actor, clip, 'AAC hash')
        assert int(r['aac_bytes']) == audio.stat().st_size, (actor, clip, 'AAC size')
    assert events == 3480 and len(misses) + len(repaired) == 14
    assert audit['score']['matches'] == matches and audit['score']['events'] == events, 'release audit score differs'
    return dict(events=events, matches=matches, score=matches/events, changed=len(altered),
                repaired=repaired, misses=misses, passed=not misses and 100*matches>78*events)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('repo')
    parser.add_argument('candidate_csv')
    parser.add_argument('--baseline', action='store_true', help='expect comparison to #128 itself')
    args = parser.parse_args()
    result = verify(args.repo, args.candidate_csv)
    print(json.dumps(result, indent=2))
    if args.baseline:
        assert result['matches'] == 2676 and result['changed'] == 0 and len(result['misses']) == 14
    else:
        assert result['passed'], 'final release phoneme gates not met'
