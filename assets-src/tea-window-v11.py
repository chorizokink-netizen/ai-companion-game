"""Blender-authored window armchair, glazed cup, steam and seated tea loop.
All new geometry and animation in this file are CC0-1.0.
"""
import importlib.util
import math
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

HERE=Path(__file__).resolve().parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,HERE/path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def props(out):
    p=load('stage_props_v10','build-activities-v10.py')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.render.fps=24
    s.frame_start,s.frame_end=1,73
    seat=p.pivot('TeaArmchair')
    cloth=p.mat('Tea chair • woven olive',(.166,.233,.158),.92)
    piping=p.mat('Tea chair • self welt',(.103,.146,.094),.88)
    wood=p.mat('Tea chair • warm ash',(.267,.137,.070),.63)
    cushion=p.box('Tea chair • deep seat cushion',(.66,.534,.142),(0,-.052,.364),cloth,.065)
    base=p.box('Tea chair • ash frame',(.655,.53,.065),(0,-.04,.264),wood,.035)
    back=p.box('Tea chair • sloped back cushion',(.665,.138,.552),(0,.224,.651),cloth,.067)
    back.rotation_euler.x=-.14
    p.attach(seat,cushion,base,back)
    for sign in (-1,1):
        arm=p.box('Tea chair • padded arm',(.112,.545,.155),(sign*.327,-.035,.590),cloth,.052)
        side=p.box('Tea chair • arm panel',(.078,.443,.277),(sign*.323,.022,.424),cloth,.025)
        welt=p.box('Tea chair • cushion welt',(.007,.444,.009),(sign*.312,-.060,.395),piping,.003)
        p.attach(seat,arm,side,welt)
        for side in (-1,1):
            leg=p.box('Tea chair • tapered ash leg',(.041,.045,.243),(sign*.258,side*.174-.04,.137),wood,.009)
            leg.rotation_euler=(side*.12,-sign*.12,0)
            p.attach(seat,leg)
    held=p.pivot('TeaCupHeld')
    glaze=p.mat('Tea cup • sea-glass glaze',(.635,.573,.408),.30)
    rim=p.mat('Tea cup • stoneware inner glaze',(.84,.786,.648),.37)
    liquid=p.mat('Tea cup • amber black tea',(.216,.084,.026),.27)
    # The handle spans X≈0 through +.037. Its grip is at the named origin.
    # The cup center stays +.073 m from the held socket.
    cx=.073
    cup=p.lathe('Window tea cup • thrown ceramic',[(.026,-.036),(.031,-.032),(.037,-.019),
        (.046,.034),(.045,.037),(.041,.037),(.039,.032),(.032,-.023),(.004,-.027)],
        [glaze,rim],[0,0,0,0,1,1,1,1],center=(cx,0,0),rings=36)
    tea=p.lathe('Window tea cup • liquid',[(.001,.023),(.038,.023),(.040,.024)],[liquid],center=(cx,0,0),rings=32)
    verts=[]; faces=[]; U=20; S=8
    for i in range(U):
        a=math.tau*i/U
        for j in range(S):
            b=math.tau*j/S
            verts.append((.023+(.023+.0055*math.cos(b))*math.cos(a),.0055*math.sin(b),
                          (.026+.0055*math.cos(b))*math.sin(a)))
    for i in range(U):
        for j in range(S):
            a=i*S+j;b=i*S+(j+1)%S;n=((i+1)%U)*S
            faces.append((a,b,n+(j+1)%S,n+j))
    handle=p.mesh('Window tea cup • rounded handle',verts,faces,[glaze])
    p.attach(held,cup,tea,handle)
    steam=p.steam(held)
    steam.location=(cx,0,.034)
    steam.scale=(.58,.58,.77)
    # Steam rises in front of the bright window, so keep its bright filament
    # a little denser than the wide cooking-pot curls.
    alpha_image=bpy.data.images['Activity cook steam dissolve']
    pixels=list(alpha_image.pixels)
    pixels[3::4]=[min(.40,value*1.72) for value in pixels[3::4]]
    alpha_image.pixels=pixels
    alpha_image.pack()
    for o in steam.children:
        for track in o.animation_data.nla_tracks:
            track.name='TeaSteam'
    s.frame_set(1)
    bpy.ops.export_scene.gltf(filepath=str(out/'tea.glb'),export_format='GLB',export_animations=True,
        export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,export_yup=True)

def motion(out):
    a=load('stage_motion_v10','activity-motion-v10.py')
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    arm.animation_data_clear()
    r=a.Rig(arm)
    scene=bpy.context.scene
    scene.render.fps=30
    scene.render.fps_base=1.
    seconds=7.6
    end=round(seconds*30)
    key='TeaCupHeld'
    cup=bpy.data.objects.new(key,None)
    scene.collection.objects.link(cup)
    cup.rotation_mode='QUATERNION'
    owners=[arm,cup]
    actions=[]
    for o in owners:
        action=bpy.data.actions.new('TeaWindow '+o.name)
        o.animation_data_create().action=action
        actions.append(action)
    previous={}
    for i in range(end+1):
        t=i/end if i<end else 0
        wave=a.s(t)
        sip=a.bump(t,.285,.435,.54,.72)
        a.seated(r,'sit_sofa',t)
        r.move('Hips',(.004*wave,.049,.432+.107+.0012*a.s(t+.21)-r.pelvis.z))
        r.additive('Spine',-5.8+.6*a.s(t+.13),.44*wave,-4)
        r.additive('Chest',-4.9+.43*a.s(t+.30),.1*wave,-4)
        for side,j in r.sign.items():
            foot=r.sole[side]
            r.leg(side,(foot.x+j*.024,foot.y-.39+(.034 if j<0 else -.019),foot.z),yaw=-j*8)
        # +Z world rotation in Blender turns -Y forward toward local +X.
        # The window center is to the avatar's left (local -X).
        r.additive('Neck',-1+.35*wave,0,-9+5*sip)
        r.additive('Head',-3+4*sip+.75*wave,1.3*a.s(t+.25),-17+13*sip)
        head=r.matrix('Head').translation
        # The hand carries the ceramic throughout the loop, moving both from
        # a relaxed lap position to just below the lips for one sip.
        rest=Vector((-.155,-.277,.849+.008*a.s(t+.14)))
        near=head+Vector((-.077,-.181,-.060))
        grip=rest.lerp(near,sip)
        q=a.rot(-23*sip,2.4*a.s(t+.2),-43+30*sip)
        handle_point=grip+q@Vector((.003,.002,.001))
        d=Vector((.46,-.73,-.28)).lerp(Vector((.73,-.58,.04)), sip)
        n=Vector((.25,.04,-1)).lerp(Vector((.28,.27,-.88)), sip)
        a.grip_hand(r,'R',handle_point,d,n,.70,.053,.024,3.8)
        a.roll_for(r,'R',d,-.34)
        a.open_hand(r,'L',Vector((.156,-.268,.658+.003*wave)),pointing=(.12,-.91,-.44),curl=.19)
        r.bake_frame(i+1,previous)
        if key in previous:q.make_compatible(previous[key])
        previous[key]=q.copy()
        cup.location,cup.rotation_quaternion=grip,q
        cup.keyframe_insert('location',frame=i+1)
        cup.keyframe_insert('rotation_quaternion',frame=i+1)
    for o,action in zip(owners,actions):
        a._interpolation(action)
        slot=getattr(o.animation_data,'action_slot',None)
        o.animation_data.action=None
        a._track(o,action,slot,'activity_tea_v11')
        o.animation_data.use_nla=True
    scene.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    for o in owners:o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/'tea-motion.glb'),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_force_sampling=True,
        export_frame_range=False,export_frame_step=2,export_anim_slide_to_zero=True,export_extras=False)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    out=Path(args[0]).resolve();out.mkdir(parents=True,exist_ok=True)
    {'props':props,'motion':motion}[args[1]](out)
