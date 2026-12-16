"""Blender-only art and expression pass on the approved v5 GLBs."""
from pathlib import Path
import json
import sys

import bpy
import numpy as np

sys.path.insert(0,str(Path(__file__).parent))

SHAPES={
    'callBrowKnit': {'browDownLeft':.77,'browDownRight':.69,'browInnerUp':-.07},
    'callBrowLift': {'browInnerUp':.61,'browOuterUpLeft':.80,'browOuterUpRight':.72},
    'callHalfSmile': {'mouthSmileLeft':.66,'mouthSmileRight':.14,'mouthDimpleLeft':.22},
    'callSquint': {'eyeSquintLeft':.68,'eyeSquintRight':.59,'cheekSquintLeft':.26,'cheekSquintRight':.24},
}


def portrait_morphs(body,objects):
    results={}
    for o in objects:
        if o!=body and not any(k in o.name for k in ('_Brows','_Lashes','_Beard')):
            continue
        keys=o.data.shape_keys
        if not keys:continue
        count=len(o.data.vertices)
        def points(key):
            out=np.empty(count*3,dtype=np.float32)
            key.data.foreach_get('co',out)
            return out.reshape(-1,3)
        basis=points(keys.reference_key)
        results[o.name]={}
        for name,recipe in SHAPES.items():
            if '_Brows' in o.name and name not in ('callBrowKnit','callBrowLift'):continue
            if '_Lashes' in o.name and name=='callHalfSmile':continue
            motion=np.zeros_like(basis)
            for k,amount in recipe.items():
                target=keys.key_blocks.get(k)
                if target is not None:motion+=amount*(points(target)-basis)
            if name=='callBrowKnit' and (o==body or '_Brows' in o.name):
                x,y,z=basis.T
                medial=np.exp(-((abs(x)-.019)/.022)**2-((z-1.653)/.018)**2)
                medial*=np.clip((-y-.091)/.044,0,1)
                motion[:,0]-=.0011*np.sign(x)*medial
                motion[:,2]-=.0012*medial
            norms=np.linalg.norm(motion,axis=1)
            # Tiny donor-footprint noise need not occupy sparse target entries.
            # Feather the transition before dropping subpixel deltas entirely.
            taper=np.clip((norms-.00017)/.00023,0,1)
            motion*=taper[:,None]
            length=float(norms.max())
            if length<.00035:continue
            shape=o.shape_key_add(name=name,from_mix=False)
            shape.data.foreach_set('co',(basis+motion).ravel())
            results[o.name][name]=round(length*1000,3)
    assert all(results[body.name].get(n,0)>1.0 for n in SHAPES),results
    return results



def compact_mira_atlases(objects,out):
    """Keep the live 1.8 MB limit without softening skin or hair."""
    caps={'_1024_eyebrow005':256,'mira-Lashes':180,
          'female_sportsuit01_diffuse':480,'female_sportsuit01_normal':384}
    seen=set()
    for obj in objects:
        for mat in obj.data.materials:
            for n in mat.node_tree.nodes:
                if n.type!='TEX_IMAGE' or not n.image:continue
                pic=n.image
                if pic.name in seen or pic.name not in caps:continue
                seen.add(pic.name)
                w,h=pic.size
                if max(w,h)<=caps[pic.name]:continue
                factor=caps[pic.name]/max(w,h)
                pic.scale(round(w*factor),round(h*factor))
                pic.filepath_raw=str(out/('mira-v6-'+pic.name+'.png'))
                pic.file_format='PNG';pic.save();pic.pack()

def main():
    source,target=map(Path,sys.argv[sys.argv.index('--')+1:sys.argv.index('--')+3])
    cast=target.name.split('.')[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'))
    art={}
    if '--moods-only' not in sys.argv:
        if cast=='mira':
            from mira_v6 import apply_mira
            art=apply_mira(body,arm,objects,target.parent)
            compact_mira_atlases(objects,target.parent)
        else:
            from marko_v6 import apply_marko
            art=apply_marko(body,arm,objects,target.parent)
    for name in ('Marko_Crewneck_Binding','Mira_Neckline_Seam'):
        obj=next((x for x in objects if x.name.startswith(name+'.')),None)
        if obj:obj.name=name
    audit={'morphPeakMM':portrait_morphs(body,objects),'art':art}
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=True,export_morph=True,export_morph_normal=False,export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(audit,indent=2)+'\n')

if __name__=='__main__':main()
