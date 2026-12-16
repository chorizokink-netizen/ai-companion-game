"""Original activity blocking, constraints and skeletal keyframes, Blender 4.3.

  blender -b assets-src/characters/humanoid.blend -t 3 \
    --python assets-src/activity-motion-v10.py -- public/models/activities

Each GLB is motion-only: one keyed loop with skeleton rotations, the pelvis
position and any moving prop sockets. All props share the avatar floor anchor.
The runtime applies the two sets of transforms to matching named scene nodes.
"""
import math
import sys
import json
from pathlib import Path
from statistics import median

import bpy
from mathutils import Matrix, Quaternion, Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from animate_companion import Rig, bump, ease, rot, s, c, _interpolation, _track

sys.path.insert(0,str(Path(__file__).resolve().parent/'characters'))
from hand_idle_v9 import choreograph as seated

UP=Vector((0,0,1))
ID=Quaternion((1,0,0,0))
FPS=30
# Scale and negative axis permutations are already handled by Blender glTF export.
YUP=Quaternion((1,0,0),math.pi/2)
TURN=Quaternion((0,0,1),math.pi)
MOVIE_TURN=Quaternion((0,0,1),math.pi/2-math.atan2(1.660,-2.284))
STATIONS={
    'cook': ((2.14,.008,-1.998),TURN),
    'game': ((-1.87,.008,-1.064),TURN),
}
COOK_POT=(2.267,.900,-2.547)
GAME_A=(-1.808,.794,-1.646)
GAME_B=(-1.852,.794,-1.690)
CLIPS={
    'cook': (10.8,('CookKnife','CookSpoon')),
    'game': (10.0,('GamePiece',)),
    'movie': (5.8,('MovieBowl',)),
}

def V(v): return Vector(v)

def local(role,point):
    anchor, q=STATIONS[role]
    p=V(point)-V(anchor)
    return q.inverted() @ (YUP @ p)

def window(x,a,b):
    return ease((x-a)/(b-a))

def mix_transform(a,b,w):
    return a[0].lerp(b[0],w),a[1].slerp(b[1],w)

def prop_quaternion(tip,up=UP):
    # Props were authored with forward Blender +Y, up +Z.
    y=V(tip).normalized()
    x=y.cross(up)
    if x.length<1e-4:x=y.cross(V((1,0,0)))
    x.normalize()
    z=x.cross(y).normalized()
    return Matrix((x,y,z)).transposed().to_quaternion()

def align_hand(r,side,wrist,d,n,curl,spread=2.2):
    """Solve arm clearance and match the actual palm plane, not the wrist axes."""
    j=r.sign[side]
    r.additive(side+'_Clavicle',0,-2.8*j,0)
    pole=(j*.52,.06,max(.70,wrist.z-.16))
    r.solve(side+'_UpperArm',side+'_Forearm',side+'_Hand',wrist,pole,buffer=.007)
    b=r.m
    hand=side+'_Hand'
    f=b[side+'_Middle_1'].translation-b[hand].translation
    w=b[side+'_Pinky_1'].translation-b[side+'_Index_1'].translation
    rest_n=f.cross(w).normalized()
    if rest_n.x*j>0:rest_n.negate()
    r._hinge(hand,d,n,f,rest_n,0)
    r.fingers(side,curl,spread)
    return r.matrix(hand).translation

def grip_hand(r,side,grip,forward,normal,curl,reach=.064,depth=.016,spread=2.2):
    d=V(forward).normalized()
    n=V(normal)
    n=(n-d*d.dot(n)).normalized()
    target=V(grip)-reach*d-depth*n
    actual=align_hand(r,side,target,d,n,curl,spread)
    return (actual-target).length

def open_hand(r,side,target,pointing=(0,-1,-.60),curl=.15):
    p=V(target)
    return align_hand(r,side,p,V(pointing),-UP,curl,5)

def roll_for(r,side,d,amount):
    # Thumb opposition and index pad roll use finger-local forward axes,
    # leaving the anatomical finger anchors free for the v10 hand proportions.
    thumb=side+'_Thumb_1'
    toward=V(d).normalized()
    base=r.base(thumb).to_quaternion()
    q=Quaternion(base.inverted() @ toward,amount)
    r.r[thumb]=q@r.r[thumb]

# Rest landmarks sampled from the fitted v10 digit joint centers and distal
# pad centers, in the authored glTF axes; only used to aim local rotations.
THUMB_LANDMARKS={
    'woman': ((-.446,1.056,.203),(-.442,1.047,.236),(-.434,1.034,.265),(-.429,1.027,.275)),
    'man': ((-.470,1.054,.225),(-.464,1.048,.262),(-.454,1.037,.294),(-.450,1.030,.308)),
}

def oppose_thumb(r, model, grip, q, influence):
    if influence<.001:return
    keys=['R_Thumb_'+str(k) for k in (1,2,3)]
    landmarks=[YUP@V(v) for v in THUMB_LANDMARKS[model]]
    original={k:r.relative[k] for k in keys}
    before={k:r.r[k].copy() for k in keys}
    for k,p in zip(keys,landmarks):
        bone=r.m[k].copy()
        bone.translation=p
        parent=r.b[k].parent.name
        base=r.m[parent].copy()
        if parent in keys:base.translation=landmarks[keys.index(parent)]
        r.relative[k]=base.inverted()@bone
    distal=r.qrest[keys[-1]].inverted()@(landmarks[-1]-landmarks[-2])
    desired=grip+q@V((.008,.025,.004) if model=='man' else (.012,.025,.010))
    for _ in range(6):
        for k,cap in zip(reversed(keys),(.56,.70,.70)):
            center=r.matrix(k).translation
            finger=r.matrix(keys[-1])@distal
            a,b=finger-center,desired-center
            if min(a.length,b.length)<1.e-5:continue
            base=r.base(k).to_quaternion()
            delta=(base.inverted()@a.normalized()).rotation_difference(base.inverted()@b.normalized())
            candidate=ID.slerp(delta,.45)@r.r[k]
            if candidate.rotation_difference(before[k]).angle>cap:
                candidate=before[k].slerp(candidate,cap/candidate.rotation_difference(before[k]).angle)
            r.r[k]=candidate.normalized()
    for k in keys:
        r.r[k]=before[k].slerp(r.r[k],influence)
        r.relative[k]=original[k]

def standing(r,t,work):
    r.reset()
    body=.70*s(t+.13)+.30*s(t*2+.10)
    r.move('Hips',(.011*body+.036*work,.004*c(t)-.033*work,-.028-.023*work+.003*s(t)))
    r.additive('Hips',1.8+3.1*work,.70*body,.6*s(t))
    r.additive('Spine',2.5+10.3*work+.6*s(t),-.9*body,.9*s(t+.2))
    r.additive('Chest',2.3+7.5*work,.8*body,1.5*s(t+.3))
    for side,j in r.sign.items():
        ankle=r.sole[side]
        r.leg(side,(ankle.x-j*.017,ankle.y+(.045 if j<0 else -.029),ankle.z),yaw=-j*7)

def cook(r,t,duration,model='woman'):
    work=(1-.81*bump(t,3.98,4.52,9.12,9.67))
    standing(r,t/duration,work)
    # Each downstroke lands before a small release; spatial staging keeps the
    # off hand outside the blade line and both wrists above the worktop.
    strokes=[(.45,.71,1.01,1.20), (1.17,1.40,1.58,1.92),
             (1.87,2.13,2.29,2.60), (2.54,2.77,2.91,3.21)]
    down=max((bump(t,*a) for a in strokes),default=0)
    cut_index=sum(window(t,a[1]+.10,a[3]+.10) for a in strokes[:-1])*(1-window(t,3.25,4.23))
    knife_active=(local('cook',(1.963+cut_index*.021,.997-.062*down,-2.353-.006*down)),
                  prop_quaternion((.36,-.94,.18*(1-down))))
    # Laid flat on the board, not balanced on the cutting edge.
    knife_park=(local('cook',(2.037,.907,-2.355)),prop_quaternion((.21,-.97,0),V((-.98,-.21,.03))))
    put_knife=window(t,3.24,4.23)
    pick_knife=window(t,9.58,10.55)
    knife=mix_transform(knife_active,knife_park,put_knife*(1-pick_knife))
    # Spoon waits flat on the near counter. The wrist leads it over the pot,
    # then the spoon bowl follows a small ellipse completely inside the rim.
    spoon_park=(local('cook',(2.268,.914,-2.30)),prop_quaternion((-.81,-.59,0)))
    turn=(t-5.22)/1.44
    spoon_tip=local('cook',(COOK_POT[0]+.043*c(turn),1.003+.003*c(turn),COOK_POT[2]+.037*s(turn)))
    spoon_q=prop_quaternion((.08+.19*c(turn),-.61+.07*s(turn),-.84),V((0,0,1)))
    spoon_stir=(spoon_tip-spoon_q@V((0,.196,-.010)),spoon_q)
    spoon_pick=window(t,4.63,5.55)
    spoon_place=window(t,8.15,9.13)
    in_pot=spoon_pick*(1-spoon_place)
    # Lift before crossing the rim in both directions. The resting spoon does
    # not intersect the cooktop while it is being picked up or put away.
    spoon=mix_transform(spoon_park,spoon_stir,in_pot)
    spoon=(spoon[0]+UP*.109*math.sin(math.pi*in_pot),spoon[1])
    relax=local('cook',(2.176,1.001,-2.314))
    k_on=(1-window(t,4.15,4.44))+window(t,9.27,9.65)
    s_on=window(t,4.24,4.62)*(1-window(t,9.08,9.45))
    total=min(1.,k_on+s_on)
    grip=relax*(1-total)+knife[0]*k_on+spoon[0]*s_on
    if k_on+s_on>1:
        grip=(knife[0]*k_on+spoon[0]*s_on)/(k_on+s_on)
    reference=knife[1].slerp(spoon[1],s_on/(k_on+s_on) if k_on+s_on>1e-4 else 0)
    tool_forward=reference@V((0,1,0))
    palm_forward=V((.81,.12,-.36))
    palm_forward=(palm_forward-tool_forward*palm_forward.dot(tool_forward)).normalized()
    palm_normal=tool_forward.cross(palm_forward).normalized()
    snug=.56 if model=='man' else .91
    reach=.020 if model=='man' else .004
    depth=.007 if model=='man' else .006
    error=grip_hand(r,'R',grip,palm_forward,palm_normal,.83*total+snug*s_on+.14*(1-total),.055+reach*s_on,.019+depth*s_on,3-2.7*s_on)
    # Taper the outer digit wrap to each hand size. A whole-hand fist would
    # drive the shortest fingers through a 14 mm utensil handle.
    correction={'Pinky':.79,'Index':.96,'Middle':1.06} if model=='man' else {'Index':.89}
    for digit,factor in correction.items():
        for level in (1,2,3):
            key=f'R_{digit}_{level}'
            q=r.r[key]
            r.r[key]=Quaternion(q.axis,q.angle*(1+(factor-1)*s_on))
    roll_for(r,'R',palm_forward,-.18*total)
    oppose_thumb(r,model,spoon[0],spoon[1],s_on)
    stabilize=window(t,.20,.63)*(1-window(t,3.23,3.81))
    lhs=local('cook',(1.897+.019*down+.043*(1-stabilize),.976+.010*(1-stabilize),-2.406+.020*(1-stabilize)))
    # Bent guide fingers never enter the moving knife's cut plane.
    open_hand(r,'L',lhs,pointing=(.20,-.77,-.80),curl=.46*stabilize+.20*(1-stabilize))
    r.additive('Neck',9+.7*s(t/duration),0,3.0-8.5*in_pot)
    r.additive('Head',13+2*down,1.6*s(t/duration),4.5-8*in_pot)
    return {'CookKnife':knife,'CookSpoon':spoon}, {'grip_mm':error*1000 if total>.99 else 0}

def board_piece(t,duration):
    # Two distinct picks keep the loop continuous: move near-to-far, then back.
    a,b=local('game',GAME_A),local('game',GAME_B)
    f=window(t,3.27,4.55)
    r=window(t,7.02,8.21)
    lift=.103*bump(t,3.13,3.60,4.13,4.72)+.089*bump(t,6.88,7.31,7.90,8.37)
    return a.lerp(b, max(0.,f-r))+UP*lift,ID

def game(r,t,duration):
    u=t/duration
    r.reset()
    p=board_piece(t,duration)
    hold=max(bump(t,2.74,3.13,4.72,5.08),bump(t,6.52,6.88,8.37,8.82))
    think=bump(t,.17,.80,1.68,2.43)+.55*bump(t,8.79,9.12,9.41,9.97)
    lean=bump(t,2.32,2.94,4.67,5.34)+.88*bump(t,6.18,6.79,8.45,8.93)
    r.move('Hips',(.005*s(u),.006*c(u),.45+.108+.003*s(u)-r.pelvis.z))
    r.additive('Hips',2.0,1.0*s(u),1.2*s(u))
    r.additive('Spine',5.4+8.8*lean,1.9*think,-1.8*lean)
    r.additive('Chest',2.6+4.8*lean,0,-1.8*lean)
    for side,j in r.sign.items():
        ankle=r.sole[side]
        # Knees set underneath the table and feet stay away from the table frame.
        r.leg(side,(ankle.x+j*.010,ankle.y-.435+(.043 if j<0 else -.029),ankle.z),yaw=-j*7)
    r.additive('Neck',5.+3.*lean,1.6*think,1.9*think)
    r.additive('Head',9.+7.*lean,2.8*think,2.7*think)
    pose_head=r.matrix('Head')
    face=pose_head.translation+V((-.037,-.107,-.077))
    mid=V((-.152,-.306,.702))
    palm=mid.lerp(face,think).lerp(p[0],hold)
    d=V((.18,-.81,-.64)).lerp(V((.18,-.30,.93)),think).lerp(V((.03,-.74,-.68)),hold)
    normal=V((.22,.15,-1.)).lerp(V((.55,-.84,.02)),think).lerp(V((.30,-.10,-1)),hold)
    err=grip_hand(r,'R',palm,d,normal,.23+.40*hold+.27*think,.070,.012,3.3-.9*hold)
    roll_for(r,'R',d,-.28*hold)
    # Off-hand stays clear of the board and above the table edge as it lifts.
    lhs=V((.148,-.278,.672)).lerp(V((.245,-.450,.817)),lean)
    open_hand(r,'L',lhs,pointing=(.15,-.94,-.20),curl=.12+.15*lean)
    return {'GamePiece':p}, {'grip_mm':err*1000 if hold>.99 else 0}

def movie(r,t,duration):
    u=t/duration
    seated(r,'watch_movie',u)
    # Respect the pre-existing sofa/TV rotation: bowl and sleeves are framed
    # relative to the knees (sofa-facing), while head looks at the screen.
    adjust=bump(u,.18,.32,.49,.70)
    center=V((.038,-.214-.015*adjust,.743+.014*adjust+.006*s(u+.09)))
    left_side=MOVIE_TURN@V((center.x-.126,center.y,center.z))
    q=MOVIE_TURN@rot(2.6+1.6*s(u+.18),-1.8*c(u),.8*s(u))
    bowl=left_side,q
    # Both hands have prop-relative contacts. Right hand cups the close rim,
    # left cradles the opposite flank from just above the throw.
    d1=MOVIE_TURN@V((.37,-.75,-.38))
    n1=MOVIE_TURN@V((.80,.05,-.76))
    d2=MOVIE_TURN@V((-.48,-.77,.16))
    n2=MOVIE_TURN@V((-.91,.04,.29))
    er=grip_hand(r,'R',left_side+q@V((.009,-.010,-.014)),d1,n1,.69,.059,.014,2.8)
    el=grip_hand(r,'L',left_side+q@V((.235,-.003,-.040)),d2,n2,.70,.059,.017,2.8)
    roll_for(r,'R',d1,-.23)
    roll_for(r,'L',d2,.23)
    return {'MovieBowl':bowl}, {'grip_mm':max(er,el)*1000}

def bake(out,spec):
    role,_,variant=spec.partition('-')
    name=f'activity_{role}_v10'
    seconds, props=CLIPS[role]
    scene=bpy.context.scene
    arm=next(o for o in scene.objects if o.type=='ARMATURE')
    arm.animation_data_clear()
    scene.render.fps=FPS
    scene.render.fps_base=1.
    owners=[arm]
    for key in props:
        ob=bpy.data.objects.new(key,None)
        scene.collection.objects.link(ob)
        ob.rotation_mode='QUATERNION'
        owners.append(ob)
    actions=[]
    for owner in owners:
        ad=owner.animation_data_create()
        ad.use_nla=False
        ad.action=bpy.data.actions.new(name if owner==arm else name+'_'+owner.name)
        actions.append(ad.action)
    r=Rig(arm)
    prev={}
    checks=[]
    samples=round(seconds*FPS)
    for f in range(samples+1):
        t=f/FPS if f!=samples else 0.
        targets,metrics=cook(r,t,seconds,variant or 'woman') if role=='cook' else {'game':game,'movie':movie}[role](r,t,seconds)
        r.bake_frame(f+1,prev)
        for owner in owners[1:]:
            p,q=targets[owner.name]
            if owner.name in prev:q.make_compatible(prev[owner.name])
            prev[owner.name]=q.copy()
            owner.location=p
            owner.rotation_quaternion=q
            owner.keyframe_insert('location',frame=f+1)
            owner.keyframe_insert('rotation_quaternion',frame=f+1)
        checks.append(metrics['grip_mm'])
    for owner,action in zip(owners,actions):
        _interpolation(action)
        slot=getattr(owner.animation_data,'action_slot',None)
        owner.animation_data.action=None
        _track(owner,action,slot,name)
        owner.animation_data.use_nla=True
    for b in arm.pose.bones:b.matrix_basis=Matrix.Identity(4)
    for ob in owners[1:]:
        ob.location=(0,0,0)
        ob.rotation_quaternion=ID
    scene.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    for owner in owners:owner.select_set(True)
    out.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out/(role+'-motion'+('-'+variant if variant else '')+'.glb')),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=2,
        export_extra_animations=True,export_extras=False,export_draco_mesh_compression_enable=False,
    )
    print(json.dumps({'clip':name,'frames':samples,'max_arm_reach_error_mm':round(max(checks),3),
                      'median_arm_reach_error_mm':round(median(checks),3)}),flush=True)
    for owner in owners[1:]:bpy.data.objects.remove(owner,do_unlink=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    target=Path(args[0]).resolve()
    for role in (args[1:] or (*CLIPS,'cook-man')):bake(target,role)
