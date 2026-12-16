"""Add the optional Blender face carrier without changing any base avatar GLB."""
from hashlib import sha256
from pathlib import Path
import json

root = Path(__file__).resolve().parents[1] / 'public/models'
path = root / 'manifest.json'
manifest = json.loads(path.read_text())
file = 'customization-v14.glb'
data = (root / file).read_bytes()
assert len(data) <= 300000
manifest['files'][file] = {'bytes': len(data), 'sha256': sha256(data).hexdigest()}
manifest['customization'] = {
    'faceFile': file,
    'heightCm': [166, 184],
    'physiques': ['lean', 'standard', 'full'],
    'channels': ['eyeShape', 'nose', 'lips', 'jaw', 'brows', 'age'],
}
path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
