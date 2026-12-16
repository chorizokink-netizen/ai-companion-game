"""Register the selected cinema variants and refresh byte-exact release metadata."""
import hashlib
import json
from pathlib import Path

directory = Path(__file__).resolve().parents[1] / 'public/models'
path = directory / 'manifest.json'
manifest = json.loads(path.read_text())
movie = manifest['activities']['movie']
movie.update(
    file='activities/movie-woman-v13.glb',
    maleFile='activities/movie-man-v13.glb',
    motion='activities/movie-motion-v13.glb',
    maleMotion='activities/movie-motion-man-v13.glb',
    pose={'world': [-2.470, .008, .840], 'yaw': 1.5707963267948966},
    scenery=['CinemaBackrest'],
)
movie.pop('local', None)
for name in ['activities/movie.glb', 'activities/movie-v12.glb',
             'activities/movie-motion-v12.glb', 'activities/movie-motion-man-v12.glb']:
    manifest['files'].pop(name, None)
for name in [manifest['life']['file'], *(movie[k] for k in ('file','maleFile','motion','maleMotion'))]:
    blob = (directory / name).read_bytes()
    manifest['files'][name] = {'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()}
path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
