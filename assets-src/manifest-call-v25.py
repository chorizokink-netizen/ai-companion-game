"""Register the call-only v25 Blender surface patches and hair fibres."""
from hashlib import sha256
import json
from pathlib import Path
folder=Path(__file__).resolve().parents[1]/'public'/'models'
path=folder/'manifest.json'
m=json.loads(path.read_text())
surface={k:f'call-surface-{k}-v25.json' for k in ('man','woman')}
brow='call-brow-fibres-v25.png'
m['call'].update(surface=surface,browFibres=brow)
for file in [*surface.values(),brow]:
    payload=(folder/file).read_bytes()
    m['files'][file]={'bytes':len(payload),'sha256':sha256(payload).hexdigest()}
path.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n')
