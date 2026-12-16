"""Author only the v23 domestic cat's continuous sleeping curl in Blender.

blender -b CAT_RIG.blend -t 4 --python cat-sleep-v23.py -- OUTPUT_DIRECTORY
The input is the final v22 single-tail cat. All coordinates are Blender
armature-local metres; the unchanged runtime stage supplies bed and yaw.
"""
from importlib import import_module
import json
import math
from pathlib import Path
import sys
import bpy
from mathutils import Matrix, Vector as V, Quaternion as Q

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
base=import_module('cat-motion-v21')
UP=V((0,0,1))
FPS=30
LENGTH=5.4
CENTER=V((.001,-.003,0))

def basis(direction,up):
    y=direction.normalized()
    x=y.cross(up).normalized()
    z=x.cross(y).normalized()
    return Matrix((x,y,z)).transposed().to_quaternion()

def lay(r,k,d,roll=0):
    """Align length, keep selected torso dorsal axis up, don't twist the skin."""
    source=r.b[k].bone.tail_local-r.b[k].bone.head_local
    d=d.normalized()
    up=Q(d,math.radians(roll))@UP
    world=basis(d,up)@basis(source,UP).inverted()@r.m[k].to_quaternion()
    r.q[k]=r.base(k).to_quaternion().inverted()@world

def direction(theta,chord,radius,dz):
    xy=math.sqrt(max(.00001,chord*chord-dz*dz))
    da=2*math.asin(min(.995,xy/(2*radius)))
    angle=theta+da*.5
    return V((-math.sin(angle)*xy,math.cos(angle)*xy,dz)),theta+da

def foot_quaternion(d):
    return Q(UP,math.atan2(d.x,-d.y))

def sleep(r,t):
    u=t/LENGTH
    breath=.0014*math.sin(math.tau*2*u)
    theta=math.radians(167)
    rad=.119
    pp=CENTER+V((rad*math.cos(theta),rad*math.sin(theta),.127+breath*.38))
    r.move('Pelvis',*(pp-r.m['Pelvis'].translation))
    heights=[.141,.148,.130,.104,.104]
    roll=[-4,-3,-5,-9,-11]
    for k,j in zip(('Pelvis','Spine','Chest','Neck','Head'),range(5)):
        dz=heights[j]+breath*(.8 if j<3 else .22)-r.pose(k).translation.z
        d,theta=direction(theta,r.b[k].bone.length,rad,dz)
        lay(r,k,d,roll[j])
    r.turn('Ear_L',-8.,0.,1.4*base.S(2*u))
    r.turn('Ear_R',-10.,0.,-1.6*base.S(2*u+.17))
    # Tail turns around the edge of the loose circle, low and forward
    # of the tucked feet, returning toward the chin rather than up in air.
    for k,d in [('Tail_01',(.042,.057,-.064)),('Tail_02',(.105,-.027,-.036)),
                ('Tail_03',(.069,-.066,-.006+breath*.45))]:
        lay(r,k,V(d),1.)
    # Hind knees fold inward and down (poles point away from camera-side
    # dorsal silhouette). Tuck the hocks under the haunch.
    errors=[]
    for i,side in enumerate('LR'):
        ukey='Back_'+side+'_Upper'
        a=r.base(ukey).translation
        towards=(CENTER-a);towards.z=0;towards.normalize()
        tangent=(r.pose('Pelvis').translation-r.pose('Spine').translation)
        tangent.z=0;tangent.normalize()
        p=a+towards*.050-tangent*.047
        p.z=.045+.004*i
        pole=towards-UP*.85
        errors.append(r.leg('Back',side,p,axis=pole))
        r.orient('Back_'+side+'_Paw',foot_quaternion((towards-tangent*.50).normalized()))
    # Splayed mirror targets hold both visible forepaws on the mattress.
    # Pad/chin support uses actual skinned meshes in cat-contact-v23.py.
    for i,side in enumerate('LR'):
        p=V((.108+.031*i,.006+.008*i,.032+.002*i))
        axis=V((-.65,-.66,-.20 if i else -.34))
        errors.append(r.leg('Front',side,p,axis=axis))
        r.orient('Front_'+side+'_Paw',foot_quaternion(V((-.11,.994,0))))
    return errors

def run(out):
    rig=bpy.data.objects['Cat_Armature']
    cat=base.Cat(rig)
    rig.animation_data_clear()
    for ob in rig.pose.bones:ob.matrix_basis=Matrix.Identity(4)
    d=bpy.data.objects['Cat_Details']
    if not d.data.shape_keys:base.sleeping_lids()
    owner=d.data.shape_keys
    lids=owner.key_blocks['Cat_Lids_Closed']
    owner.animation_data_clear()
    scene=bpy.context.scene
    scene.render.fps=FPS;scene.frame_start=0
    a=rig.animation_data_create()
    clip=bpy.data.actions.new('cat_sleep_v23_source');a.action=clip;a.use_nla=False
    errors=[];rows=[];prev={}
    for i in range(round(FPS*LENGTH)+1):
        cat.ready();e=sleep(cat,i/FPS);errors.extend(e)
        cat.write(i,prev)
        rows.append({k:list(cat.pose(k).translation) for k in ('Pelvis','Spine','Chest','Neck','Head','Tail_01','Tail_02','Tail_03','Front_L_Paw','Front_R_Paw','Back_L_Paw','Back_R_Paw')})
    slot=getattr(a,'action_slot',None);a.action=None
    base.interpolation(clip);base.strip(rig,'cat_sleep',clip,slot);a.use_nla=True
    ad=owner.animation_data_create();act=bpy.data.actions.new('cat_sleep_v23_lids');ad.action=act;ad.use_nla=False
    for i in [0,27,83,135,162]:
        lids.value=1.
        lids.keyframe_insert('value',frame=i,group='Cat_Face')
    slot=getattr(ad,'action_slot',None);ad.action=None
    base.interpolation(act);base.strip(owner,'cat_sleep',act,slot);ad.use_nla=True;lids.value=0.
    for ob in rig.pose.bones:ob.matrix_basis=Matrix.Identity(4)
    scene.frame_set(0)
    out.mkdir(parents=True,exist_ok=True)
    (out/'cat-sleep-v23-ik.json').write_text(json.dumps({'duration':LENGTH,'maxIKmm':round(1000*max(errors),3),'poses':rows},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'cat-sleep-v23.blend'),compress=True)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=rig;rig.select_set(True);d.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/'cat-sleep-v23-source.glb'),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=1,
        export_optimize_animation_size=False,export_optimize_animation_keep_anim_armature=True,
        export_optimize_animation_keep_anim_object=False,export_extra_animations=True,export_extras=False)

if __name__=='__main__':run(Path(sys.argv[sys.argv.index('--')+1]).resolve())
