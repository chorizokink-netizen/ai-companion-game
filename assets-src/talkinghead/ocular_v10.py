"""Blender-only eye finishing for both TalkingHead portraits."""
from pathlib import Path
import numpy as np
from portrait_v4 import face_atlas_xyz, pack_image


def _ramp(lo,hi,value):
    q=np.clip((value-lo)/(hi-lo),0.,1.)
    return q*q*(3.-2.*q)


def _texture(obj):
    m=obj.data.materials[0]
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    node=bs.inputs['Base Color'].links[0].from_node
    image=node.image
    w,h=image.size
    rgba=np.empty((h,w,4),dtype=np.float32)
    image.pixels.foreach_get(rgba.ravel())
    return node,rgba


def apply_ocular_v10(body, arm, objects, out, cast):
    """Add lid occlusion to the globe and small tear-duct highlights to skin."""
    eye=next(o for o in objects if o.name.endswith('_Eyes'))
    out=Path(out)
    node,atlas=_texture(eye)
    h,w,_=atlas.shape
    u,v=np.meshgrid(np.linspace(-1.,1.,w),np.linspace(-1.,1.,h))
    radial=np.sqrt(u*u+v*v)
    sclera=_ramp(.42,.54,radial)
    # A soft warm-neutral shade under the upper lashes, painted into the
    # diffuse iris/sclera atlas so the game's Lambert path keeps it. Avoid
    # a hard line that would move with the imported ocular UV orientation.
    curve=v-.085*u*u
    lid=_ramp(.10,.63,curve)*(.16+.13*sclera)
    rgb=atlas[:,:,:3]
    tint=np.array([.59,.55,.53],dtype=np.float32)
    rgb*=1-lid[:,:,None]*(1-tint)
    # Keep one existing optical reflection, slightly softened rather than
    # adding a second competing white spot to the pupil.
    window=np.exp(-((u+.145)/.046)**2-((v-.174)/.054)**2)
    rgb*=1-.09*window[:,:,None]
    node.image=pack_image(cast+'-v10-upper-lid-shade',atlas,out)

    skin,pigment=_texture(body)
    sh,sw,_=pigment.shape
    coord,covered=face_atlas_xyz(body,sw,sh)
    x,y,z=np.moveaxis(coord,-1,0)
    ax=np.abs(x)
    cx=.0180 if cast=='mira' else .0194
    cz=1.6310 if cast=='mira' else 1.6335
    depth=_ramp(.120,.134,-y)*covered
    caruncle=np.exp(-((ax-cx)/.0019)**2-((z-cz)/.00115)**2)*depth
    # Underlying warm lacrimal rim is diffuse; reflected light sits only
    # in the small moist center and will be hidden by the eyelid on blink.
    tint=np.array([.62,.365,.325],dtype=np.float32)
    mix=caruncle*.33
    pigment[:,:,:3]=pigment[:,:,:3]*(1-mix[:,:,None])+tint*mix[:,:,None]
    glint=np.exp(-((ax-cx-.00031)/.00078)**2-((z-cz-.00028)/.00055)**2)*depth
    mix=glint*.49
    soft=np.array([.89,.875,.84],dtype=np.float32)
    pigment[:,:,:3]=pigment[:,:,:3]*(1-mix[:,:,None])+soft*mix[:,:,None]
    skin.image=pack_image(cast+'-v10-tear-duct-albedo',pigment,out)
    assert np.count_nonzero(caruncle>.20)>6
    assert np.count_nonzero(glint>.20)>0
    return {'lidMapSize':[w,h],'lidPeakMultiplicativeLumaDrop':round(float(lid.max())*.44,4),
            'tearDuctTexels':int(np.count_nonzero(caruncle>.2)),
            'wetCoreTexels':int(np.count_nonzero(glint>.2)),
            'paintedOnly':True}
