"""Preserve the shipped v13 bob cut, soften only the final millimetres.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/bob_finish_v17.py -- BOB_WORK
"""
import sys,json
from pathlib import Path
import numpy as np
import bpy
work=Path(sys.argv[sys.argv.index('--')+1])
meta=json.loads((work/'bob.json').read_text())
p=np.fromfile(work/'position.bin',np.float32).reshape(-1,3)
storage={'Uint8Array':np.uint8,'Uint16Array':np.uint16,'Float32Array':np.float32}[meta['colorType']]
raw=np.fromfile(work/'color.bin',storage).reshape(-1,4)
normalize=(np.iinfo(storage).max if np.issubdtype(storage,np.integer) else 1.)
colors=raw.astype(np.float32)/normalize
tri=np.fromfile(work/'indices.bin',np.uint16 if meta['indexType']=='Uint16Array' else np.uint32).reshape(-1,3)

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1)
    return v*v*(3-2*v)

# Do not move the cap, hairline or cut from the archive. Keep the opaque
# core through crown and nape; only the lowest ~6.5 mm of the chin hem
# transitions through softer edges. Lower section retains continuous density.
tips=1.-step(1.5202,1.5272,p[:,1])
tips*=step(.031,.048,np.abs(p[:,0]))
fibers=.73+.27*np.sin(p[:,0]*176.+p[:,2]*204.)**2
q=colors.copy()
q[:,3]*=1.-.104*tips*fibers
q[:,:3]*=1.-.017*tips[:,None]
blender=np.stack((p[:,0],-p[:,2],p[:,1]),axis=1)
mesh=bpy.data.meshes.new('Archived V13 bob • soft tip finish V17')
mesh.from_pydata(blender.tolist(),[],tri.tolist())
mesh.update()
attr=mesh.color_attributes.new(name='LockTint',type='FLOAT_COLOR',domain='POINT')
attr.data.foreach_set('color',q.ravel())
measured=q.copy()
attr.data.foreach_get('color',measured.ravel())
out=np.clip(measured,0,1)*normalize
if np.issubdtype(storage,np.integer):out=np.rint(out)
out.astype(storage).tofile(work/'color-v17.bin')
print('Baked V17 bob tip alpha:',int((tips>.0001).sum()),'vertices out of',len(p),'— positions/UV/normals unchanged')
