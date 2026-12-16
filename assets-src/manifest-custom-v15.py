"""Replace the optional Blender face carrier; leave all cold avatar GLBs as-is."""
from hashlib import sha256
from pathlib import Path
import json

root = Path(__file__).resolve().parents[1] / 'public/models'
path = root / 'manifest.json'
manifest = json.loads(path.read_text())
file = 'customization-v15.glb'
data = (root / file).read_bytes()
assert len(data) <= 300000
manifest['files'].pop('customization-v14.glb', None)
manifest['files'][file] = {'bytes': len(data), 'sha256': sha256(data).hexdigest()}
manifest['customization'].update(faceFile=file,identities=[0,1,2,3,4],physiqueFaceLink=True)
path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
