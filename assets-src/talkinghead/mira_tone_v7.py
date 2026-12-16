"""Cheek-colour finishing pass for the approved v6 Mira asset."""
from pathlib import Path

import numpy as np
from portrait_v4 import face_atlas_xyz, pack_image


def smooth(a,b,v):
    t=np.clip((v-a)/(b-a),0,1)
    return t*t*(3-2*t)


def apply_mira_tone(body, arm, objects, out):
    """Work only on the sRGB skin atlas; leave the mesh and rig untouched."""
    m=body.data.materials[0]
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    color=bs.inputs['Base Color'].links[0].from_node
    image=color.image
    w,h=image.size
    xyz,covered=face_atlas_xyz(body,w,h)
    x,y,z=np.moveaxis(xyz,-1,0)
    ax=np.abs(x)
    data=np.empty((h,w,4),dtype=np.float32); image.pixels.foreach_get(data.ravel())
    rgb=data[:,:,:3]
    r,g,b=np.moveaxis(rgb.copy(),-1,0)
    chroma=r-g

    # Select the diffuse cheek halo by the approved UV-to-head correspondence,
    # not a hard circle in UV space. Exclude inner mouth, waterline, and brow.
    cheek=smooth(.028,.039,ax)*(1-smooth(.067,.080,ax))
    cheek*=smooth(1.570,1.589,z)*(1-smooth(1.615,1.642,z))
    cheek*=smooth(.082,.116,-y)*covered*smooth(.328,.444,g)
    # Compress only the excess pink: accepted base skin hue, small chroma
    # variation and the texture's luminance detail (pores) remain.
    excess=np.maximum(0,chroma-.149)*smooth(.149,.192,chroma)
    reduce=cheek*np.minimum(.136,excess*.96)
    rgb[:,:,0]=r-.765*reduce
    rgb[:,:,1]=g+.235*reduce
    rgb[:,:,2]=b-.050*reduce
    np.clip(rgb,0,1,out=rgb)
    color.image=pack_image('mira-v7-soft-cheek-albedo',data,Path(out))
    assert color.image.colorspace_settings.name=='sRGB'
    core=(cheek>.64)&(chroma>.17)
    assert core.sum()>500, 'No cheek tone was selected'
    after=rgb[:,:,0]-rgb[:,:,1]
    result={'atlas':[w,h],'editedTexels':int((reduce>.003).sum()),
            'medianCoreRedGreenBefore':round(float(np.median(chroma[core])),4),
            'medianCoreRedGreenAfter':round(float(np.median(after[core])),4),
            'upperCoreRedGreenBefore':round(float(np.quantile(chroma[core],.90)),4),
            'upperCoreRedGreenAfter':round(float(np.quantile(after[core],.90)),4),
            'maxAtlasLumaChange':round(float(np.max(reduce)*abs(-.765*.2126+.235*.7152-.050*.0722)),5),
            'normalPreserved':bool(bs.inputs['Normal'].is_linked)}
    return result
