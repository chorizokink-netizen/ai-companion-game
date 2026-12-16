"""Add optional stage assets to the existing release manifest (run after exports)."""
import hashlib
import json
from pathlib import Path

directory = Path(__file__).resolve().parents[1] / 'public/models'
path = directory / 'manifest.json'
manifest = json.loads(path.read_text())
stations = {
    'cook': {
        'fixed': {'CookBoard': [1.960, .881, -2.445], 'CookPot': [2.267, .900, -2.547]},
        'attached': ['CookKnife', 'CookSpoon'],
    },
    'movie': {
        'fixed': {},
        'attached': ['MovieBowl', 'MovieBlanket'],
    },
    'game': {
        'fixed': {'GameBoard': [-1.83, .749, -1.80]},
        'attached': ['GamePiece'],
    },
}
for name, spec in stations.items():
    spec['file'] = f'activities/{name}.glb'
    spec['motion'] = f'activities/{name}-motion.glb'
    alternate = f'activities/{name}-motion-man.glb'
    if (directory / alternate).exists():
        spec['maleMotion'] = alternate
    for key in ('file', 'motion', 'maleMotion'):
        if key not in spec:
            continue
        file = spec[key]
        payload = (directory / file).read_bytes()
        manifest['files'][file] = {'bytes': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}
manifest['activities'] = stations
path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
