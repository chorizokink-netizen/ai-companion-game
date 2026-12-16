"""Refresh source model metadata after applying the three Blender v18 recipes."""
from hashlib import sha256
import json
from pathlib import Path
import struct

models = Path(__file__).resolve().parents[1] / 'public' / 'models'
manifest_path = models / 'manifest.json'
manifest = json.loads(manifest_path.read_text())
man = manifest['characters']['man']
files = [man['file'], *(item['file'] for item in man['outfits'].values()),
         manifest['customization']['faceFile'], 'activities/life-v12.glb']
bytes_by_file = {name: (models / name).read_bytes() for name in files}
for name, data in bytes_by_file.items():
    manifest['files'][name].update(bytes=len(data), sha256=sha256(data).hexdigest())
data = bytes_by_file[man['file']]
gltf = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
crop = next(n for n in gltf['nodes'] if n['name'] == man['hairStyles']['crop']['mesh'])
primitives = gltf['meshes'][crop['mesh']]['primitives']
previous_max = max(man['runtimeHairCardTriangles'].values())
man['runtimeHairCardTriangles']['crop'] = sum(gltf['accessors'][p['indices']]['count'] // 3 for p in primitives)
man['hairStyles']['crop']['colorSlots'] = list(dict.fromkeys(gltf['materials'][p['material']]['name'] for p in primitives))
man['maxRuntimeActiveTriangles'] += max(man['runtimeHairCardTriangles'].values()) - previous_max
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
