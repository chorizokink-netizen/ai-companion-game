"""Sample actual skinned dorsum, closed-coil paw/jaw support, planar clearance.

Run on the animated cat .blend, with -- OUTPUT.json.
"""
from pathlib import Path
import math,json,sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

scene=bpy.context.scene
rig=bpy.data.objects['Cat_Armature']
body=bpy.data.objects['Cat_Body']
ad=rig.animation_data;ad.use_nla=False
msets={}
for i,v in enumerate(body.data.vertices):
    bp=v.co
    weights={body.vertex_groups[w.group].name:w.weight for w in v.groups}
    if bp.y<-.247 and bp.z<.244 and weights.get('Cat_Head',0)>.50:msets.setdefault('jaw',set()).add(i)
    for side in 'LR':
        if weights.get('Cat_Front_'+side+'_Paw',0)>.70 and bp.z<.041 and bp.y<-.151:msets.setdefault('paws',set()).add(i)
    if -.180<bp.y<-.065 and bp.z<.133:msets.setdefault('chest',set()).add(i)
    if .065<bp.y<.205 and .085<bp.z<.149:msets.setdefault('hip',set()).add(i)
    if weights.get('Cat_Tail_03',0)>.55:msets.setdefault('tail',set()).add(i)

def bounds(verts):
    return [[min(p[i] for p in verts),max(p[i] for p in verts)] for i in range(3)]

def resting(verts,faces):
    def region(name):
        keep=msets.get(name,set())
        return BVHTree.FromPolygons(verts,[f for f in faces if all(i in keep for i in f)],all_triangles=True)
    jaw,paws=region('jaw'),region('paws')
    jb=bounds([verts[i] for i in msets['jaw']])
    ds=.0016
    support=[]
    for x in np.arange(*jb[0],ds):
        for y in np.arange(*jb[1],ds):
            a,*_=jaw.ray_cast(Vector((x,y,-.04)),Vector((0,0,1)),.30)
            b,*_=paws.ray_cast(Vector((x,y,.30)),Vector((0,0,-1)),.40)
            if a is not None and b is not None:support.append(float(a.z-b.z))
    stats={k:{'minZ':min(verts[i].z for i in msets[k]),'nearBed':sum(verts[i].z<.022 for i in msets[k])} for k in ('chest','hip','tail','paws')}
    stats['jawOverlapSamples']=len(support)
    stats['jawOnPawSamples']=sum(-.005<=n<=.009 for n in support)
    stats['minJawGapMm']=round(1000*min(support),2) if support else None
    stats['medianJawGapMm']=round(1000*float(np.median(support)),2) if support else None
    return stats

result={}
for name,frames in {'cat_sleep':[0,20,40,60,80,100,120,140,160],
                    'cat_petting':range(109)}.items():
    ad.action=bpy.data.actions[name]
    rows=[]
    for frame in frames:
        scene.frame_set(frame)
        deps=bpy.context.evaluated_depsgraph_get();obj=body.evaluated_get(deps)
        mesh=obj.to_mesh();mesh.calc_loop_triangles()
        verts=[obj.matrix_world@v.co for v in mesh.vertices]
        faces=[list(f.vertices) for f in mesh.loop_triangles]
        row={'frame':frame,'bounds':bounds(verts)}
        if name=='cat_petting':
            tree=BVHTree.FromPolygons(verts,faces,all_triangles=True)
            # A dense grid allows checks across fitted palm pads and
            # fingertip surfaces, not just one hand/wrist coordinate.
            x0,y0,step=-.09,-.165,.006
            nx,ny=31,52
            field=[]
            for j in range(ny):
                y=y0+step*j
                for i in range(nx):
                    x=x0+step*i
                    hit,*_=tree.ray_cast(Vector((x,y,.65)),Vector((0,0,-1)),.65)
                    field.append(round(hit.z,7) if hit is not None else None)
            row['grid']={'x0':x0,'y0':y0,'step':step,'nx':nx,'ny':ny,'z':field}
        else:row['mattress']=resting(verts,faces)
        rows.append(row);obj.to_mesh_clear()
    result[name]=rows
Path(sys.argv[sys.argv.index('--')+1]).write_text(json.dumps(result,separators=(',',':'))+'\n')
