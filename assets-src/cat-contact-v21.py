"""Sample the known Blender cat's dorsal surface for matching human palm keys.
Run on the animated cat .blend: -- OUTPUT.json.
Coordinates are in cat armature local Blender metres.
"""
import json,sys
from pathlib import Path
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

scene=bpy.context.scene
rig=bpy.data.objects['Cat_Armature']
body=bpy.data.objects['Cat_Body']
ad=rig.animation_data;ad.use_nla=False
result={}
for name,frames in {'cat_sleep':[0,41,81,120],'cat_walk_in_place':list(range(0,27,3)),'cat_purr':list(range(0,109,3)),
                    'cat_sofa_sit':[0,18,53,92],'cat_play':[0,31,42,70,95]}.items():
    ad.action=bpy.data.actions[name]
    rows=[]
    for frame in frames:
        scene.frame_set(frame)
        deps=bpy.context.evaluated_depsgraph_get();obj=body.evaluated_get(deps)
        mesh=obj.to_mesh();mesh.calc_loop_triangles()
        verts=[obj.matrix_world@v.co for v in mesh.vertices]
        faces=[list(f.vertices) for f in mesh.loop_triangles]
        tree=BVHTree.FromPolygons(verts,faces,all_triangles=True)
        field=[]
        if name=='cat_purr':
            for j in range(25):
                y=-.114+.009*j
                for x in (-.03,-.02,-.01,0,.01,.02,.03):
                    hit,*_=tree.ray_cast(Vector((x,y,.6)),Vector((0,0,-1)),.6)
                    field.append([x,y,hit.z if hit else None])
        bounds=[[float(min(p[i] for p in verts)),float(max(p[i] for p in verts))] for i in range(3)]
        rows.append({'frame':frame,'bounds':bounds,'dorsal':field})
        obj.to_mesh_clear()
    result[name]=rows
Path(sys.argv[sys.argv.index('--')+1]).write_text(json.dumps(result,indent=2)+'\n')
