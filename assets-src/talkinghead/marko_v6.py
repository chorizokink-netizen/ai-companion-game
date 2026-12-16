"""Blender-only finish for Marko: UV-painted facial grain and asymmetric fit."""
from pathlib import Path
import bpy
import numpy as np
from portrait_v2 import smooth
from portrait_v4 import face_atlas_xyz, pack_image


def _paint_skin(body, out):
    bs = next(n for n in body.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    node = bs.inputs['Base Color'].links[0].from_node
    image = node.image
    w, h = image.size
    xyz, island = face_atlas_xyz(body, w, h)
    x, y, z = np.moveaxis(xyz, -1, 0)
    ax = np.abs(x)
    rng = np.random.default_rng(746108)
    tex = np.empty((h, w, 4), dtype=np.float32)
    image.pixels.foreach_get(tex.ravel())
    rgb = tex[:, :, :3]

    # Rebalance the old continuous gray beard tone but retain its broad
    # cheekbone and jaw shading. This is painted into albedo for Lambert.
    jaw = (island * smooth(1.495, 1.533, z) *
           (1 - smooth(1.555 + .18*ax, 1.585 + .17*ax, z)) *
           smooth(.060, .131, -y))
    mouth_guard = 1 - (1 - smooth(.022, .037, ax)) * smooth(1.550, 1.563, z)
    jaw *= mouth_guard
    neutral = np.stack((.030*jaw, .017*jaw, .006*jaw), axis=-1)
    rgb[:] = np.clip(rgb + neutral, 0, 1)

    # Root positions are stratified in UV space to avoid both a regular dot
    # grid and a high-frequency noisy blanket. The small elliptical stroke
    # changes direction across the jaw; guard lips, lids, nostrils and ears.
    edge = 1.557 + .42*ax + .0021*np.sin(x*109)
    cheek = (island * smooth(.012, .038, -y) * smooth(1.510, 1.531, z) *
             (1-smooth(edge-.013, edge+.004, z)) * mouth_guard *
             (1-smooth(.071, .090, ax)))
    chin = (island * smooth(.095,.130,-y) * smooth(1.510,1.533,z) *
            (1-smooth(1.543,1.559,z)) * (1-smooth(.023,.055,ax)))
    mustache = (island * smooth(.130,.151,-y) * smooth(1.570,1.579,z) *
                (1-smooth(1.585,1.592,z)) * (1-smooth(.017,.028,ax)) *
                smooth(.002,.006,ax))
    beard = np.maximum(cheek*.75, np.maximum(chin, mustache*.57))
    # Compressed WebP preserves the 1–3 texel taper, and the longer sparse
    # tips remain readable when the full portrait is downsampled.
    def stamps(cell, across, along, seed, directional):
        prng = np.random.default_rng(seed)
        yy, xx = np.ogrid[:h, :w]
        iy, ix = yy//cell, xx//cell
        shape=(int(iy.max())+1,int(ix.max())+1)
        cx=prng.uniform(.22,.78,shape)[iy,ix]*cell
        cy=prng.uniform(.22,.78,shape)[iy,ix]*cell
        dx=xx%cell-cx
        dy=yy%cell-cy
        a=prng.uniform(-.48,.48,shape)[iy,ix]
        if directional:
            a+=np.sign(x)*.48
        u=dx*np.cos(a)-dy*np.sin(a)
        v=dx*np.sin(a)+dy*np.cos(a)
        intensity=prng.uniform(.28,1,shape)[iy,ix]
        return intensity*np.exp(-(u/across)**2-(v/along)**2)

    root = stamps(5, .82, 1.40, 448278, True)
    finer = stamps(3,.51,.73,448561,True)
    intensity = beard * (.51*root + .22*finer)
    # Pigment is translucent dark brown rather than a uniform black field.
    pigment = np.array([.135,.098,.077],dtype=np.float32)
    rgb[:] = rgb*(1-intensity[:,:,None]) + pigment*intensity[:,:,None]
    skin_mask = (island * smooth(.078,.106,-y) * smooth(1.524,1.548,z) *
                 (1-smooth(1.691,1.726,z)))
    lids = np.exp(-((z-1.634)/.011)**2-((ax-.033)/.025)**2)
    lips = np.exp(-((z-1.563)/.011)**2-(ax/.027)**4)
    micro = skin_mask*(1-.82*lids)*(1-.91*lips)*(1-.57*beard)
    pits=stamps(4,.70,.79,91450,False)
    highlight=stamps(6,.86,1.21,98218,False)
    mottle=(np.sin(x*772+z*227)*np.sin(z*843-y*384))*.0050
    pores=micro*(-.089*pits+.046*highlight+mottle)
    rgb[:] = np.clip(rgb*(1+pores[:,:,None]),0,1)
    node.image=pack_image('marko-v6-skin-and-actual-stubble',tex,Path(out))
    assert node.image.colorspace_settings.name == 'sRGB'
    assert np.count_nonzero(intensity>.075)>700
    bs.inputs['Roughness'].default_value=.635
    bs.inputs['Metallic'].default_value=0.
    # Soft, neutral tangent detail complements the Lambert-safe diffuse
    # pattern without changing the existing moderate normal multiplier.
    if bs.inputs['Normal'].is_linked:
        normal=bs.inputs['Normal'].links[0].from_node
        tex_node=normal.inputs['Color'].links[0].from_node
        ni=tex_node.image
        nw,nh=ni.size
        px=np.empty((nh,nw,4),dtype=np.float32)
        ni.pixels.foreach_get(px.ravel())
        rr=(pores-.13*intensity)[::h//nh,::w//nw][:nh,:nw]
        dy,dx=np.gradient(rr)
        px[:,:,0]=np.clip(px[:,:,0]-dx*.52,0,1)
        px[:,:,1]=np.clip(px[:,:,1]-dy*.52,0,1)
        tex_node.image=pack_image('marko-v6-portrait-normal',px,Path(out),True)
    return {'diffuseFollicleTexels':int(np.count_nonzero(intensity>.075)),
            'portraitPoreTexels':int(np.count_nonzero(np.abs(pores)>.012)),
            'maximumStrokeMix':round(float(intensity.max()),4)}


def _asymmetric_rest(obj):
    key = obj.data.shape_keys
    if not key:
        return 0.
    p = np.array([tuple(v.co) for v in key.key_blocks[0].data])
    x,y,z = p.T
    mask=smooth(.087,.132,-y)*(1-smooth(.049,.074,np.abs(x)))
    mouth=np.exp(-((z-1.563)/.016)**2-((x-.023)/.018)**2)*mask
    nostril=np.exp(-((z-1.591)/.015)**2-((x+.015)/.014)**2)*mask
    brow=np.exp(-((z-1.647)/.0095)**2-((x+.036)/.023)**2)*mask
    cheek=np.exp(-((z-1.604)/.024)**2-((x-.052)/.027)**2)*mask
    delta=np.stack((.00075*nostril, -.0009*cheek-.00045*nostril,
                    .00115*mouth+.00122*brow-.00057*nostril),axis=1)
    # Apply the same world-local offset to every stored key, preserving
    # every existing neutral-to-viseme/blink delta exactly.
    new=np.empty(len(p)*3,dtype=np.float32)
    for block in key.key_blocks:
        block.data.foreach_get('co', new)
        new+=delta.astype(np.float32).ravel()
        block.data.foreach_set('co',new)
    obj.data.update()
    return float(np.linalg.norm(delta,axis=1).max())


def apply_marko(body, arm, objects, out):
    """Edit a decoded v5 import. Returns QA metrics; updates objects in place."""
    stats=_paint_skin(body,out)
    stats['asymmetryMm']={}
    for obj in [body,*(o for o in objects if o.name.endswith(('_Brows','_Lashes','_Teeth')) or o.name=='Tongue')]:
        stats['asymmetryMm'][obj.name]=round(1000*_asymmetric_rest(obj),3)
    # The surface-painted roots now follow the real skin and all morphs
    # exactly. Remove the old translucent decal to avoid a second gray veil.
    beard=next((o for o in objects if 'Male_Beard' in o.name),None)
    assert beard
    objects.remove(beard)
    bpy.data.objects.remove(beard,do_unlink=True)
    stats['removedOldBeardDecal']=True
    return stats
