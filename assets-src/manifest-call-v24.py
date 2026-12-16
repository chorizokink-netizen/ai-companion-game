"""Publish checksums for view-only call geometry payloads."""
from hashlib import sha256
import json
from pathlib import Path

root=Path(__file__).resolve().parents[1]
folder=root/'public/models'
path=folder/'manifest.json'
manifest=json.loads(path.read_text())
call={
    'faceAtlas':{family:f'call-face-{family}-v24.webp' for family in ['woman','man']},
    'faceResolution':2048,
    'portraitOutfit':'sport',
    'motion':'activities/call-motion-v24.glb',
    'visemes':'activities/visemes-v24.glb',
    'expressions':'activities/call-expressions-v24.glb',
    'headByteCap':4000000,
}
for name in [*call['faceAtlas'].values(),call['motion'],call['visemes'],call['expressions']]:
    data=(folder/name).read_bytes()
    manifest['files'][name]={'bytes':len(data),'sha256':sha256(data).hexdigest()}
manifest['call']=call
path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
