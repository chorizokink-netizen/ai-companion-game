"""Common locomotion for the mobile humanoid. Original Blender 4.3 keyframes.

blender -b assets-src/characters/humanoid.blend -t 3 --python-exit-code 1 \
    --python assets-src/locomotion-v12.py -- /tmp/v12-locomotion

Build artifact is a mesh-free GLB. The runtime moves along +Z in the walking
clip's glTF space at 0.88 m/s; its normalized stance translation cancels that
movement. Pivot axes and grounded seat handoff poses are baked, not generated
during browser playback.
"""
import importlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
sys.path.insert(0,str(HERE/'characters'))
rig_source=importlib.import_module('animate_companion')
from hand_idle_v9 import choreograph as idle_source

V=Vector
X=V((1,0,0))
Z=V((0,0,1))
TURN=math.pi/2
FPS=30
WALK_SECONDS=1.20
WALK_SPEED=.88
# 50 frames at 30Hz. A two-frame sampling stride preserves both endpoints.
SIT_SECONDS=50/FPS
PIVOT_SECONDS=26/FPS
STANDOFF={'movie':.70,'game':.30,'tea':.37}
E=rig_source.ease
B=rig_source.bump
C=rig_source.c
S=rig_source.s

def rot(rx=0,ry=0,rz=0):
    return rig_source.rot(rx,ry,rz)

def window(t,a,b):
    return E((t-a)/(b-a))

def capture(r):
    return ({k:v.copy() for k,v in r.r.items()},{k:v.copy() for k,v in r.l.items()})

def give(r,pose):
    r.r={k:v.copy() for k,v in pose[0].items()}
    r.l={k:v.copy() for k,v in pose[1].items()}

def source(name):
    return importlib.import_module(name)

def rest_pose(r):
    idle_source(r,'idle',0.)
    return capture(r)

def end_tea(r):
    # Opening frame of assets-src/tea-window-v11.py. No prop is exported:
    # the scene puts a cup into the ready hand after the actor sits.
    a=source('activity-motion-v10')
    a.seated(r,'sit_sofa',0.)
    r.move('Hips',(0.,.049,.432+.107+.0012*a.s(.21)-r.pelvis.z))
    r.additive('Spine',-5.8+.6*a.s(.13),0.,-4.)
    r.additive('Chest',-4.9+.43*a.s(.30),0.,-4.)
    for side,j in r.sign.items():
        ankle=r.sole[side]
        r.leg(side,(ankle.x+j*.024,ankle.y-.39+(.034 if j<0 else -.019),ankle.z),yaw=-j*8)
    r.additive('Neck',-1.,0.,-9.)
    r.additive('Head',-3.,1.3*a.s(.25),-17.)
    grip=V((-.155,-.277,.849+.008*a.s(.14)))
    q=a.rot(0.,2.4*a.s(.2),-43.)
    d=V((.46,-.73,-.28))
    a.grip_hand(r,'R',grip+q@V((.003,.002,.001)),d,V((.25,.04,-1.)),.70,.053,.024,3.8)
    a.roll_for(r,'R',d,-.34)
    a.open_hand(r,'L',V((.156,-.268,.658)),pointing=(.12,-.91,-.44),curl=.19)

def endpoint(r,role,male):
    if role=='movie':
        module=source('movie-seat-v12')
        module.sofa_movie(r,0.,5.8,male)
    elif role=='game':
        source('game-seat-v11').game_pose(r,0.,10.,'man' if male else 'woman')
    else:end_tea(r)

def foot_world_offset(yaw):
    return Quaternion(Z,yaw)

def foot_configuration(r):
    ankles={side:r.matrix(side+'_Foot').translation.copy() for side in 'LR'}
    orientations={side:r.matrix(side+'_Foot').to_quaternion()@r.qrest[side+'_Foot'].inverted() for side in 'LR'}
    return ankles,orientations

def solve_leg(r,side,target,orientation,pole=None):
    if pole is None:pole=V((r.sign[side]*.16,-2.,.40))
    r.solve(side+'_Thigh',side+'_Shin',side+'_Foot',target,pole,buffer=.0015)
    r.constrain_world_orientation(side+'_Foot',orientation)
    return (r.matrix(side+'_Foot').translation-target).length

def walk(r,t):
    # A two-step 1.056 m stride. Stance translates back at the same speed
    # as the actor travels forward; swing meets that relative velocity
    # at touchdown and toe release, so the sole does not skid.
    r.reset()
    u=t/WALK_SECONDS
    cycle=WALK_SECONDS
    stance=.61
    span=WALK_SPEED*cycle*stance
    # Low, staggered hip motion; the lateral weight transfer leads shoulders.
    shift=.019*S(u-.03)
    r.move('Hips',(shift,.003*C(u),-.045-.012*C(2*u)))
    r.additive('Hips',.75+1.6*C(2*u+.14),2.7*S(u-.08),3.7*S(u))
    r.additive('Spine',2.2,-2.2*S(u-.08),-2.1*S(u))
    r.additive('Chest',1.0+.55*S(u),-.7*S(u),-3.5*S(u+.09))
    r.additive('Neck',-.35+.50*S(2*u),-.85*S(u),.4*S(u+.14))
    r.additive('Head',-.65+.65*S(2*u+.08),-.7*S(u),1.2*S(u+.22))
    errors=[]
    for side,j in r.sign.items():
        v=(u+(.5 if side=='L' else 0.))%1.
        ankle=r.sole[side]
        yaw=j*-5.0
        neutral=V((j*.111,ankle.y,ankle.z))
        if v<stance:
            w=v/stance
            y=(w-.5)*span
            pitch=-8.0*(1.-E(w/.23))+13.*E((w-.73)/.27)
            lift=0.
            drift=0.
        else:
            w=(v-stance)/(1.-stance)
            h=cycle*WALK_SPEED*(1.-stance)
            y=(2*w**3-3*w*w+1)*span*.5+(w**3-2*w*w+w)*h+(-2*w**3+3*w*w)*(-span*.5)+(w**3-w*w)*h
            pitch=13.-21.*E(w)
            lift=.105*math.sin(math.pi*w)**1.55
            drift=.018*math.sin(math.pi*w)**2
        q_yaw,q=rot(0,0,yaw),rot(pitch,0,yaw)
        pivot=q_yaw@V((0,.042 if pitch<0 else -.156,-.073))
        target=neutral+V((j*drift,y,lift))+pivot-(q@q_yaw.inverted())@pivot
        errors.append(solve_leg(r,side,target,q,V((j*.145,-2.,.38))))
        if v<stance:
            r.additive(side+'_Toe',-6.5*E((v-.48)/.12),0,0)
        else:
            r.additive(side+'_Toe',-6.5*(1.-E((v-stance)/.095)),0,0)
        # Contralateral swing; the forearm traces a shorter arc and stays
        # relaxed slightly behind the wrist lead rather than military stiff.
        swing=S(v+.57)
        x=j*(.240+.010*abs(swing))
        r.arm(side,(x,-.096+.148*swing,.866+.024*max(0.,-swing)),
              pole=(j*.43,.21,.97),hand_dir=(j*.12,-.16+.20*swing,-.96),
              twist=-j*5.)
        r.fingers(side,.19+.035*max(0.,-swing),4.4)
    return {'footIKErrorMM':max(errors)*1000}

def pivot(r,t,angle):
    u=t/PIVOT_SECONDS
    start=rest_pose(r)
    if u<=1.e-7 or u>=1.-1.e-7:return {'footIKErrorMM':0.}
    feet,feet_orient=foot_configuration(r)
    turn=angle
    sign=math.copysign(1.,angle)
    strength=.50+.50*min(1.,abs(angle)/TURN)
    yaw=turn*E(u)
    local_yaw=foot_world_offset(-yaw)
    finish_yaw=foot_world_offset(turn)
    step1='L' if sign>0 else 'R'
    first=B(u,.02,.17,.41,.62)
    second=B(u,.43,.58,.82,.99)
    balancing=(second-first)*sign*strength
    hip=r.matrix('Hips').translation.copy()
    hip+=V((.035*balancing,0.,-.013*max(first,second)))
    r.move('Hips',hip-r.m['Hips'].translation)
    r.additive('Spine',1.0+2.1*max(first,second),-2.8*balancing,3.2*(first-second)*sign)
    r.additive('Chest',.3,-1.5*balancing,7.*(first-second)*sign)
    r.additive('Neck',-.7,.45*balancing,9.3*(first-second)*sign)
    r.additive('Head',-1.6,.6*balancing,11.0*(first-second)*sign)
    errors=[]
    for side in 'LR':
        a,b=((.08,.47) if side==step1 else (.49,.94))
        w=window(u,a,b)
        target=feet[side].lerp(finish_yaw@feet[side],w)
        target.z+=.046*strength*math.sin(math.pi*w)**1.5
        target=local_yaw@target
        orientation=foot_world_offset(turn*w-yaw)@feet_orient[side]
        errors.append(solve_leg(r,side,target,orientation))
        swing=first-second
        if side!=step1:swing=-swing
        j=r.sign[side]
        target=(j*(.247+.030*abs(swing)),-.101+.069*swing,.875+.012*abs(swing))
        r.arm(side,target,hand_dir=(j*.14,-.080-.15*swing,-1.),twist=-j*10.)
        r.fingers(side,.136,7.8)
    # The body balances before stepping while feet stay fixed until their lift.
    envelope=B(u,0.,.065,.935,1.)
    for key in r.order:
        if key.endswith(('Arm','Forearm','Hand')) or key in ('Spine','Chest','Neck','Head'):
            r.r[key]=start[0][key].slerp(r.r[key],envelope)
    return {'footIKErrorMM':max(errors)*1000}

def make_seat(r,role,male):
    rest_pose(r)
    # Offset only the pelvis: the runtime moves the actor's root to the
    # actual chair anchor when switching from route coordinates to this clip.
    r.move('Root',(0.,-STANDOFF[role],0.))
    upright=capture(r)
    start_feet,start_orient=foot_configuration(r)
    start_hip=r.matrix('Hips').translation.copy()
    endpoint(r,role,male)
    seated=capture(r)
    finish_feet,finish_orient=foot_configuration(r)
    finish_hip=r.matrix('Hips').translation.copy()
    return upright,seated,start_feet,start_orient,start_hip,finish_feet,finish_orient,finish_hip

def sit(r,t,role,male,seated_profile):
    u=t/SIT_SECONDS
    upright,seated,start_feet,start_orient,start_hip,finish_feet,finish_orient,finish_hip=seated_profile
    if u<=1.e-7:
        give(r,upright)
        return {'footIKErrorMM':0.}
    if u>=1.-1.e-7:
        give(r,seated)
        return {'footIKErrorMM':0.}
    arms=window(u,.26,.88)
    sink=window(u,.26,.96)
    settle=window(u,.31,.89)
    weight=B(u,.02,.20,.38,.72)
    r.reset()
    for key in r.order:
        blend=arms if ('Arm' in key or 'Hand' in key or 'Clavicle' in key or key in r.hand_bones.get('L',[]) or key in r.hand_bones.get('R',[])) else sink
        r.r[key]=upright[0][key].slerp(seated[0][key],blend)
        r.l[key]=upright[1][key].lerp(seated[1][key],blend)
    desired=start_hip.lerp(finish_hip,sink)
    desired.y=start_hip.y+(finish_hip.y-start_hip.y)*settle-.045*B(u,.08,.28,.37,.59)
    desired.x+=.028*weight*S(u*.65)
    desired.z-=.007*B(u,.64,.78,.89,.98)
    now=r.matrix('Hips').translation.copy()
    r.move('Hips',r.base('Hips').to_3x3()@r.l['Hips']+(desired-now))
    lean=B(u,.08,.30,.48,.83)
    for name,pitch in [('Spine',19. if role!='game' else 12.),('Chest',7.),('Neck',-6.),('Head',-4.)]:
        q=r.qrest[name]
        r.r[name]=r.r[name]@(q.inverted()@rot(pitch*lean)@q)
    errors=[]
    # Little placement steps are taken before descending. After that, both
    # feet keep their final positions through the chair support/weight shift.
    for side in 'LR':
        a,b=(.06,.31) if side=='R' else (.26,.50)
        w=window(u,a,b)
        target=start_feet[side].lerp(finish_feet[side],w)
        target.z+=.049*math.sin(math.pi*w)**1.6
        q=start_orient[side].slerp(finish_orient[side],w)
        errors.append(solve_leg(r,side,target,q))
    return {'footIKErrorMM':max(errors)*1000}

def install(armature):
    armature.animation_data_clear()
    scene=bpy.context.scene
    scene.render.fps=FPS
    scene.render.fps_base=1.
    r=rig_source.Rig(armature)
    descriptors=[('walk_v12',WALK_SECONDS,True,walk),
                 ('pivot_left_v12',PIVOT_SECONDS,False,lambda r,t:pivot(r,t,-TURN)),
                 ('pivot_right_v12',PIVOT_SECONDS,False,lambda r,t:pivot(r,t,TURN))]
    for magnitude in (15,30,45,60,75):
        for label,sign in (('left',-1),('right',1)):
            angle=math.radians(sign*magnitude)
            descriptors.append((f'pivot_{label}_{magnitude}_v12',PIVOT_SECONDS,False,
                                lambda r,t,angle=angle:pivot(r,t,angle)))
    for role,sex in (('movie','woman'),('movie','man'),('game','woman'),('game','man'),('tea','woman')):
        name='sit_'+role+('_man' if sex=='man' else '')+'_v12'
        state=make_seat(r,role,sex=='man')
        descriptors.append((name,SIT_SECONDS,False,
                            lambda r,t,state=state,role=role,sex=sex:sit(r,t,role,sex=='man',state)))
    findings={}
    for name,length,loop,pose in descriptors:
        keys=round(length*FPS)
        ad=armature.animation_data_create()
        ad.use_nla=False
        ad.action=bpy.data.actions.new(name)
        act=ad.action
        q_prev={}
        errs=[]
        worst=None
        for f in range(keys+1):
            t=0. if loop and f==keys else f/FPS
            stats=pose(r,t)
            err=stats['footIKErrorMM']
            if not errs or err>max(errs):worst=t
            errs.append(err)
            r.bake_frame(f+1,q_prev)
        rig_source._interpolation(act)
        slot=getattr(ad,'action_slot',None)
        ad.action=None
        rig_source._track(armature,act,slot,name)
        findings[name]={'durationSeconds':length,'frames':keys,'maxFootIKErrorMM':round(max(errs),3),'worstSeconds':worst}
    armature.animation_data.use_nla=True
    for p in armature.pose.bones:p.matrix_basis=Matrix.Identity(4)
    scene.frame_set(1)
    return findings

def export(out):
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    findings=install(arm)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    arm.select_set(True)
    out.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out/'locomotion-skeleton-v12.glb'),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=2,
        export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
        export_optimize_animation_keep_anim_object=False,export_extra_animations=True,export_extras=False)
    (out/'locomotion-metrics-v12.json').write_text(json.dumps(findings,indent=2)+'\n')
    print(json.dumps(findings,indent=2),flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    export(Path(args[0]).resolve())
