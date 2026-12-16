"""Conservative Blender source pass for Marko avatars-fast.

Remove only skin faces demonstrably behind the shirt in the rest pose.
The cuff and exposed shoulder/neck remain intact. The optional constant
rest-welcome offset is applied to all absolute keys, preserving deltas.
"""
from pathlib import Path
import json
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def trim_marko(body,cloth,objects,out):
    evaluator=bpy.context.evaluated_depsgraph_get()
    shirt=BVHTree.FromObject(cloth,evaluator)
    keep=[]; concealed=[]
    for v in body.data.vertices:
        x,y,z=v.co
        visible=not (.103<abs(x)<.309 and 1.321<z<1.486)
        if not visible:
            # Three rays span a narrow cone toward the garment. Strict
            # bounds prevent a possible sleeve-edge hit from removing skin.
            tangent=v.normal.cross(Vector((0,0,1.)))
            if tangent.length<.05:tangent=v.normal.cross(Vector((1,0,0)))
            tangent.normalize()
            for a in (-.12,0.,.12):
                direct=(v.normal+tangent*a).normalized()
                pt,normal,face,distance=shirt.ray_cast(v.co+v.normal*.0002,direct,.052)
                if pt is None or distance<.0033 or normal.dot(v.normal)<.50 or cloth.data.polygons[face].material_index!=1:
                    visible=True;break
        keep.append(visible)
    for f in body.data.polygons:
        if all(not keep[i] for i in f.vertices):concealed.append(f.index)
    assert concealed
    # FACE deletion, not dissolving or changing any remaining triangle.
    # Blender edit mode updates vertex groups and all absolute shape keys
    # together, keeping the visible face surface and rig weights exact.
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=body;body.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for f in concealed:body.data.polygons[f].select=True
    v0=len(body.data.vertices)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.delete(type='ONLY_FACE')
    bpy.ops.mesh.select_mode(type='VERT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.delete_loose(use_verts=True,use_edges=True,use_faces=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    atlas={}
    for o in objects:
        # Keep the approved face, eyeball and hair maps completely intact.
        # Only small diffuse eyebrow and lash sheets reduce from 512/384.
        size=384 if o.name.endswith('_Brows') else 288 if o.name.endswith('_Lashes') else 0
        if not size:continue
        material=o.data.materials[0]
        for n in material.node_tree.nodes:
            if n.type!='TEX_IMAGE':continue
            image=n.image
            if image is None or max(image.size)<=size:continue
            tag=image.name
            a,b=image.size;ratio=size/max(a,b)
            image.scale(round(a*ratio),round(b*ratio))
            image.filepath_raw=str(out/(o.name+'-fast.png'));image.file_format='PNG';image.save();image.pack()
            atlas[tag]={'from':[a,b],'to':list(image.size)}
    return {'concealedSkinTrianglesRemoved':len(concealed),'unusedSkinVerticesRemoved':v0-len(body.data.vertices),'smallAtlasChanges':atlas}



def welcome_marko(body):
    """Keep Marko quietly welcoming on the first frame; preserve deltas."""
    keys=body.data.shape_keys
    n=len(body.data.vertices)
    def positions(block):
        a=np.empty(3*n,dtype=np.float32)
        block.data.foreach_get('co',a)
        return a.reshape(-1,3)
    p=positions(keys.reference_key)
    x,y,z=p.T
    a=np.abs(x)
    def ramp(lo,hi,value):
        t=np.clip((value-lo)/(hi-lo),0.,1.)
        return t*t*(3.-2.*t)
    smile=positions(keys.key_blocks['callJoyV7'])-p
    # Leave the meet of the two lip rims alone so their accepted seal
    # does not change. Corners and the inner cheek pads do the work.
    corner=np.exp(-((a-.026)/.014)**2-((z-1.561)/.019)**2)
    cheek=.84*np.exp(-((a-.046)/.018)**2-((z-1.593)/.023)**2)
    mask=np.maximum(corner,cheek)*ramp(.009,.017,a)*ramp(.104,.131,-y)
    offset=smile*mask[:,None]*.115
    lift=np.exp(-((a-.032)/.012)**2-((z-1.566)/.012)**2)*ramp(.013,.023,a)*ramp(.113,.140,-y)
    offset[:,2]+=.0015*lift
    offset[:,0]+=.0004*lift*np.sign(x)
    for block in keys.key_blocks:
        block.data.foreach_set('co',(positions(block)+offset).ravel())
    body.data.update()
    assert np.count_nonzero(np.linalg.norm(offset,axis=1)>.00008)>10
    return {'joyFraction':.115,'restPeakMm':round(1000*float(np.linalg.norm(offset,axis=1).max()),4),
            'restEditedVertices':int(np.count_nonzero(np.linalg.norm(offset,axis=1)>.00008))}

def main():
    source,target=map(Path,sys.argv[sys.argv.index('--')+1:][:2])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'));cloth=next(o for o in objects if o.name.startswith('Outfit_'))
    metrics=trim_marko(body,cloth,objects,target.parent)
    metrics["restWelcome"]=welcome_marko(body)
    sys.path.insert(0,str(Path(__file__).parent))
    from face_atlas_fast import face_atlas_2k
    metrics["faceAtlas"]=face_atlas_2k(body,target.parent,"marko")
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=False,export_morph=True,export_morph_normal=False,export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')

if __name__=='__main__':main()
