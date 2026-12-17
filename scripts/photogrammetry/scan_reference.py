"""Orthographic scan-albedo projection and numeric registration reference (Blender)."""
import argparse,json,math,sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector

p=argparse.ArgumentParser()
p.add_argument('model',type=Path);p.add_argument('output',type=Path)
p.add_argument('--albedo',type=Path)
p.add_argument('--crop',type=float,help='Fit bounds using only vertices in this distance from the scan crown, in source units.')
p.add_argument('--size',type=int,default=480)
p.add_argument('--padding',type=float,default=1.07)
p.add_argument('--yaw',type=float,default=0,help='Orbit around vertical source axis in degrees.')
p.add_argument('--front',choices=['minus-y','plus-y'],default='minus-y')
p.add_argument('--orig-uv',action='store_true',help='Flip V for legacy direct three.js textures that retain WebGL default flipY.')
a=p.parse_args(sys.argv[sys.argv.index('--')+1:])

bpy.ops.wm.read_factory_settings(use_empty=True)
if a.model.suffix.lower()=='.obj':
    bpy.ops.wm.obj_import(filepath=str(a.model),forward_axis='NEGATIVE_Y',up_axis='Z')
else:
    bpy.ops.import_scene.gltf(filepath=str(a.model))
o=max((o for o in bpy.data.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
s=bpy.context.scene
vertices=np.asarray([o.matrix_world@v.co for v in o.data.vertices])
if a.crop:vertices=vertices[vertices[:,2]>vertices[:,2].max()-a.crop]
low=vertices.min(0);high=vertices.max(0);mid=(low+high)*.5
size=max((high-low)[[0,2]])*a.padding
if a.albedo:
    m=bpy.data.materials.new('Recorded diffuse');m.use_nodes=True;m.node_tree.nodes.clear()
    tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(a.albedo.resolve()))
    emit=m.node_tree.nodes.new('ShaderNodeEmission');m.node_tree.links.new(tex.outputs['Color'],emit.inputs['Color'])
    m.node_tree.links.new(emit.outputs[0],m.node_tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    if a.orig_uv:
        for uv in o.data.uv_layers.active.data:uv.uv.y=1-uv.uv.y
    o.data.materials.clear();o.data.materials.append(m)
    for poly in o.data.polygons:poly.material_index=0
else:
    for m in o.data.materials:
        if not (m and m.use_nodes):continue
        orig=next((x for x in m.node_tree.nodes if x.type=='BSDF_PRINCIPLED'),None)
        if not orig:continue
        dest=next(x for x in m.node_tree.nodes if x.type=='OUTPUT_MATERIAL')
        emit=m.node_tree.nodes.new('ShaderNodeEmission')
        source=orig.inputs['Base Color']
        if source.is_linked:m.node_tree.links.new(source.links[0].from_socket,emit.inputs['Color'])
        else:emit.inputs['Color'].default_value=source.default_value
        m.node_tree.links.new(emit.outputs[0],dest.inputs['Surface'])
side=-1 if a.front=='minus-y' else 1
q=math.radians(a.yaw)
direction=Vector((math.sin(q),side*math.cos(q),0))
bpy.ops.object.camera_add(location=Vector(mid)+direction*(size*4));camera=bpy.context.object
camera.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO';camera.data.ortho_scale=size;camera.data.clip_end=max(size*10,100);s.camera=camera
s.render.engine='CYCLES';s.cycles.samples=6;s.cycles.use_denoising=False
s.render.film_transparent=True
s.render.resolution_x=s.render.resolution_y=a.size;s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA';s.view_settings.view_transform='Standard'
s.render.filepath=str(a.output.resolve());bpy.ops.render.render(write_still=True)
cam=camera.matrix_world.to_3x3()
a.output.with_suffix('.json').write_text(json.dumps({'mid':mid.tolist(),'width':size,'camera':list(camera.location),
                 'side':side,'right':list(cam@Vector((1,0,0))),'up':list(cam@Vector((0,1,0))),
                 'inward':list(-direction),'raster':a.size}))
