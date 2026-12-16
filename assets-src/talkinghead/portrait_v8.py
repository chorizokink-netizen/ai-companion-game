"""Blender-only v8 finishing pass for the verified v7 call portraits."""
from pathlib import Path
import json
import sys
import bpy
sys.path.insert(0,str(Path(__file__).parent))
from dentition_v8 import apply_dentition_v8


def main():
    args=sys.argv[sys.argv.index('--')+1:]
    source,target=map(Path,args[:2])
    cast=target.name.split('.')[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'))
    metrics={'dental':apply_dentition_v8(body,arm,objects,target.parent,cast)}
    if cast=='mira':
        from mira_cheek_v8 import apply_mira_cheek
        metrics['miraCheek']=apply_mira_cheek(body,arm,objects,target.parent)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=True,export_morph=True,export_morph_normal=False,
        export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')

if __name__=='__main__':main()
