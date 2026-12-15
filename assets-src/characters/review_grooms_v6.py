"""Blender-only front/profile/rear contact frames of native v6 card grooms.
blender -b /tmp/companion-grooms/strand-grooms-v6.blend --factory-startup \
  --python assets-src/characters/review_grooms_v6.py -- /tmp/groom-inspection
"""
import bpy
import math
from mathutils import Vector
from pathlib import Path
import sys
out=Path(sys.argv[sys.argv.index('--')+1]);out.mkdir(parents=True,exist_ok=True)
sc=bpy.context.scene
for ob in list(sc.objects):
    if ob.type in ('CAMERA','LIGHT'):bpy.data.objects.remove(ob,do_unlink=True)
bpy.ops.object.camera_add()
cam=bpy.context.object;sc.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=.525
def area(name,loc,at,energy,size,color):
    bpy.ops.object.light_add(type='AREA',location=loc)
    ob=bpy.context.object;ob.name=name;ob.data.energy=energy;ob.data.size=size;ob.data.color=color
    ob.rotation_euler=(Vector(at)-ob.location).to_track_quat('-Z','Y').to_euler()
area('Window',(-1.3,-1.7,2.4),(0,0,1.63),93,1.55,(1.,.88,.75))
area('Bounce',(1.0,-.8,1.8),(0,0,1.63),28,1.35,(.77,.86,1.))
area('Lamp',(.9,1.15,2.3),(0,0,1.63),84,1.24,(1.,.81,.61))
sc.world=bpy.data.worlds.new("Review ambient")
sc.world.color=(.27,.23,.22)
sc.render.engine='CYCLES'
sc.cycles.samples=10;sc.cycles.use_denoising=False
sc.render.resolution_x=390;sc.render.resolution_y=844;sc.render.resolution_percentage=100
sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=91
sc.view_settings.view_transform='AgX'
cards=[o for o in sc.objects if o.name.startswith(('Hair_F_','Hair_M_')) and o.type=='MESH']
sc.render.threads_mode='FIXED';sc.render.threads=4
# Preview the default brunette game tint on the authored white-label atlas.
hairmat=bpy.data.materials['Hair_V6_DryStrands']
n=hairmat.node_tree.nodes;l=hairmat.node_tree.links;dst=n.get('Principled BSDF').inputs['Base Color']
tex=dst.links[0].from_socket
shade=n.new('ShaderNodeMixRGB');shade.blend_type='MULTIPLY';shade.inputs[0].default_value=1
shade.inputs[2].default_value=(.24,.15,.105,1)
l.new(tex,shade.inputs[1]);l.new(shade.outputs[0],dst)
for hair in sorted(cards,key=lambda o:o.name):
    if len(sys.argv)>sys.argv.index('--')+2 and hair.name not in sys.argv[sys.argv.index('--')+2:]:continue
    gender='Male_' if hair.name.startswith('Hair_M_') else 'Female_'
    for ob in sc.objects:
        if ob.name.startswith(('Female_','Male_')):ob.hide_render=not ob.name.startswith(gender)
        if ob in cards:ob.hide_render=(ob!=hair)
    for label,yaw in (('front',0),('side',math.pi/2),('rear',math.pi)):
        target=Vector((0,-.02,1.62))
        cam.location=target+Vector((.73*math.sin(yaw),-.73*math.cos(yaw),.035))
        cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath=str(out/(hair.name+'-'+label+'.jpg'))
        bpy.ops.render.render(write_still=True)
