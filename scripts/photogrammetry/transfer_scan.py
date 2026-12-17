"""Fit an aligned photogrammetry crop to Rocketbox and retain all transported blendshapes.

Run in Blender 4.3+: blender -b -t 4 -P transfer_scan.py -- candidate.json
Config stores references produced by the same orthographic projection and pixel landmarks.
No synthetic skin or face texture is produced: photo color is sampled from the
licensed scan's surface, then composited onto the existing rig's UV atlas.
"""
import argparse,json,sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

P=argparse.ArgumentParser()
P.add_argument("config",type=Path)
args=P.parse_args(sys.argv[sys.argv.index("--")+1:])
cfg=json.loads(args.config.read_text())

def smooth(lo,hi,x):
    val=np.clip((x-lo)/(hi-lo),0,1); return val*val*(3-2*val)

def load(path):
    existing=set(bpy.data.objects)
    if path.lower().endswith((".glb",".gltf")):
        bpy.ops.import_scene.gltf(filepath=path)
    elif path.lower().endswith(".obj"):
        bpy.ops.wm.obj_import(filepath=path,forward_axis=cfg.get("obj_forward","NEGATIVE_Z"),up_axis=cfg.get("obj_up","Y"))
    else:
        raise ValueError(f"Unsupported model: {path}")
    return max((o for o in bpy.data.objects if o not in existing and o.type=="MESH"),key=lambda o:len(o.data.vertices))

def front_xy(p,fr):
    x,y,z=p
    return np.array([.5+(x-fr["mid"][0])/fr["width"],.5-(z-fr["mid"][2])/fr["width"]])

def world_xz(uv,fr):
    x,v=uv
    return fr["mid"][0]+(x-.5)*fr["width"],fr["mid"][2]-(v-.5)*fr["width"]

def tps_kernel(d2):return d2*np.log(np.maximum(d2,1e-12))

def tps(source,target):
    n=len(source); aff=np.c_[np.ones(n),source]
    K=tps_kernel(np.sum(np.square(source[:,None]-source[None,:]),2))
    system=np.block([[K+1e-5*np.eye(n),aff],[aff.T,np.zeros((3,3))]])
    weights=np.linalg.solve(system,np.r_[target,np.zeros((3,2))])
    def warp(uv):
        k=tps_kernel(np.sum(np.square(uv[None,:]-source),1))
        return np.r_[k,1,uv]@weights
    return warp

def raster_data(image):
    if image.channels != 4: raise ValueError(f"Expected RGBA-backed Blender image: {image.name}")
    w,h=image.size
    colors=np.empty((h,w,4),dtype=np.float32); image.pixels.foreach_get(colors.reshape(-1))
    return colors

def from_pixels(path):
    im=bpy.data.images.load(str(path),check_existing=False)
    return raster_data(im)

def image_bilinear(image,uv):
    h,w,_=image.shape
    x=np.clip(uv[...,0]*w-.5,0,w-1.0001)
    y=np.clip(uv[...,1]*h-.5,0,h-1.0001)
    xx=x.astype(np.int32); yy=y.astype(np.int32)
    dx=(x-xx)[...,None];dy=(y-yy)[...,None]
    return (image[yy,xx]*(1-dx)+image[yy,xx+1]*dx)*(1-dy)+(image[yy+1,xx]*(1-dx)+image[yy+1,xx+1]*dx)*dy

def write_pixels(name,pixels,path):
    h,w,_=pixels.shape
    out=bpy.data.images.new(name,width=w,height=h,alpha=True)
    pixels=np.ascontiguousarray(np.clip(pixels,0,1), dtype=np.float32)
    # Byte images assign already display-encoded sRGB values through .pixels.
    out.colorspace_settings.name="sRGB"
    out.pixels.foreach_set(pixels.reshape(-1))
    out.filepath_raw=str(path);out.file_format="PNG";out.save();out.pack()
    return out

bpy.ops.wm.read_factory_settings(use_empty=True)
donor=load(cfg["donor"])
armature=next(o for o in bpy.data.objects if o.type=="ARMATURE")
photo=load(cfg["scan"])
bpy.context.view_layer.update()
fr=cfg["donor_frame"]; sr=cfg["scan_frame"]
donor_points=np.array(cfg["donor_landmarks"],dtype=np.float64)/fr.get("raster",480)
photo_points=np.array(cfg["scan_landmarks"],dtype=np.float64)/sr.get("raster",480)
if donor_points.shape != photo_points.shape or len(donor_points)<8:raise ValueError("Provide at least 8 correspondence points")
warp=tps(donor_points,photo_points)
photo_tris=[tuple(t.vertices) for t in (photo.data.calc_loop_triangles() or photo.data.loop_triangles)]
scan_bvh=BVHTree.FromPolygons([photo.matrix_world@v.co for v in photo.data.vertices],photo_tris,all_triangles=True)
verts=donor.data.vertices
keys=donor.data.shape_keys.key_blocks
head_slot=next(i for i,m in enumerate(donor.data.materials) if m.name=="Rocketbox_Head")
head_m=donor.data.materials[head_slot]; head_shader=next(n for n in head_m.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
head_tex=next(n for n in head_m.node_tree.nodes if n.type=="TEX_IMAGE" and n.image and n.image.colorspace_settings.name=="sRGB")
head_shader.inputs["Roughness"].default_value=.64

# Keep morphs, skin weights and animated eye/teeth geometry linked to the donor rig.
# Fit only the photo-facing skin. The closed-eye source case protects the donor's
# moving lids, eye geometry, tearline and contour at the edge of each socket.
eye_mask=cfg.get("eye_mask",True)
eye_centers=cfg.get("eye_centers",[donor_points[0].tolist(),donor_points[1].tolist()])
center=np.asarray(cfg.get("mask_center",[.5,.57]))
radii=np.asarray(cfg.get("mask_radii",[.32,.37]))
radii=np.maximum(radii,.03)
fuzz=cfg.get("edge_falloff",.23)
mouth=np.asarray(cfg.get("mouth_guard",[.5,.73])); mouth_radii=np.asarray(cfg.get("mouth_radii",[.11,.056]))
def screen_weight(uv):
    e=np.sqrt(np.sum(np.square((uv-center)/radii),axis=-1))
    w=1-smooth(1-fuzz,1,e)
    if eye_mask:
        for c in eye_centers:
            d=np.sqrt(np.sum(np.square((uv-np.array(c))/np.array([.067,.040])),axis=-1))
            w=w*smooth(.90,1.52,d)
    oral_distance=np.sqrt(np.sum(np.square((uv-mouth)/mouth_radii),axis=-1))
    return w*smooth(.87,1.40,oral_distance)

n=len(verts)
all_world=np.array([donor.matrix_world@v.co for v in verts])
proj=np.array([front_xy(v,fr) for v in all_world])
photo_proj=np.array([warp(x) for x in proj])
head_i=sorted({v for poly in donor.data.polygons if poly.material_index==head_slot for v in poly.vertices})
depth_norm=np.zeros(n)
scan_direction=Vector((0,1 if sr.get("side",-1)<0 else -1,0))
cam_y=sr["camera"][1]
def scan_hit(uv):
    x,z=world_xz(uv,sr)
    return scan_bvh.ray_cast(Vector((x,cam_y,z)),scan_direction,sr["width"]*8)
# Compare relative depth around forehead and upper cheeks instead of translating a
# full-person scan to the donor's floor height. Robust median excludes nose tip.
donor_candidates=[]
for k in head_i:
    uv=proj[k]
    if .34<uv[0]<.66 and .34<uv[1]<.69 and float(screen_weight(uv))>.90:
        hit=scan_hit(photo_proj[k])[0]
        if hit is not None:donor_candidates.append((k,hit.y))
if len(donor_candidates)<20:raise ValueError("Scan and donor reference cameras do not overlap")
sx=np.linalg.norm(donor_points[0]-donor_points[1])*fr["width"]
tx=np.linalg.norm(photo_points[0]-photo_points[1])*sr["width"]
depth_scale=sx/tx
photo_depth_offset=float(np.median([all_world[k,1]-y*depth_scale for k,y in donor_candidates]))
face_depth=float(np.quantile(all_world[head_i,1],.28))
fit=np.zeros(n)
for k in head_i:
    uv=proj[k]
    weight=float(screen_weight(uv))*float(1-smooth(face_depth+.030,face_depth+.096,all_world[k,1]))
    depth_norm[k]=weight
    if weight<.002:continue
    where,normal,tri,distance=scan_hit(photo_proj[k])
    if where is None:continue
    # Guard local mouth/eyelid wrapping even if the neutral scan was not fully closed.
    d=(where.y*depth_scale+photo_depth_offset)-all_world[k,1]
    d=float(np.clip(d,-.019,.019))
    fit[k]=d*weight*cfg.get("shape_strength",.72)
# Respect all unchanged exported skin frame transforms; add the same local offset
# to every basis/morph so original normalized ARKit and viseme deltas are preserved.
inverse_lin=donor.matrix_world.to_3x3().inverted()
for key in keys:
    for k in head_i:
        if fit[k]:
            key.data[k].co+=inverse_lin@Vector((0,fit[k],0))

# Rasterize projected *scan color* into the existing Rocketbox UVs. Projection
# source is a real high-res Blender orthographic render with its original material
# texture sent through Emission and transparent background; no scene lighting is baked.
scan_color=from_pixels(cfg["scan_albedo_render"])
old_color=raster_data(head_tex.image)
size=cfg.get("atlas_size",2048)
x,y=np.meshgrid(np.linspace(.5/size,1-.5/size,size),np.linspace(.5/size,1-.5/size,size))
output=image_bilinear(old_color,np.stack([x,y],axis=-1)).astype(np.float32)
donor.data.calc_loop_triangles()
u0=donor.data.uv_layers.active.data
counts=0; modified=np.zeros((size,size),np.float32)
for tri in donor.data.loop_triangles:
    if tri.material_index!=head_slot or max(depth_norm[k] for k in tri.vertices)<.002:continue
    uv=np.asarray([u0[i].uv for i in tri.loops],dtype=np.float64)*size
    lo=np.maximum(0,np.floor(uv.min(0)).astype(int)); hi=np.minimum(size-1,np.ceil(uv.max(0)).astype(int))
    if (hi<=lo).any():continue
    i,j=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1))
    try: op=np.linalg.inv(np.transpose(np.stack((uv[0]-uv[2],uv[1]-uv[2]))))
    except np.linalg.LinAlgError: continue
    a,b=np.einsum("ab,bij->aij",op,np.stack((i+.5-uv[2,0],j+.5-uv[2,1])))
    c=1-a-b
    mask=(np.minimum(np.minimum(a,b),c)>=-.002)
    if not mask.any():continue
    ids=np.asarray(tri.vertices)
    p=np.asarray([a[mask],b[mask],c[mask]]).T
    target=p@proj[ids]
    source=p@photo_proj[ids];source[:,1]=1-source[:,1]
    sample=image_bilinear(scan_color,source)
    weight=(screen_weight(target) if eye_mask else 1)*np.clip(p@depth_norm[ids],0,1)
    weight=np.clip(weight*sample[:,3]*cfg.get("texture_strength",.95),0,1)
    ii=i[mask];jj=j[mask]
    current=output[jj,ii]
    weight=np.maximum(0,weight-modified[jj,ii]); modified[jj,ii]+=weight
    # Match broad skin exposure/chroma to the adjacent animated material,
    # retaining the scan's local texture and not painting lips/intact eye surfaces.
    original=current[:,:3]
    recorded=sample[:,:3]
    luma=np.array([.213,.715,.072])
    original_luma=(original@luma)[:,None]
    recorded_luma=(recorded@luma)[:,None]
    lum=np.clip(recorded_luma-original_luma,-.15,.15)*cfg.get("scan_luma",.62)
    tone=original_luma+lum+(original-original_luma)*.66+(recorded-recorded_luma)*.34
    current[:,:3]+=weight[:,None]*(tone-current[:,:3])
    output[jj,ii]=current
    counts+=sum(weight>.1)

if counts<size*size*.012:raise ValueError(f"Only {counts} useful photogrammetry texels produced")
out=Path(cfg["output"]).resolve();out.parent.mkdir(parents=True,exist_ok=True)
head_tex.image=write_pixels("Scan_Projection_Albedo_2K",output,out.with_suffix(".albedo.png"))

# Export only the unchanged donor armature + avatar, not the scan mesh or any
# importer-generated custom bone shape. Source contribution stays in fitted
# geometry/texture; skeleton and card hair retain their licensed original terms.
bpy.ops.object.select_all(action="DESELECT")
donor.select_set(True);armature.select_set(True)
bpy.context.view_layer.objects.active=donor
bpy.ops.export_scene.gltf(filepath=str(out),export_format="GLB",use_selection=True,
    export_animations=False,export_morph=True,export_morph_normal=False,export_morph_tangent=False)
print(json.dumps({"glb":str(out),"bytes":out.stat().st_size,"shape_keys":len(keys)-1,
    "fitted_vertices":int(np.count_nonzero(abs(fit)>.00025)),"max_fit_mm":float(np.abs(fit).max()*1000),
    "photo_texels":int(counts),"texture_px":size,"relative_depth_scale":depth_scale,"depth_offset":photo_depth_offset}))
