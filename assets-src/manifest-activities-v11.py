"""Refresh the optional-stage manifest after exporting any v11 Blender assets."""
import hashlib
import json
from pathlib import Path

directory=Path(__file__).resolve().parents[1]/'public/models'
path=directory/'manifest.json'
manifest=json.loads(path.read_text())
stations=manifest['activities']
stations['tea']={
    'file':'activities/tea.glb',
    'motion':'activities/tea-motion.glb',
    'pose':{'world':[2.15,.008,-1.23],'yaw':1.5707963267948966},
    'fixed':{},
    'local':['TeaArmchair'],
    'attached':['TeaCupHeld'],
    'ambientClip':'TeaSteam',
}
stations['movie']['pose']={'world':[-2.60,.008,.84],'yaw':1.5707963267948966}
stations['game'].pop('poseLayout',None)
stations['game']['tableAdvance']=.17
for name,spec in stations.items():
    alternate=f'activities/{name}-motion-man.glb'
    if (directory/alternate).exists():
        spec['maleMotion']=alternate
    for key in ('file','motion','maleMotion'):
        if key not in spec:continue
        file=spec[key]
        payload=(directory/file).read_bytes()
        manifest['files'][file]={'bytes':len(payload),'sha256':hashlib.sha256(payload).hexdigest()}
path.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
