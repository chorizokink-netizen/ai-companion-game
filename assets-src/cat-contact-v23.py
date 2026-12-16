"""Evaluate the baked sleeping skin at multiple frames, not just pivots.

Run on the animated v23 .blend: -- SLEEP-CONTACT.json
"""
import bpy,json,math,sys
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

scene=bpy.context.scene
rig=bpy.data.objects['Cat_Armature']
body=bpy.data.objects['Cat_Body']
ad=rig.animation_data;ad.use_nla=False;ad.action=bpy.data.actions['cat_sleep_v23_source']
eyes=bpy.data.objects['Cat_Details'].data.shape_keys
eyes.animation_data.use_nla=False;eyes.animation_data.action=bpy.data.actions['cat_sleep_v23_lids']
msets={}
for i,v in enumerate(body.data.vertices):
    bp=v.co
    weights={body.vertex_groups[w.group].name:w.weight for w in v.groups}
    if bp.y<-.247 and bp.z<.244 and weights.get('Cat_Head',0)>.50:msets.setdefault('jaw',set()).add(i)
    if bp.y<-.310 and .195<bp.z<.255 and weights.get('Cat_Head',0)>.70:msets.setdefault('nose',set()).add(i)
    for side in 'LR':
        if weights.get('Cat_Front_'+side+'_Paw',0)>.70 and bp.z<.041 and bp.y<-.151:msets.setdefault('paws',set()).add(i)
        if sum(weights.get('Cat_Back_'+side+'_'+n,0) for n in ('Upper','Lower','Paw'))>.70 and bp.z<.135:msets.setdefault('rear',set()).add(i)
    if -.180<bp.y<-.065 and bp.z<.133:msets.setdefault('chest',set()).add(i)
    if .065<bp.y<.205 and .085<bp.z<.149:msets.setdefault('hip',set()).add(i)
    if weights.get('Cat_Tail_03',0)>.55 and bp.y>.46:msets.setdefault('tail',set()).add(i)

def bounds(verts):
    return [[min(p[i] for p in verts),max(p[i] for p in verts)] for i in range(3)]

def mesh_tree(verts,faces,group=None):
    if group:
        keep=msets.get(group,set())
        faces=[f for f in faces if all(i in keep for i in f)]
    return BVHTree.FromPolygons(verts,faces,all_triangles=True)

def resting(verts,faces):
    jaw,paws=mesh_tree(verts,faces,'jaw'),mesh_tree(verts,faces,'paws')
    jb=bounds([verts[i] for i in msets['jaw']])
    ds=.0016
    support=[]
    for x in np.arange(*jb[0],ds):
        for y in np.arange(*jb[1],ds):
            a,*_=jaw.ray_cast(Vector((x,y,-.04)),Vector((0,0,1)),.30)
            b,*_=paws.ray_cast(Vector((x,y,.30)),Vector((0,0,-1)),.40)
            if a is not None and b is not None:support.append(float(a.z-b.z))
    stats={k:{'minZ':min(verts[i].z for i in msets[k]),'maxZ':max(verts[i].z for i in msets[k]),
              'nearBed':sum(verts[i].z<.023 for i in msets[k])} for k in ('chest','hip','tail','paws','rear')}
    stats['jawOverlapSamples']=len(support)
    stats['jawOnPawSamples']=sum(-.005<=n<=.009 for n in support)
    stats['jawBelowPawOver5Mm']=sum(n<-.005 for n in support)
    stats['minJawGapMm']=round(1000*min(support),2) if support else None
    stats['medianJawGapMm']=round(1000*float(np.median(support)),2) if support else None
    nose=[verts[i] for i in msets['nose']]
    tip=[verts[i] for i in msets['tail']]
    stats['closestNoseTailMm']=round(1000*min((x-y).length for x in nose for y in tip),2)
    return stats

def silhouette(verts,faces):
    t=mesh_tree(verts,faces)
    b=bounds(verts)
    ds=.003
    pix=[]
    for x in np.arange(*b[0],ds):
        for y in np.arange(*b[1],ds):
            hit,*_=t.ray_cast(Vector((x,y,.6)),Vector((0,0,-1)),.65)
            if hit is not None:pix.append((x,y))
    p=np.asarray(pix)
    c=np.mean(p,axis=0)
    cov=np.linalg.eigvalsh(np.cov(p.T))
    lo,hi=np.percentile(p,[1,99],axis=0);w=hi-lo
    return {'centroidXY':[round(v,5) for v in c],'width98XY':[round(v,5) for v in w],
            'circularMomentRatio':round(math.sqrt(float(cov[0]/cov[1])),4),
            'areaSqCm':round(len(pix)*ds**2*1e4,1)}

rows=[]
for frame in [0,20,40,60,80,100,120,140,160,162]:
    scene.frame_set(frame)
    deps=bpy.context.evaluated_depsgraph_get();obj=body.evaluated_get(deps)
    mesh=obj.to_mesh();mesh.calc_loop_triangles()
    verts=[obj.matrix_world@v.co for v in mesh.vertices]
    faces=[list(f.vertices) for f in mesh.loop_triangles]
    row={'frame':frame,'bounds':bounds(verts),'mattress':resting(verts,faces),'silhouette':silhouette(verts,faces),
         'lids':float(eyes.key_blocks['Cat_Lids_Closed'].value)}
    rows.append(row);obj.to_mesh_clear()
Path(sys.argv[sys.argv.index('--')+1]).write_text(json.dumps(rows,indent=2)+'\n')
