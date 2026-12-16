"""Blender-only finishing of the accepted v9 portrait GLBs."""
from pathlib import Path
import json
import sys
import bpy
sys.path.insert(0,str(Path(__file__).parent))
from head_subdivision_v10 import apply_head_subdivision
from ocular_v10 import apply_ocular_v10
from marko_wave_v10 import apply_marko_wave


def main():
    args=sys.argv[sys.argv.index('--')+1:]
    source,target=map(Path,args[:2])
    cast=target.name.split('.')[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'))
    metrics={}
    if '--gesture-only' not in args:
        metrics['eyes']=apply_ocular_v10(body,arm,objects,target.parent,cast)
        metrics['head']=apply_head_subdivision(body,arm,objects,target.parent)
    if cast=='marko':metrics['wave']=apply_marko_wave(arm,source)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=True,export_morph=True,export_morph_normal=False,
        export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')

if __name__=='__main__':main()
