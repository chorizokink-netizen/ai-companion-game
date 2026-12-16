"""Blender BVH validation of projected visibility through stock facial surfaces.

blender --background --python-exit-code 1 --python scripts/check-stock-closure-v20.py \
  -- PERFORMANCE_WORK FINAL_ATTACHMENT_EXTRACT
"""
import json,sys
import numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
work,eyeDir=map(Path,sys.argv[sys.argv.index('--')+1:][:2])
work=work/'man-glb'
def load(root,name,dtype='<f4'):
    return np.fromfile(root/(name+'.bin'),dtype).reshape(-1,3)
def pos(dir,name=None):
    if name is None:return load(work/dir,'POSITION')
    return load(eyeDir,dir+'.'+name)
def bvh(c,t):
    return BVHTree.FromPolygons(c.tolist(),t.tolist(),all_triangles=True)
def count(obj,skin,box):
    box=np.array(box)
    # 0.12 mm front projection samples within focused eye / mouth interior.
    ds=.00012
    exposes=[];total=0
    for x in np.arange(box[0],box[1],ds):
        for y in np.arange(box[2],box[3],ds):
            a=Vector((x,y,.45));d=Vector((0,0,-1))
            _,_,_,back=obj.ray_cast(a,d)
            if back is None:continue
            total+=1
            _,_,_,front=skin.ray_cast(a,d)
            if front is None or back<front-.00003:exposes.append((x,y,float(back)))
    return {'samples':total,'exposedCount':len(exposes),'exposedBounds':(np.min(exposes,axis=0).tolist(),np.max(exposes,axis=0).tolist()) if exposes else None,'exposedAreaSqMm':round(len(exposes)*ds**2*1e6,3)}
body=pos('Male_Body-0')
tri=load(work/'Male_Body-0','INDEX','<u4')
def morph(n):return load(work/'Male_Body-0',n+'.POSITION')
neutral=bvh(body,tri)
closed=bvh(body+morph('Blink_Left')+morph('Blink_Right'),tri)
eyes=pos('Eyes','POSITION')
eyeT=bvh(eyes,load(eyeDir,'Eyes.INDEX','<u4'))
teeth=pos('Male_Teeth-0')
teethT=bvh(teeth,load(work/'Male_Teeth-0','INDEX','<u4'))
out={}
for sign in (-1,1):
    b=eyes[np.sign(eyes[:,0])==sign]
    extent=np.array([b.min(0),b.max(0)]).T.ravel()
    box=extent[:4]
    label='left' if sign==1 else 'right'
    out['open-'+label]=count(eyeT,neutral,box)
    out['blink-'+label]=count(eyeT,closed,box)
out['rest-teeth']=count(teethT,neutral,[-.038,.038,1.52,1.585])
assert out['open-left']['exposedCount']>8000 and out['open-right']['exposedCount']>8000
assert out['blink-left']['exposedCount']==out['blink-right']['exposedCount']==out['rest-teeth']['exposedCount']==0
print(json.dumps(out,indent=2))
