"""Render phone-sized room reviews from the built room.blend using Blender only."""
import bpy, math, sys
from pathlib import Path
from mathutils import Vector
home=Path(__file__).resolve().parents[1]
s=bpy.context.scene
s.view_settings.exposure=-.47
s.cycles.samples=144
s.cycles.adaptive_threshold=.022
s.cycles.sample_clamp_indirect=2.2
s.cycles.sample_clamp_direct=4.0
s.render.resolution_x=390
s.render.resolution_y=844
s.render.resolution_percentage=100
s.render.image_settings.file_format='JPEG'
s.render.image_settings.quality=95
layer=s.view_layers[0]
layer.use_pass_diffuse_color=True
layer.use_pass_normal=True
layer.use_pass_object_index=True
s.use_nodes=True
ct=s.node_tree
ct.nodes.clear()
rl=ct.nodes.new('CompositorNodeRLayers')
d=ct.nodes.new('CompositorNodeBilateralblur')
d.iterations=1
d.sigma_space=.82
d.sigma_color=.05
ct.links.new(rl.outputs['Image'],d.inputs['Image'])
guide=ct.nodes.new('CompositorNodeMixRGB')
guide.inputs[0].default_value=.45
ct.links.new(rl.outputs['DiffCol'],guide.inputs[1])
ct.links.new(rl.outputs['Normal'],guide.inputs[2])
ct.links.new(guide.outputs['Image'],d.inputs['Determinator'])
title_mask=ct.nodes.new('CompositorNodeIDMask')
title_mask.index=17
title_mask.use_antialiasing=True
ct.links.new(rl.outputs['IndexOB'],title_mask.inputs[0])
title_region=ct.nodes.new('CompositorNodeDilateErode')
title_region.distance=2
ct.links.new(title_mask.outputs[0],title_region.inputs[0])
mix=ct.nodes.new('CompositorNodeMixRGB')
ct.links.new(title_region.outputs[0],mix.inputs[0])
ct.links.new(d.outputs['Image'],mix.inputs[1])
ct.links.new(rl.outputs['Image'],mix.inputs[2])
out=ct.nodes.new('CompositorNodeComposite')
ct.links.new(mix.outputs[0],out.inputs['Image'])
def aim(name,p,target,lens=None,ortho=None):
    o=bpy.data.objects[name]
    o.location=p
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    if lens is not None:o.data.lens=lens
    if ortho is not None:o.data.ortho_scale=ortho
    return o
overview=aim('room-01-overview',(-8.8,-11.4,8.5),(.04,.04,.57),ortho=22.5)
living=aim('room-02-living',(1.14,-2.52,2.0),(-2.05,-.46,.86),lens=17.0)
kitchen=aim('room-03-kitchen',(2.13,-1.80,2.18),(1.72,2.61,1.155),lens=20.25)
mat=bpy.data.materials.new('Review lettering, excluded from game GLB')
mat.use_nodes=True
nt=mat.node_tree; nt.nodes.clear()
em=nt.nodes.new('ShaderNodeEmission');em.inputs['Color'].default_value=(.82,.76,.63,1);em.inputs['Strength'].default_value=.95
output=nt.nodes.new('ShaderNodeOutputMaterial');nt.links.new(em.outputs[0],output.inputs[0])
created=[]
def label(name,body,loc,size,tracking):
    cr=bpy.data.curves.new(name,'FONT')
    cr.body=body;cr.size=size;cr.align_x='CENTER';cr.space_character=tracking
    ob=bpy.data.objects.new(name,cr);s.collection.objects.link(ob)
    ob.parent=overview;ob.location=loc;ob.pass_index=17
    ob.visible_diffuse=False;ob.visible_glossy=False;ob.visible_shadow=False;ob.visible_transmission=False
    ob.data.materials.append(mat);created.append(ob)
label('Review masthead','THE WINDOW ATELIER',(0,7.36,-1),.68,1.15)
label('Review masthead caption','COMPANION ROOM   /   MOBILE ENVIRONMENT',(0,6.65,-1),.232,1.14)
label('Review footer','01   /   OVERVIEW     •     48 326 TRIANGLES',(0,-6.56,-1),.248,1.10)
for o in [overview,living,kitchen]:
    for q in created:q.hide_render=(o!=overview)
    s.camera=o
    s.render.filepath=str(home/'status/review/assets'/(o.name+'.jpg'))
    bpy.ops.render.render(write_still=True)
for q in created:bpy.data.objects.remove(q,do_unlink=True)
s.camera=overview
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(home/'assets-src/room.blend'),compress=True)
