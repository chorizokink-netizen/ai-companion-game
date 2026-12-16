"""Condition the inherited male identity controls on its exact fitted anchors."""
import json
from pathlib import Path
import sys
import bpy
import numpy as np

W=Path(sys.argv[sys.argv.index('--')+1])
def read(d,a):return np.fromfile(d/(a+'.bin'),dtype='<f4').reshape(-1,3)
def save(d,k,a):a.astype('<f4').tofile(d/(k+'.new'))
def soft(a,b,t):
    v=np.clip((t-a)/(b-a),0,1);return v*v*(3-2*v)
def to_blender(v):return np.stack((v[:,0],-v[:,2],v[:,1]),axis=1)

bpy.ops.wm.read_factory_settings(use_empty=True)
# face, orbital core, brows; the neutral and signed age/slider keys are
# not included. Identity4 preserves the exact earlier mature calibration.
DAMP={'Identity1':(.38,.16,.28),
      'Identity2':(.50,.21,.33),
      'Identity3':(.39,.16,.29),
      'Identity4':(.51,.16,.29)}
audit={}
for name in json.loads((W/'parts.json').read_text()):
    d=W/name
    part,key=name.rsplit('--',1)
    p=read(d,'position')
    old=read(d,'identity')
    x,y,z=p.T; u=np.abs(x)
    orbit=soft(1.596,1.622,y)*(1-soft(1.645,1.670,y))
    orbit*=soft(.008,.015,u)*(1-soft(.049,.071,u))*soft(.114,.140,z)
    # Keep physical breadth, nasal profile and chin shape distinct while
    # reducing overly broad cheeks and re-opening the true lid aperture.
    face,core,brow=DAMP[key]
    # Keep the older v19 Identity4 bake numerically identical.
    fade=face-(.35 if key=='Identity4' else face-core)*orbit
    if 'Eyes-' in part or 'Lashes-' in part:fade=np.full(len(p),core)
    elif 'Brows-' in part:fade=np.full(len(p),brow)
    elif 'Teeth-' in part:fade=np.full(len(p),face)
    delta=old*fade[:,None]
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(to_blender(p).tolist(),[],[])
    ob=bpy.data.objects.new(name,mesh);bpy.context.scene.collection.objects.link(ob)
    ob.shape_key_add(name='Basis',from_mix=False)
    posed=ob.shape_key_add(name=key,from_mix=False)
    posed.data.foreach_set('co',to_blender(p+delta).ravel())
    out=np.zeros_like(p)
    posed.data.foreach_get('co',out.ravel())
    values=np.stack((out[:,0],out[:,2],-out[:,1]),axis=1)-p
    save(d,'identity',values)
    if (d/'normal.bin').exists():save(d,'normal',read(d,'normal')*fade[:,None])
    audit[name]={'beforePeakMm':(np.max(np.abs(old),axis=0)*1000).round(3).tolist(),
        'afterPeakMm':(np.max(np.abs(values),axis=0)*1000).round(3).tolist()}
(W/'mature-audit.json').write_text(json.dumps(audit,indent=2)+'\n')
bpy.ops.wm.save_as_mainfile(filepath=str(W/'mature-male-v19.blend'),compress=True)
