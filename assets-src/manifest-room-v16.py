"""Add original Blender room palettes and decorations as optional GLBs."""
from hashlib import sha256
from pathlib import Path
import json
from math import pi

root=Path(__file__).resolve().parents[1]/'public/models'
path=root/'manifest.json'
manifest=json.loads(path.read_text())
styles={key:f'styles/{key}.glb' for key in ('scandinavian','modern','plants')}
coords={
    'plant':('DecorPlant',[-3.11,.008,-1.65],0),
    'lamp':('DecorLamp',[-2.99,.008,2.49],0),
    'bookshelf':('DecorBookshelf',[-3.48,1.53,.08],pi/2),
    'art':('DecorArt',[-3.48,1.80,1.47],pi/2),
    'cat-bed':('DecorCatBed',[-1.75,.008,1.93],0),
}
decor={key:{'file':f'decor/{key}.glb','node':node,'position':position,'yaw':yaw}
       for key,(node,position,yaw) in coords.items()}
manifest['roomDesign']={'styles':styles,'decor':decor}
for file in [*styles.values(),*(spec['file'] for spec in decor.values()),'man.glb','woman.glb']:
    data=(root/file).read_bytes()
    manifest['files'][file]={'bytes':len(data),'sha256':sha256(data).hexdigest()}
path.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
