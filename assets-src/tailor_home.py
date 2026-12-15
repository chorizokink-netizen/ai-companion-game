"""Tailor CC0 home mesh. blender -b wardrobe.blend --python assets-src/tailor_home.py -- raw."""
import sys
from pathlib import Path
import bpy,bmesh,numpy as np
from mathutils.bvhtree import BVHTree
out=Path(sys.argv[sys.argv.index('--')+1]);out.mkdir(parents=True,exist_ok=True)
hem=.63
def shorts(o,body,fitted):
    bm=bmesh.new();bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),dist=.00005,plane_co=(0,0,hem),plane_no=(0,0,1),clear_inner=True)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(o.data);bm.free()
    visible={tuple(round(c,6) for c in v.co) for v in fitted.data.vertices}
    fitted.data=body.data.copy()
    bm=bmesh.new();bm.from_mesh(fitted.data)
    buried=[f for f in bm.faces if min(v.co.z for v in f.verts)>hem+.015 and not all(tuple(round(c,6) for c in v.co) in visible for v in f.verts)]
    bmesh.ops.delete(bm,geom=buried,context='FACES');bm.to_mesh(fitted.data);bm.free()
def tailor(o,body,g):
    s=BVHTree.FromPolygons([v.co.copy() for v in body.data.vertices],[tuple(p.vertices) for p in body.data.polygons])
    top={i for p in o.data.polygons if p.material_index==1 for i in p.vertices}
    for v in o.data.vertices:
        p=v.co.copy();q,n,_,d=s.find_nearest(p);direction=(p-q).normalized()
        if d>.065:continue
        tee=v.index in top
        # The upper arm weights differ from the torso around the sleeves.
        # Maintain a soft ease pad in the exposed outer sleeve for seated poses.
        sleeve=max(0.,min(1.,(abs(p.x)-.175)/.052))*max(0.,min(1.,(p.z-1.15)/.070))
        target=.0065+.003*sleeve
        signed=(p-q).dot(n)
        if tee and sleeve>.05 and signed<target and d<.019:
            v.co+=n*(target-signed)*sleeve
            continue
        if direction.dot(n)<.5:
            if p.z>1.405 and abs(p.x)<.125 and v.index in top and d<.014:v.co+=n*(d+.0015)
            continue
        waist=max(0.,1.-abs(p.z-1.153)/.21)*max(0.,1.-max(0.,abs(p.x)-.15)/.075)
        floor=.007 if g=='M' else .006
        shrink=(.31+.46*waist if g=='M' else .23+.19*waist) if tee else (.59 if g=='M' else .46)
        if tee and p.z<1.01:shrink*=.65
        if tee:shrink*=1.-.6*sleeve
        v.co-=direction*max(0.,d-floor)*shrink
    o.data.update()
def knit(mat,g):
    p=mat.node_tree.nodes['Principled BSDF']
    n=p.inputs['Normal'].links[0].from_node
    tex=n.inputs['Color'].links[0].from_node
    name='Home '+g+' cotton folds and weave'
    im=bpy.data.images.get(name)
    if im is None:
        w,h=tex.image.size
        rgba=np.empty(w*h*4,dtype=np.float32);tex.image.pixels.foreach_get(rgba);rgba=rgba.reshape(h,w,4)
        yy,xx=np.mgrid[0:h,0:w];u,v=(xx+.5)/w,(yy+.5)/h
        x=2*np.pi*(122*u+np.sin(2*np.pi*144*v)*.12);y=2*np.pi*(144*v+np.sin(2*np.pi*122*u)*.12)
        warp=2*np.pi*(16*v+1.6*np.sin(2*np.pi*u*2.7)+5*u)
        gain=.053*(.63+.37*np.sin(2*np.pi*(u-v)*3))
        nx=(rgba[:,:,0]*2-1)*.92+.060*np.cos(x)*(.7+.3*np.sin(y))+gain*np.sin(warp)*.33
        ny=(rgba[:,:,1]*2-1)*.92+.064*np.cos(y)*(.7-.3*np.sin(x))+gain*np.sin(warp)
        norm=np.maximum(1.,np.sqrt(nx*nx+ny*ny)*1.01);nx/=norm;ny/=norm
        rgb=np.stack((.5+.5*nx,.5+.5*ny,.5+.5*np.sqrt(np.maximum(.001,1-nx*nx-ny*ny)),np.ones_like(nx)),axis=-1)
        im=bpy.data.images.new(name,w,h,alpha=False);im.colorspace_settings.name='Non-Color'
        im.pixels.foreach_set(rgb.astype(np.float32).ravel());im.update();im.pack()
    tex.image=im;n.inputs['Strength'].default_value=.79
    p.inputs['Roughness'].default_value=.89;p.inputs['Sheen Weight'].default_value=.10
for g,sex,body_name in [('F','woman','Female_Body'),('M','man','Male_Body')]:
    body=bpy.data.objects[body_name];garment=bpy.data.objects['Outfit_'+g+'_home'];fitted=bpy.data.objects['Skin_'+g+'_home']
    rig=next(m.object for m in body.modifiers if m.type=='ARMATURE')
    if g=='M':shorts(garment,body,fitted)
    tailor(garment,body,g)
    for mat in garment.data.materials:knit(mat,g)
    bpy.ops.object.select_all(action='DESELECT')
    for o in (rig,garment,fitted):o.hide_set(False);o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/f'outfit-{sex}-home.glb'),export_format='GLB',use_selection=True,
        export_animations=False,export_skins=True,export_morph=True,export_morph_normal=True,
        export_all_influences=False,export_texcoords=True,export_extras=True)
