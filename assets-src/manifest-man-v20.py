"""Refresh v20 production hashes and publish the exact stock face-key names."""
import json
from pathlib import Path
import runpy
import struct

here = Path(__file__).resolve().parent
models = here.parent / 'public' / 'models'
manifest_file = models / 'manifest.json'
runpy.run_path(str(here / 'manifest-man-v18.py'))
manifest = json.loads(manifest_file.read_text())
man = manifest['characters']['man']
data = (models / man['file']).read_bytes()
gltf = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
nodes = {node['name']:node for node in gltf['nodes']}
facial = {}
for name in ['Male_Body','Male_Lashes','Male_Teeth','Male_Beard_V6']:
    mesh = gltf['meshes'][nodes[name]['mesh']]
    keys = mesh.get('extras', {}).get('targetNames')
    if keys:
        facial[name] = keys
man['facialMorphsByMesh'] = facial
manifest['customization']['maleStockEndpoints'] = True
manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
