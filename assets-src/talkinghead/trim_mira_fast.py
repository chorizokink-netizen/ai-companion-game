"""Blender-only trim of skin faces wholly covered by the fitted outfit."""
import sys,json
import bpy,bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

def trim_covered_skin(body,outfit):
    skin=body.data; cloth=outfit.data
    cloth.calc_loop_triangles()
    ct=[tuple(t.vertices) for t in cloth.loop_triangles]
    cp=[v.co.copy() for v in cloth.vertices]
    shell=BVHTree.FromPolygons(cp,ct,all_triangles=True)
    cw=[]
    for v in cloth.vertices:
        cw.append({outfit.vertex_groups[g.group].name:g.weight for g in v.groups if g.weight>.00001})
    def protected(v):
        x,y,z=v.co
        torso=.94<z<1.285 and abs(x)<.108
        pants=.18<z<.82 and abs(x)>.038
        if not (torso or pants): return False
        axis=Vector((x-(0 if torso else (.081 if x>0 else -.081)),y+(.038 if torso else .018),0))
        if axis.length<.007:return False
        axis.normalize()
        hit,n,i,dist=shell.ray_cast(v.co-axis*.00025,axis,.037)
        if hit is None or n.dot(axis)<.4 or dist<.0034:return False
        abc=ct[i]
        p0,p1,p2=(cp[j] for j in abc)
        uvw=barycentric_transform(hit,p0,p1,p2,Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)))
        bound={}
        for j,t in zip(abc,uvw):
            for name,w in cw[j].items():bound[name]=bound.get(name,0)+w*t
        actual={body.vertex_groups[g.group].name:g.weight for g in v.groups}
        return sum(abs(bound.get(k,0)-actual.get(k,0)) for k in bound.keys()|actual.keys())<.125
    cover={v.index for v in skin.vertices if protected(v)}
    faces={p.index for p in skin.polygons if all(i in cover for i in p.vertices)}
    n=len(skin.polygons)
    if not faces:return {'removedFaces':0,'remainingFaces':n}
    bm=bmesh.new();bm.from_mesh(skin);bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm,geom=[bm.faces[i] for i in sorted(faces)],context='FACES')
    bm.to_mesh(skin);bm.free();skin.update()
    return {'removedFaces':n-len(skin.polygons),'remainingFaces':len(skin.polygons),'rayQualifiedVertices':len(cover)}

if __name__=='__main__':
    source,dest=sys.argv[sys.argv.index('--')+1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source)
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_')); outfits=[obj for obj in objects if obj.name.startswith('Outfit_')]
    sys.path.insert(0,sys.path[0] if __file__ is None else __file__.rsplit('/',1)[0])
    from mira_rest_smile_fast import bake_mira_rest_smile
    from face_atlas_fast import face_atlas_2k
    from pathlib import Path
    smile=bake_mira_rest_smile(body)
    expr=[k.name for k in body.data.shape_keys.key_blocks]
    metrics=trim_covered_skin(body,outfits[0])
    assert [k.name for k in body.data.shape_keys.key_blocks]==expr
    metrics['restSmile']=smile
    metrics['faceAtlas']=face_atlas_2k(body,Path(dest).parent,'mira')
    print('OPTIMIZATION_AUDIT',json.dumps(metrics))
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=dest,export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_morph_normal=False,export_morph_tangent=False,export_yup=True)
