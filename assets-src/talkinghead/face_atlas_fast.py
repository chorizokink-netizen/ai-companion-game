"""Resample the approved diffuse face/skin atlas without inventing detail."""
def face_atlas_2k(body, out, cast):
    material=body.data.materials[0]
    bsdf=next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    source=bsdf.inputs['Base Color'].links[0].from_node
    if source.type!='TEX_IMAGE':
        raise ValueError(f'{cast}: expected the approved direct skin atlas')
    image=source.image
    initial=list(image.size)
    if initial!=[2048,2048]:
        image.scale(2048,2048)
    image.name=cast+'-face-2k'
    image.filepath_raw=str(out/(cast+'-face-2k.png'))
    image.file_format='PNG'
    image.save();image.pack()
    return {'nativeSource':initial,'export':list(image.size),'newTextureDetail':False}
