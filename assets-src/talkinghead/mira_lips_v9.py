"""Blender-only correction for Mira's opened-lip and oral lining pigment."""
from pathlib import Path
import numpy as np
from portrait_v4 import face_atlas_xyz, pack_image


def _ramp(lo,hi,value):
    q=np.clip((value-lo)/(hi-lo),0.,1.)
    return q*q*(3.-2.*q)


def apply_mira_lips(body, arm, objects, out):
    """Update baked lip/liner and tongue pigment; touch no geometry or keys."""
    bs=next(n for n in body.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    node=bs.inputs['Base Color'].links[0].from_node
    image=node.image
    w,h=image.size
    points,cover=face_atlas_xyz(body,w,h)
    x,y,z=np.moveaxis(points,-1,0)
    rgba=np.empty((h,w,4),dtype=np.float32)
    image.pixels.foreach_get(rgba.ravel())
    rgb=rgba[:,:,:3]
    r,g,b=np.moveaxis(rgb.copy(),-1,0)
    chroma=r-g

    # The opened O uncovers liner texels hidden at rest. In the approved
    # bitmap these can have a .40–.44 red/green gap, about twice the visible
    # rest-lip pigment. Work in registered Blender model-space coordinates
    # to avoid overwriting the surrounding approved complexion.
    mouth=cover*(1-_ramp(.027,.039,np.abs(x)))*_ramp(1.539,1.553,z)
    mouth*=1-_ramp(1.582,1.599,z)
    mouth*=_ramp(.067,.093,-y)
    internal=(1-_ramp(.129,.151,-y))*_ramp(.255,.346,chroma)
    target=.246-.075*internal
    reduce=mouth*_ramp(.215,.275,chroma)*np.maximum(0,chroma-target)*.91
    # Attenuate only the red excess and keep the external lip's soft
    # pigment and diffuse luma. Actual inner lining reads darker and less
    # magenta when more area is revealed by the surprise morph.
    recess=1.-.15*internal*mouth
    rgb[:,:,0]=(r-.78*reduce)*recess
    rgb[:,:,1]=(g+.22*reduce)*recess
    rgb[:,:,2]=(b+.025*reduce)*recess
    np.clip(rgb,0.,1.,out=rgb)
    strong=(mouth>.66)&(chroma>.29)
    assert np.count_nonzero(strong)>1000
    node.image=pack_image('mira-v9-lip-inner-liner',rgba,Path(out))
    assert node.image.colorspace_settings.name=='sRGB'

    tongue=next(o for o in objects if o.name=='Tongue')
    shade=next(n for n in tongue.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    base=shade.inputs['Base Color']
    assert not base.is_linked
    old=tuple(base.default_value)
    base.default_value=(.084,.027,.030,1.)
    return {'editedAtlasTexels':int(np.count_nonzero(reduce>.003)),
            'coreRedGreenBefore':round(float(np.median(chroma[strong])),4),
            'coreRedGreenAfter':round(float(np.median((rgb[:,:,0]-rgb[:,:,1])[strong])),4),
            'tongueBaseBefore':list(old),'tongueBaseAfter':list(base.default_value),
            'textureAndTonguePigmentOnly':True}
