"""Blender-only, low-frequency cheek-to-stubble color feather for v7."""
from pathlib import Path
import numpy as np
from portrait_v2 import smooth
from portrait_v4 import face_atlas_xyz, pack_image


def apply_marko_tone(body, arm, objects, out):
    """Retouch the v6 diffuse atlas; preserve pores, geometry and material."""
    shader = next(n for n in body.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    node = shader.inputs['Base Color'].links[0].from_node
    image = node.image
    w, h = image.size
    xyz, island = face_atlas_xyz(body, w, h)
    x, y, z = np.moveaxis(xyz, -1, 0)
    ax = np.abs(x)

    # Follow the existing cheek contour in model space to work on both UV
    # islands. Ease the correction over a broad zone BELOW the old value
    # step, without lifting the bright clean cheek or coloring the nape.
    edge = 1.571 + 1.035*(ax - .041) + .0013*np.sin(71*x)
    d = z - edge
    span = np.where(d < -.009, .026, .014)
    feather = np.exp(-((d + .009) / span)**2)
    feather *= smooth(.025, .042, ax) * (1-smooth(.067, .086, ax))
    feather *= smooth(.032,.070,-y) * smooth(1.524,1.545,z) * island
    # Small additional lift lifts cool diffuse just under the side cheek,
    # leaving a shallow natural tonal fall toward the dense chin follicles.
    lower_side = (np.exp(-((z-1.553)/.019)**2) * smooth(.032,.054,ax) *
                  (1-smooth(.066,.082,ax)) * smooth(.042,.077,-y) * island)
    correction = (feather[:,:,None] * np.array([.046, .022, .010],dtype=np.float32) +
                  lower_side[:,:,None] * np.array([.012, .006, .002],dtype=np.float32))

    rgba=np.empty((h,w,4),dtype=np.float32)
    image.pixels.foreach_get(rgba.ravel())
    # Add a smooth broad color field rather than blur/desaturate the map:
    # in the valid range this preserves the local v6 stubble/pores contrast.
    rgba[:,:,:3]=np.clip(rgba[:,:,:3]+correction,0.,1.)
    node.image=pack_image('marko-v7-feathered-cheek', rgba, Path(out))
    assert node.image.colorspace_settings.name == 'sRGB'
    assert np.count_nonzero(feather>.20)>500
    return {'cheekFeatherTexels':int(np.count_nonzero(feather>.20)),
            'maximumRedCorrection':round(float(correction[:,:,0].max()),5),
            'textureOnly':True}
