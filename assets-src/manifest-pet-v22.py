"""Refresh and verify the v22 Blender runtime assets and optional cat pack."""
from hashlib import sha256
import json
from pathlib import Path
import runpy
import struct

here = Path(__file__).resolve().parent
models = here.parent / 'public' / 'models'
manifest_file = models / 'manifest.json'
runpy.run_path(str(here / 'manifest-man-v20.py'))
manifest = json.loads(manifest_file.read_text())
cat_file = 'pets/cat-v22.glb'
age_file = 'male-age-v22.webp'
for old in ('pets/cat-v21.glb', 'male-age-v21.webp'):
    manifest['files'].pop(old, None)
for file in (cat_file, age_file):
    data = (models / file).read_bytes()
    manifest['files'][file] = {'bytes': len(data), 'sha256': sha256(data).hexdigest()}
data = (models / cat_file).read_bytes()
gltf = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
triangles = sum(gltf['accessors'][p['indices']]['count'] // 3
                for mesh in gltf['meshes'] for p in mesh['primitives'])
assert len(data) <= 400000, len(data)
assert triangles <= 3000, triangles
manifest['pet'] = {
    **manifest['pet'],
    'file': cat_file,
    'trianglesIncludingToy': triangles,
    'animations': [a['name'] for a in gltf['animations']],
}
manifest['customization']['maleAgeTexture'] = age_file
manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
