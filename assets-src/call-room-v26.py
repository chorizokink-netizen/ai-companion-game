"""Bake the real room behind the caller, with optical defocus (no runtime geometry)."""
from pathlib import Path
import bpy
import sys
from mathutils import Vector

s=bpy.context.scene
cam=bpy.data.objects.new('Video call camera',bpy.data.cameras.new('Small sensor'))
s.collection.objects.link(cam)
cam.location=(-1.85,-1.15,1.55)
cam.rotation_euler=(Vector((-1.77,2.89,1.43))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.lens=49
cam.data.dof.use_dof=True
cam.data.dof.focus_distance=.58
cam.data.dof.aperture_fstop=1.35
cam.data.dof.aperture_blades=8
s.camera=cam
bpy.data.objects['FloorLamp'].location += Vector((1.69,3.98,.0))
bpy.data.objects['Lamp bounce'].location += Vector((1.69,3.98,.0))
bpy.data.objects['Lamp bounce'].data.energy *= 2.45
bpy.data.objects['Window broad afternoon'].data.energy *= .36
s.render.engine='CYCLES'
s.cycles.samples=80
s.cycles.use_denoising=False
s.view_settings.exposure=-.68
s.render.resolution_x=510
s.render.resolution_y=708
s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG'
s.use_nodes=False
s.render.filepath=str(Path(sys.argv[sys.argv.index('--')+1]).resolve())
bpy.ops.render.render(write_still=True)

# A tiny original grain tile, kept static to avoid a full-screen changing filter.
from random import Random
rng=Random(26)
tile=bpy.data.images.new('Phone sensor grain',width=64,height=64,alpha=True)
pixels=[]
for _ in range(64*64):
    value=rng.uniform(.09,.91)
    pixels.extend((value,value,value,1))
tile.pixels.foreach_set(pixels)
tile.filepath_raw=str(Path(s.render.filepath).with_name('grain-v26.png'))
tile.file_format='PNG'
tile.save()
