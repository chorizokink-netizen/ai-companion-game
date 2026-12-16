"""Record immutable call payload paths, sizes and checksums."""
from hashlib import sha256
import json
from pathlib import Path
folder=Path(__file__).resolve().parents[1]/'public/models'
path=folder/'manifest.json'
manifest=json.loads(path.read_text())
assets={'motion':'activities/call-motion-v26.glb','roomPlate':'call-room-v26.webp','grain':'call-grain-v26.webp'}
expressions={x:f'activities/call-expressions-{x}-v26.glb' for x in ('woman','man')}
for name in [*assets.values(),*expressions.values()]:
    data=(folder/name).read_bytes()
    manifest['files'][name]={'bytes':len(data),'sha256':sha256(data).hexdigest()}
for name in ('activities/call-motion-v24.glb','activities/call-expressions-v24.glb'):
    manifest['files'].pop(name,None)
manifest['call'].update(assets,expressions=expressions)
path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
