"""Optional local review helper, run via build_mira_outfits.py -- ... --preview."""
import bpy, math, os,json,numpy as np
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
bpy.data.objects['Mira_Neckline_Seam'].hide_render=True
if 'Icosphere' in bpy.data.objects:bpy.data.objects['Icosphere'].hide_render=True
ref.hide_render=True
sc=bpy.context.scene
sc.render.engine='CYCLES';sc.cycles.samples=37;sc.cycles.use_denoising=False
sc.render.resolution_x=370;sc.render.resolution_y=472;sc.render.resolution_percentage=100
sc.world.use_nodes=True;sc.world.node_tree.nodes.get('Background').inputs[0].default_value=(.24,.26,.29,1);sc.world.node_tree.nodes.get('Background').inputs[1].default_value=.48
def point(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def lamp(name,xyz,w,color,r):
 data=bpy.data.lights.new(name,'AREA');data.energy=w;data.color=color;data.shape='DISK';data.size=r;ob=bpy.data.objects.new(name,data);sc.collection.objects.link(ob);ob.location=xyz;point(ob,(0,0,1.43))
lamp('Room key',(-.69,-1.3,2.25),125,(1,.90,.77),1.25)
lamp('Window fill',(1.0,-.8,1.92),95,(.77,.87,1),1.2)
lamp('Room kicker',(0,1.2,1.8),52,(1,.79,.64),.8)
c=bpy.data.cameras.new('Outfit chest-up');cam=bpy.data.objects.new('Outfit chest-up',c);sc.collection.objects.link(cam);sc.camera=cam;c.type='PERSP';c.lens=47
def pose(axis,m):
 for b in arm.pose.bones:b.rotation_mode='QUATERNION';b.rotation_quaternion=(1,0,0,0);b.location=(0,0,0)
 def rot(n,axes):
  b=arm.pose.bones[n];r=b.bone.matrix_local.to_quaternion()
  for vec,ang in axes:b.rotation_quaternion @= r.inverted() @ Quaternion(vec,math.radians(ang)) @ r
 for side,s in [('Left',1),('Right',-1)]:
  rot(side+'Arm',[((0,1,0),s*(64 if m!='shrug' else 54)),((0,0,1),-s*13)])
  rot(side+'ForeArm',[((0,0,1),-s*(13 if m=='rest' else 20))])
 if m=='wave':
  rot('RightArm',[((0,1,0),52),((0,0,1),-10)])
  rot('RightForeArm',[((0,1,0),103),((0,0,1),18)])
 if m=='shrug':
  for side,s in [('Left',1),('Right',-1)]:
   rot(side+'Shoulder',[((0,1,0),-s*10)])
   rot(side+'ForeArm',[((0,1,0),-s*34)])
 bpy.context.view_layer.update()
report={}
body=bpy.data.objects['Skin_F_sport']
# Test interior of the two sleeves and avoid intentionally exposed wrist and hand.
test=[v.index for v in body.data.vertices if .345<abs(v.co.x)<.632 and 1.30<v.co.z<1.46]
for m in ['rest','wave','shrug']:
 cam.location=(.22 if m=='shrug' else -.048,-1.4 if m=='wave' else -1.20,1.546)
 point(cam,(-.087 if m=='wave' else 0,0,1.43));pose(None,m)
 for ob in [top1,top2]:
  top1.hide_render=top2.hide_render=True;ob.hide_render=False
  sc.render.filepath=os.path.join(out,ob.name.rsplit('_',1)[-1].lower()+'-'+m+'.png')
  deps=bpy.context.evaluated_depsgraph_get(); sleeve=BVHTree.FromObject(ob,deps); b=body.evaluated_get(deps).data
  covers=[]
  for i in test:
   v=b.vertices[i];nn=v.normal.copy()
   q,n,_,d=sleeve.ray_cast(v.co+nn*.0008,nn,.073)
   if q is not None and n.dot(nn)>.05:covers.append(d+.0008)
  report[ob.name+':'+m]={'samples':len(test),'outwardCovered':len(covers),'medianClearanceMm':float(np.median(covers)*1000)}
  bpy.ops.render.render(write_still=True)
with open(os.path.join(out,'mira-fit-audit.json'),'w') as f:json.dump(report,f,indent=2)
