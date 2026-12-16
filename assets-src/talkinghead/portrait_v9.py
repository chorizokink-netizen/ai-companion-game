"""Blender-only finishing pass on the accepted v8 portrait GLBs."""
from pathlib import Path
import json
import sys
import bpy
sys.path.insert(0,str(Path(__file__).parent))
from hands_v9 import apply_hands


def compact_accessories(objects,out):
    """Keep the source cap without resampling the approved hair/skin atlases."""
    caps={'mira-v6-_1024_eyebrow005':168,'mira-v6-mira-Lashes':104,
          'mira-v6-female_sportsuit01_normal':240,'mira-v6-female_sportsuit01_diffuse':196}
    changed={}
    for o in objects:
        for m in o.data.materials:
            for n in m.node_tree.nodes:
                if n.type!='TEX_IMAGE' or not n.image:continue
                pic=n.image
                if pic.name in changed or pic.name not in caps:continue
                w,h=pic.size
                if max(w,h)<=caps[pic.name]:continue
                ratio=caps[pic.name]/max(w,h)
                new=(round(w*ratio),round(h*ratio))
                pic.scale(*new)
                changed[pic.name]=[list([w,h]),list(new)]
                pic.filepath_raw=str(out/('v9-'+pic.name+'.png'))
                pic.file_format='PNG';pic.save();pic.pack()
    return changed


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
    if cast=='mira' and '--hands-only' not in args:
        from mira_halo_v9 import apply_mira_halo
        from mira_lips_v9 import apply_mira_lips
        metrics['halo']=apply_mira_halo(body,arm,objects,target.parent)
        metrics['lips']=apply_mira_lips(body,arm,objects,target.parent)
    metrics['hands']=apply_hands(body,arm,objects,target.parent,cast)
    if cast=='mira':metrics['compactAncillaryAtlases']=compact_accessories(objects,target.parent)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=True,export_morph=True,export_morph_normal=False,
        export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')

if __name__=='__main__':main()
