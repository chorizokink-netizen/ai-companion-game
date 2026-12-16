"""Refine male puffy cheek and vermilion, with expressions rebased in Blender.

Node transports GLB accessors without designing any geometry:
  node assets-src/rebase-male-face-v17.mjs extract public/models WORK
  blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_shaping_v17.py -- WORK
  node assets-src/rebase-male-face-v17.mjs inject public/models WORK OUT
"""
import sys
import json
from pathlib import Path
import numpy as np
import bpy

BASE=Path(sys.argv[sys.argv.index('--')+1])

def step(l,h,x):
    t=np.clip((x-l)/(h-l),0.,1.)
    return t*t*(3.-2.*t)

def band(x,a,b,c,d):
    return step(a,b,x)*(1.-step(c,d,x))

def g(x,c,w):
    return np.exp(-((x-c)/w)**2)

def refinement(p):
    """Fitted +X/right +Y/up +Z/front, in metres. Only cheek and lip."""
    x,y,z=p.T
    u=np.abs(x)
    lateral=band(u,.016,.034,.060,.086)
    lower=band(y,1.535,1.563,1.592,1.621)
    deep=step(.072,.124,z)
    cheek=lateral*lower*deep
    # Lower buccal pad flattens into the narrower lower-cheek plane. Preserve
    # the upper cheekbone and maxillary support just below the eyelid.
    soft=cheek*(.72+.28*g(y,1.579,.015))
    nose=band(y,1.558,1.572,1.580,1.596)*(1-step(.025,.038,u))
    slit=1.5602-.0032*step(.006,.030,u)
    dl=y-slit
    lip=band(dl,-.021,-.011,.010,.023)*(1.-step(.021,.038,u))*step(.125,.151,z)
    dv=np.zeros_like(p)
    dv[:,0]=-np.sign(x)*.0039*soft
    dv[:,1]=-.00050*soft-.244*dl*lip
    dv[:,2]=-.0076*soft-.00185*nose*step(.133,.150,z)
    dv[:,2]-=(.0028+.19*np.maximum(0.,z-.151))*lip
    return p+dv

def tangent_map(p,n):
    if not len(n):return n
    warped=refinement(p)
    j=np.empty((len(p),3,3),dtype=np.float64)
    e=.000075
    for k in range(3):
        q=p.copy();q[:,k]+=e
        j[:,:,k]=(refinement(q)-warped)/e
    # The locked left/right and y anchors stay invertible. Report failure
    # rather than exporting a surface fold if an authored profile overreaches.
    determinants=np.linalg.det(j)
    if np.min(determinants)<.31:raise ValueError(f'Face correction folds ({np.min(determinants)})')
    inner=np.linalg.solve(j.transpose((0,2,1)),n[:,:,None])[:,:,0]
    return np.divide(inner,np.maximum(1e-10,np.linalg.norm(inner,axis=1))[:,None])

def raw(folder,name):
    f=folder/(name+'.bin')
    return np.fromfile(f,'<f4').reshape(-1,3).astype(np.float64) if f.exists() else None

def write(folder,name,a):
    a.astype('<f4').tofile(folder/(name+'.new'))

def blender(v):
    return np.column_stack((v[:,0],-v[:,2],v[:,1]))

def coords(key,positions):
    key.data.foreach_set('co',blender(positions).ravel())
    out=np.zeros_like(positions,dtype=np.float32);key.data.foreach_get('co',out.ravel())
    return np.column_stack((out[:,0],out[:,2],-out[:,1])).astype(np.float64)

def node(folder,item):
    p=raw(folder,'POSITION')
    n=raw(folder,'NORMAL')
    q=refinement(p)
    moving=np.max(np.abs(q-p),axis=1)>1.e-8
    if not moving.any():return {'mesh':item['name'],'changed':0,'peakMm':0}
    # Blender creates the neutral fitted mesh and its native shape keys.
    d=bpy.data.meshes.new(item['name']);d.from_pydata(blender(p).tolist(),[],[])
    ob=bpy.data.objects.new(item['name'],d);bpy.context.scene.collection.objects.link(ob)
    ob.shape_key_add(name='Basis',from_mix=False)
    newbase=ob.shape_key_add(name='MaleContourRefined',from_mix=False)
    q=coords(newbase,q)
    # Orthogonal normals ride the same local sculpt; values outside the mask
    # are kept bit-identical, including isolated lash and internal lip rows.
    nn=n.copy() if n is not None else None
    if nn is not None:nn[moving]=tangent_map(p[moving],n[moving]);write(folder,'NORMAL',nn)
    write(folder,'POSITION',q)
    for i,sem in enumerate(item['targets']):
        dp=raw(folder,f'{i}-POSITION');dn=raw(folder,f'{i}-NORMAL')
        if dp is None:continue
        w=.78 if sem=='CustomLips' else 1.
        dp=dp*w
        p1=p+dp
        out=refinement(p1)
        shape=ob.shape_key_add(name=sem,from_mix=False)
        out=coords(shape,out)
        active=np.max(np.abs(dp),axis=1)>0
        # Leave unaffected target rows exactly zero as originally authored.
        delta=np.zeros_like(out);delta[active]=out[active]-q[active]
        write(folder,f'{i}-POSITION',delta)
        if dn is not None and n is not None:
            da=np.zeros_like(n)
            active|=np.max(np.abs(dn),axis=1)>0
            da[active]=tangent_map(p1[active],(n+w*dn)[active])-nn[active]
            write(folder,f'{i}-NORMAL',da)
    peak=np.max(np.linalg.norm(q-p,axis=1))*1000.
    return {'mesh':item['name'],'changed':int(moving.sum()),'peakMm':round(peak,3),'targets':len(item['targets'])}

if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats=[]
    for run in json.loads((BASE/'manifest.json').read_text()):
        stats.append({'file':run['file'],'meshes':[node(BASE/run['key']/value['id'],value) for value in run['meshes']]})
    bpy.ops.wm.save_as_mainfile(filepath=str(BASE/'male-face-v17.blend'),compress=True)
    (BASE/'stats.json').write_text(json.dumps(stats,indent=2)+'\n')
    print(json.dumps(stats),flush=True)
