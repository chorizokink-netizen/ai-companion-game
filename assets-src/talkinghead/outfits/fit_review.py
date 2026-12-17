import bpy,sys,struct,json,math,bmesh
from mathutils import Vector,Quaternion,Matrix,Euler
from pathlib import Path
src,garment,output,style= sys.argv[sys.argv.index('--')+1:][:4]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
shirt=bpy.data.objects['Outfit_M_sport'];m=shirt.data
b=bmesh.new();b.from_mesh(m);bmesh.ops.delete(b,geom=[f for f in b.faces if f.material_index==1],context='FACES');b.to_mesh(m);b.free()
bpy.data.objects['Marko_Crewneck_Binding'].hide_render=True
bpy.ops.import_scene.gltf(filepath=garment)
outfit=next(o for o in bpy.context.scene.objects if o.name.startswith('Marko_Top_'))
old=outfit.parent;outfit.parent=arm
for m in outfit.modifiers:
 if m.type=='ARMATURE':m.object=arm
if old and old!=arm:bpy.data.objects.remove(old,do_unlink=True)
b=bpy.context.scene
b.render.engine='CYCLES';b.cycles.samples=10;b.cycles.use_denoising=False;b.cycles.max_bounces=4
b.render.resolution_x=510;b.render.resolution_y=630;b.render.resolution_percentage=100
b.view_settings.view_transform='AgX';b.render.image_settings.file_format='PNG'
b.world=bpy.data.worlds.new('Studio');b.world.use_nodes=True;b.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.235,.265,.32,1);b.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.49
def area(loc,target,p,size,col):
 data=bpy.data.lights.new('Softbox','AREA');data.energy=p;data.shape='DISK';data.size=size;data.color=col
 o=bpy.data.objects.new('Softbox',data);b.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
area((-.85,-1.25,2.4),(0,0,1.3),80,2.2,(1,.87,.7));area((.72,-.52,1.75),(0,0,1.1),29,1.2,(.71,.86,1));area((.0,.38,2.3),(0,0,1.1),45,.9,(1,.99,.82))
bpy.ops.object.camera_add(location=(0,-1.9,1.4));cam=bpy.context.object;b.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=.76
def view(loc,target):cam.location=loc;cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler()
def aim(parent,child,goal):
 b0=arm.pose.bones[parent];c=arm.pose.bones[child];ov=c.head-b0.head;nv=Vector(goal)-b0.head
 delta=ov.rotation_difference(nv)
 mm=delta.to_matrix().to_4x4()@b0.matrix;mm.translation=b0.head;b0.matrix=mm;bpy.context.view_layer.update()
for sign,side in [(1,'Left'),(-1,'Right')]:
 p=arm.pose.bones[side+'Arm'].head
 aim(side+'Arm',side+'ForeArm',(p.x+sign*.10,p.y+.01,p.z-.235))
 mid=arm.pose.bones[side+'ForeArm'].head
 aim(side+'ForeArm',side+'Hand',(mid.x+sign*.045,mid.y-.03,mid.z-.245))
def draw(mode,loc,target):
 view(loc,target);b.render.filepath=str(Path(output)/f'{style}-{mode}.png');bpy.ops.render.render(write_still=True)
draw('front',(0,-1.9,1.38),(0,0,1.38))
draw('back',(.77,1.83,1.43),(0,0,1.40))
saved={}
for sign,side in [(1,'Left'),(-1,'Right')]:
 p=arm.pose.bones[side+'Shoulder'];saved[side]=p.matrix.copy()
 transform=Matrix.Rotation(-sign*.22,4,'Y')@p.matrix
 transform.translation=p.head;p.matrix=transform
bpy.context.view_layer.update()
draw('shrug',(0,-1.9,1.38),(0,0,1.38))
for side,m in saved.items():arm.pose.bones[side+'Shoulder'].matrix=m
bpy.context.view_layer.update()
right=arm.pose.bones['RightArm'].head
aim('RightArm','RightForeArm',(-.22,-.157,1.23))
aim('RightForeArm','RightHand',(-.115,-.100,1.60))
draw('wave',(-.26,-1.9,1.38),(0,0,1.38))
