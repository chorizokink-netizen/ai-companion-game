"""Original keyframe choreography, authored in Blender 4.3; no external motion data.

CLI:
    blender -b Character.blend -t 4 --python animate_companion.py -- \
        --export CharacterAnimated.glb --save CharacterAnimated.blend \
        --preview review_directory
Or call install(armature, morph_owners) and export_glb(path) from the export pipeline.
"""
import argparse
import math
from pathlib import Path
import sys
import bpy
from mathutils import Vector, Quaternion, Matrix

FPS = 30
CLIPS = {
    # seconds, sample frame within clip (inclusive 0-based), presentation angle from straight on
    "idle": (4.8, 41, -11),
    "talk": (4.2, 40, 13),
    "walk": (1.30, 10, 58),
    "sit_sofa": (5.0, 40, -30),
    "watch_movie": (5.8, 71, 31),
    "cook": (4.8, 19, -36),
    "paint": (5.4, 35, -68),
    "board_game": (5.6, 53, -46),
    "drink_tea": (5.7, 85, 43),
    "wave": (3.4, 47, -25),
}
POSE_META = {
    "idle": {"kind":"in_place"},
    "talk": {"kind":"in_place", "speechMorphPreview":True},
    "walk": {"kind":"in_place", "forwardSpeedMetersPerSecond":.79},
    "sit_sofa": {"kind":"in_place", "support":"sofa", "seatHeightMeters":.44},
    "watch_movie": {"kind":"in_place", "support":"sofa", "seatHeightMeters":.44},
    "cook": {"kind":"in_place","support":"counter","surfaceHeightMeters":.88,
              "propRole":"cook_utensil", "propBone":"R_Hand"},
    "paint": {"kind":"in_place","support":"easel","canvasCenterHeightMeters":1.42,
               "propRole":"paint_brush", "propBone":"R_Hand"},
    "board_game": {"kind":"in_place","support":"table_chair","surfaceHeightMeters":.795,
                    "seatHeightMeters":.45,"propRole":"board_piece","propBone":"R_Hand",
                    "graspNormalized":[.24,.52]},
    "drink_tea": {"kind":"in_place","support":"window","propRole":"tea_cup","propBone":"R_Hand","sipNormalized":[.34,.56]},
    "wave": {"kind":"in_place"},
}
TAU = math.tau
AXES = ((1,0,0),(0,1,0),(0,0,1))
BONE_Y = Vector((0,1,0))
ID = Quaternion((1,0,0,0))

def clamp(x,a=0.,b=1.):
    return min(b,max(a,x))
def ease(x):
    x=clamp(x)
    return x*x*x*(x*(x*6-15)+10)
def bump(t, on, attack, release, off):
    return ease((t-on)/(attack-on)) * ease((off-t)/(off-release))
def smoothstep(t):
    t=clamp(t)
    return t*t*(3-2*t)
def s(t):
    return math.sin(TAU*t)
def c(t):
    return math.cos(TAU*t)
def rot(x=0,y=0,z=0):
    return Quaternion(AXES[2],math.radians(z)) @ Quaternion(AXES[1],math.radians(y)) @ Quaternion(AXES[0],math.radians(x))
def xyz(v):
    return Vector(v)

class Rig:
    """Limb targeting in armature meters, then bake ordinary local FK/quaternion keys."""
    def __init__(self,a):
        self.obj=a
        self.b={p.name:p for p in a.pose.bones}
        self.m={k:p.bone.matrix_local.copy() for k,p in self.b.items()}
        self.relative={}
        for k,p in self.b.items():
            self.relative[k]=(self.m[p.parent.name].inverted() @ self.m[k]) if p.parent else self.m[k]
        self.h=max(self.m["Head"].translation.z+self.b["Head"].bone.length,.1)
        self.pelvis=self.m["Hips"].translation.copy()
        self.sole={k:self.m[k+"_Foot"].translation.copy() for k in ("L","R")}
        self.shoulder={k:self.m[k+"_UpperArm"].translation.copy() for k in ("L","R")}
        self.wrist={k:self.m[k+"_Hand"].translation.copy() for k in ("L","R")}
        self.qrest={k:m.to_quaternion() for k,m in self.m.items()}
        self.sign={k: math.copysign(1,self.shoulder[k].x) for k in ("L","R")}
        self.hand_bones={k:[f"{k}_{n}_{j}" for n in ("Thumb","Index","Middle","Ring","Pinky")
                            for j in (1,2,3) if f"{k}_{n}_{j}" in self.b] for k in ("L","R")}
        self.order=[]
        for p in a.pose.bones:
            if p.name in ({"Root","Hips","Spine","Chest","Neck","Head"}|
                           {side+"_"+limb for side in ("L","R") for limb in ("Clavicle","UpperArm","Forearm","Hand","Thigh","Shin","Foot","Toe")}):
                self.order.append(p.name)
        assert len(self.order)==22, f"Expected 22 semantic bones. Got {self.order}."
        self.order.extend([b for names in self.hand_bones.values() for b in names])
        self.reset()
    def reset(self):
        self.r={k:ID.copy() for k in self.b}
        self.l={k:Vector() for k in self.b}
    def base(self,k):
        p=self.b[k].parent
        return self.matrix(p.name) @ self.relative[k] if p else self.m[k]
    def matrix(self,k):
        return self.base(k) @ Matrix.Translation(self.l[k]) @ self.r[k].to_matrix().to_4x4()
    def additive(self,k,rx=0,ry=0,rz=0):
        q=self.qrest[k]
        self.r[k]=q.inverted() @ rot(rx,ry,rz) @ q
    def move(self,k,v):
        self.l[k]=self.base(k).to_3x3().inverted() @ xyz(v)
    def constrain_world_orientation(self,k,q):
        self.r[k]=self.base(k).to_quaternion().inverted() @ q @ self.qrest[k]
    def aim(self,k,d,twist=0):
        if d.length<1e-8:
            return
        d=self.base(k).to_3x3().inverted() @ d.normalized()
        self.r[k]=BONE_Y.rotation_difference(d) @ Quaternion(BONE_Y,math.radians(twist))
    def _hinge(self,k,world_dir,world_n,rest_dir,rest_n,twist):
        def basis(d,n):
            y=d.normalized()
            x=y.cross(n).normalized()
            z=x.cross(y).normalized()
            return Matrix((x,y,z)).transposed().to_quaternion()
        before=basis(rest_dir,rest_n)
        after=basis(world_dir,world_n)
        global_q=after @ before.inverted() @ self.qrest[k]
        self.r[k]=self.base(k).to_quaternion().inverted() @ global_q @ Quaternion(BONE_Y,math.radians(twist))
    def solve(self,prox,mid,tip,target,pole,twist=(0,0),buffer=.003):
        a=self.base(prox).translation
        v=xyz(target)-a
        if v.length<1e-7: v=Vector((0,-1,0))
        v.normalize()
        len1=(self.m[mid].translation-self.m[prox].translation).length
        len2=(self.m[tip].translation-self.m[mid].translation).length
        dist=clamp((xyz(target)-a).length, abs(len1-len2)+.002, len1+len2-buffer)
        p=xyz(pole)-a
        p=p-v*p.dot(v)
        if p.length<1e-7:
            p=v.cross(Vector((1,0,0)))
        if p.length<1e-7:
            p=v.cross(Vector((0,0,1)))
        cosarg=clamp((len1*len1+dist*dist-len2*len2)/(2*len1*dist),-1,1)
        e=a+len1*(v*cosarg+p.normalized()*math.sqrt(max(0,1-cosarg*cosarg)))
        world_d1=e-a
        world_d2=a+dist*v-e
        global_n=p.cross(v).normalized()
        rest_d1=self.m[mid].translation-self.m[prox].translation
        rest_d2=self.m[tip].translation-self.m[mid].translation
        rest_n=rest_d1.cross(rest_d2)
        if rest_n.length>1e-5:
            self._hinge(prox,world_d1,global_n,rest_d1,rest_n,twist[0])
            self._hinge(mid,world_d2,global_n,rest_d2,rest_n,twist[1])
        else:
            self.aim(prox,world_d1,twist[0])
            self.aim(mid,world_d2,twist[1])
    def leg(self,k,target,toe_pitch=0,yaw=0):
        sign=self.sign[k]
        self.solve(k+"_Thigh",k+"_Shin",k+"_Foot",target,
                   (sign*max(abs(target[0]),.15),-2,.35))
        self.constrain_world_orientation(k+"_Foot",rot(toe_pitch,0,yaw))
    def arm(self,k,target,pole=None,hand_dir=None,twist=0,clav=0):
        sign=self.sign[k]
        y=self.shoulder[k].y
        self.additive(k+"_Clavicle",0,-sign*clav,0)
        if pole is None:
            pole=(sign*.46,y+.22,self.h*.51)
        self.solve(k+"_UpperArm",k+"_Forearm",k+"_Hand",target,pole,(twist*.18,twist*.30),buffer=.012)
        if hand_dir is not None:
            self.aim(k+"_Hand",xyz(hand_dir),twist)
        else:
            self.r[k+"_Hand"]=Quaternion(BONE_Y,math.radians(twist))
    def wave_palm(self,k,d,weight):
        if not self.hand_bones[k] or weight<1e-4:
            return
        q0=self.r[k+"_Hand"].copy()
        p=self.m[k+"_Hand"].translation
        sd=self.m[k+"_Middle_1"].translation-p
        sw=self.m[k+"_Pinky_1"].translation-self.m[k+"_Index_1"].translation
        sn=sd.cross(sw).normalized()
        if sn.x*self.sign[k]>0: sn.negate()
        # Align the authored palm plane toward the viewer through the wrist arc.
        self._hinge(k+"_Hand",xyz(d),Vector((0,-1,.11)),sd,sn,0)
        q1=self.r[k+"_Hand"]
        self.r[k+"_Hand"]=q0.slerp(q1,weight)
    def fingers(self,k,amount,spread):
        # Rest-pose palm plane gives a stable, mirrored curl axis without fixed Blender bone rolls.
        if not self.hand_bones[k]: return
        forward=self.m[k+"_Middle_1"].translation-self.m[k+"_Hand"].translation
        width=self.m[k+"_Pinky_1"].translation-self.m[k+"_Index_1"].translation
        palm_normal=forward.cross(width).normalized()
        if palm_normal.x*self.sign[k]>0: palm_normal.negate()
        for key in self.hand_bones[k]:
            _side,finger,level=key.split("_")
            lev=int(level)-1
            qrest=self.qrest[key]
            along=self.b[key].bone.tail_local-self.b[key].bone.head_local
            n=palm_normal
            if finger=="Thumb": n=(n*.73+width.normalized()*.27).normalized()
            axis=along.normalized().cross(n).normalized()
            amp=(40,46,32)[lev]*amount
            if finger=="Thumb": amp*=.61
            if finger=="Pinky": amp*=1.08
            curl=Quaternion(qrest.inverted() @ axis,math.radians(amp))
            digit={"Thumb":1.15,"Index":.72,"Middle":0,"Ring":-.59,"Pinky":-.98}[finger]
            sway=Quaternion(qrest.inverted() @ palm_normal,math.radians(digit*spread*self.sign[k]*(lev==0)))
            self.r[key]=sway @ curl
    def bake_frame(self,frame,previous_q):
        for k in self.order:
            p=self.b[k]
            p.rotation_mode="QUATERNION"
            q=self.r[k]
            if k in previous_q:
                q.make_compatible(previous_q[k])
            p.rotation_quaternion=q
            p.location=self.l[k]
            p.keyframe_insert("rotation_quaternion", frame=frame, group=k)
            if k in ("Root","Hips"):
                p.keyframe_insert("location", frame=frame, group=k)
            previous_q[k]=q.copy()

def choreography(r,name,t):
    # Periodic component phases are expressed in cycles. Non-monotonic actions share endpoints.
    r.reset()
    side=r.sign
    yaw=2.2*s(t)
    if name=="walk": yaw=5.6*s(t)
    if name in ("sit_sofa","watch_movie","board_game"):
        seat=.45 if name=="board_game" else .44
        z=seat+.108 + .003*s(t)
        dy=.015 if name=="board_game" else .035
        r.move("Hips",(.013*s(t),dy,z-r.pelvis.z))
        r.additive("Hips",2.0,1.3*s(t),1.2*s(t))
        lean = 7 if name=="board_game" else (-5.0 if name=="watch_movie" else 1.0)
        r.additive("Spine",lean,1.2*s(t),-.9*s(t))
        r.additive("Chest",lean*.55+.6*s(t),0,1.4*s(t+.13))
    elif name=="walk":
        r.move("Hips",(.022*s(t),0,-.033-.018*c(t*2)))
        r.additive("Hips",-.8,3.8*s(t),yaw)
        r.additive("Spine",2,-3.3*s(t),-yaw*.50)
        r.additive("Chest",.5,-1.7*s(t),-yaw*.65)
    else:
        r.move("Hips",(.014*s(t),.007*s(t+.2),-.029+.005*c(t)))
        r.additive("Hips",1.3,1.7*s(t),.7*s(t+.1))
        r.additive("Spine",.9+1.1*s(t+.06),-.9*s(t),-.9*s(t+.2))
        r.additive("Chest",1.2*s(t+.15),.9*s(t+.2),-1.6*s(t+.17))

    head=(-1.0+1.7*s(t+.13),1.2*s(t+.17),2.6*s(t+.16))
    stance=.61
    cycle_frames=round(CLIPS["walk"][0]*FPS)
    duration=cycle_frames/FPS
    speed=POSE_META["walk"]["forwardSpeedMetersPerSecond"]
    dy_max=duration*speed*stance/2
    for k,j in side.items():
        ankle=r.sole[k]
        if name=="walk":
            phase=(t+(.5 if k=="L" else 0))%1.0
            if phase<stance:
                u=phase/stance
                y=-dy_max+2*dy_max*u
                lift=0.0
                pitch=-9*(1-smoothstep(u/.23)) + 9*smoothstep((u-.65)/.35)
            else:
                u=(phase-stance)/(1-stance)
                # Heel-strike and toe-off both meet the world-relative velocity of stance.
                x0,x1=dy_max,-dy_max
                m=duration*speed*(1-stance)
                y=(2*u**3-3*u*u+1)*x0+(u**3-2*u*u+u)*m+(-2*u**3+3*u*u)*x1+(u**3-u*u)*m
                lift=.103*math.sin(math.pi*u)**1.78
                pitch=9-18*ease(u)
            z=ankle.z+lift+max(0,math.sin(math.radians(pitch)))*.078
            r.leg(k,(ankle.x*.79,ankle.y+y,z),pitch,yaw=3*j)
            r.additive(k+"_Toe",-8*ease((phase-.44)/.17)*(1-ease((phase-.64)/.16)))
        elif name in ("sit_sofa","watch_movie","board_game"):
            shift=.47 if name=="board_game" else (.46 if name=="watch_movie" else .43)
            r.leg(k,(ankle.x+j*.008,ankle.y-shift+(.055 if j<0 else -.029),ankle.z),
                  yaw=-j*7)
        else:
            r.leg(k,(ankle.x-j*.019,ankle.y+(.05 if j<0 else -.028),ankle.z),yaw=-j*7)

    for k,j in side.items():
        rs=r.shoulder[k]
        side_x=abs(rs.x)+.052
        z_arm=.486*r.h
        target=(j*side_x,rs.y-.038+.017*s(t+j*.1),z_arm+.008*c(t+j*.06))
        pole=None
        pointing=None
        twist=-j*8
        clav=0
        if name=="walk":
            swing=s(t+(.5 if k=="L" else 0)+.18)
            target=(j*(side_x-.006),rs.y+.02+.175*swing,z_arm+.03*max(swing,0))
            pole=(j*.39,.34,z_arm+.19)
            twist=j*6
        elif name=="talk":
            g1=bump(t,.10,.27,.39,.56)
            g2=bump(t,.55,.72,.83,.98)
            if k=="R":
                a=g1+.31*g2
                target=(j*(side_x+.125*a),rs.y-.05-.24*a,z_arm+.28*a)
                pointing=(.27-.15*a,-.09-.37*a,-.94+1.01*a)
                twist=-32*a
            else:
                a=.38*g1+.85*g2
                target=(j*(side_x+.092*a),rs.y-.04-.14*a,z_arm+.16*a)
                pointing=(-.24,-.35,-1+a*.70)
                twist=15*a
            head=(-1+2.7*s(2*t+.08),2.3*s(t+.1),6*s(t+.13))
        elif name in ("sit_sofa","watch_movie","board_game"):
            # Resting palms sit on the upper thighs. Anchors are measured from the floor.
            target=(j*.141,-.26,.642 if name!="board_game" else .656)
            pointing=(j*.13,-1,-.28)
            if name=="sit_sofa":
                target=(j*.143,-.262+.010*s(t+j*.12),.647+.011*s(t+j*.13))
                head=(1.6+1.9*s(t),2.7*s(t+.1),8.0*s(t+.1))
            elif name=="watch_movie":
                react=bump(t,.18,.31,.50,.72)
                if k=="R":
                    target=(j*.146,-.258-.040*react,.648+.075*react)
                    pointing=(.08,-1,.12+.46*react)
                head=(-8-2.5*react,1.1*s(t),3*s(t))
            else:
                g=bump(t,.09,.24,.50,.67)
                grab=bump(t,.23,.32,.45,.56)
                if k=="R":
                    target=(j*(.147-.109*g),-.259-.272*g,.656+.156*g+.046*grab)
                    pointing=(.08,-.78,-.31+.12*grab)
                    pole=(j*.52,.045,.78)
                else:
                    target=(j*.147,-.32-.125*g,.659+.143*g)
                    pointing=(-.1,-.96,-.24)
                    pole=(j*.49,.045,.76)
                head=(13+8*g,-1.7*g,8.0*g)
        elif name=="cook":
            # Stirring wrist follows an ellipse over the cookware at the 0.88m worktop.
            a=2*t
            if k=="R":
                target=(j*(.237+.077*c(a)),-.395+.066*s(a),.995+.020*c(a))
                pole=(j*.54,.12,.87)
                pointing=(.16*c(a),-.85,-.38+.10*s(a))
                twist=-16+13*s(a)
            else:
                target=(j*(.231+.011*c(t)),-.356-.012*s(t),.945+.008*c(a))
                pole=(j*.48,.08,.90)
                pointing=(-.14,-1,-.20)
            head=(15+2*s(t),-1.2*s(t),4+4*s(t+.22))
        elif name=="paint":
            stroke=bump(t,.10,.22,.73,.85)
            if k=="R":
                pointing=(.03+.08*c(t),-.82,-.73+1.0*stroke+.13*s(2*t))
                # Hand retraction and brush contact use the same calibration as the delivered prop.
                tip_y=-.629+.245*(1.0-stroke)
                wrist_y=tip_y-.172*xyz(pointing).normalized().y
                target=(j*(.195+stroke*(.080*s(2*t)-.078)),wrist_y,1.04+.305*stroke+.041*stroke*c(2*t))
                pole=(j*.58,-.16,1.00)
                twist=-14*stroke
                clav=3.0*stroke
            else:
                target=(j*.236,-.228-.015*s(t),.92+.010*s(t))
                pole=(j*.48,.07,.82)
                pointing=(-.08,-.90,.24)
            head=(2+4*stroke,1.6*s(t),-2+3.0*s(2*t)*stroke)
        elif name=="drink_tea":
            sip=bump(t,.13,.34,.56,.77)
            if k=="R":
                h=r.base("Head").translation
                drink_z=h.z-.140
                target=(j*(.208-.135*sip),-.236+.120*sip,1.019+(drink_z-1.019)*sip)
                pole=(j*.55,.091,.93)
                pointing=(.08-.21*sip,-.35, .80+.07*sip)
                twist=12+29*sip
            else:
                target=(j*.245,-.095-.044*sip,z_arm+.036*sip)
            head=(-1-7.9*sip,1.6*s(t),-2-2.2*sip)
        elif name=="wave":
            rise=bump(t,.05,.35,.64,.96)
            bow=s(3*t+.18)*bump(t,.24,.355,.60,.742)
            if k=="R":
                target=(j*(side_x+.155*rise+.080*bow),-.057-.12*rise-.017*bow,z_arm+(r.h*.815-z_arm)*rise+.023*bow)
                pole=(j*.62,.055,z_arm+.22+.14*rise)
                # Wrist follows an arc through the change from down to upright.
                arc=math.pi*rise
                pointing=(.21*rise+.73*math.sin(arc)+.77*bow,-.20+.10*rise,-math.cos(arc))
                twist=-16*rise
                clav=5.0*rise
            head=(1.2+4.4*rise,-3.6*rise,-8.5*rise+2.5*bow)
        if pointing is not None and k=="R" and j<0.:
            pointing=(-pointing[0],pointing[1],pointing[2])
            twist=-twist
        r.arm(k,target,pole,pointing,twist,clav)
        if name=="wave" and k=="R":
            r.wave_palm(k,pointing,bump(t,.08,.28,.69,.94))
        curl={"idle":.17,"talk":.14,"walk":.33,"sit_sofa":.12,"watch_movie":.12,
              "cook":.56 if k=="R" else .48,"paint":.61 if k=="R" else .24,
              "board_game":.17+.54*bump(t,.144,.27,.54,.67) if k=="R" else .18,
              "drink_tea":.73 if k=="R" else .16,
              "wave":.15*(1-bump(t,.07,.27,.68,.94)) if k=="R" else .14}[name]
        spread=5.5 if k=="R" and name=="wave" else (2.3 if name=="talk" else .55)
        r.fingers(k,curl,spread)
    r.additive("Neck",head[0]*.37,head[1]*.35,head[2]*.38)
    r.additive("Head",head[0]*.63,head[1]*.65,head[2]*.62)

MORPHS=("Blink_Left","Blink_Right","Mouth_Open","Mouth_Wide","Mouth_Round","Smile")

def facial(name,t,seconds):
    # Blinks as short close/hold/open gestures. These are silent demonstration phonemes, not an audio lip-sync.
    at={"idle":(.37,.84),"talk":(.216,.785),"walk":(),"sit_sofa":(.337,.815),"watch_movie":(.288,.832),
        "cook":(.40,.81),"paint":(.152,.718),"board_game":(.305,.78),"drink_tea":(.298,.685),"wave":(.49,)}[name]
    def blink(delayed=0):
        return max((bump(t,(p*seconds-.09+delayed)/seconds,(p*seconds-.012+delayed)/seconds,
                         (p*seconds+.026+delayed)/seconds,(p*seconds+.14+delayed)/seconds) for p in at), default=0.)
    smile={"idle":.10,"talk":.15,"walk":.08,"sit_sofa":.12,"watch_movie":.15,"cook":.08,
           "paint":.094,"board_game":.13,"drink_tea":.08,"wave":.30}[name]
    smile*=bump(t,.045,.19,.68,.91)
    open_=wide=round_=0.
    if name=="talk":
        calls=[(.09,.16,.29,.12,.20),(.18,.235,.45,.43,.01),(.27,.34,.64,.20,.05),
               (.39,.45,.36,.15,.46),(.48,.57,.53,.42,.09),(.60,.66,.28,.18,.42),
               (.69,.745,.65,.27,.18),(.765,.844,.42,.10,.34),(.88,.94,.33,.31,.05)]
        for t0,peak,a,b,c_ in calls:
            u=bump(t,t0,peak,peak+.014,peak+.047)
            open_=max(open_,a*u); wide=max(wide,b*u); round_=max(round_,c_*u)
    if name=="drink_tea":
        round_=.27*bump(t,.31,.42,.52,.62)
    return [blink(),blink(.014),open_,wide,round_,smile]

def _interpolation(action):
    try:
        # Legacy API remains available in Blender 4.3 for single-slot actions.
        for f in action.fcurves:
            for kp in f.keyframe_points:
                kp.interpolation="LINEAR"
    except AttributeError:
        pass

def _track(owner,action,slot,name):
    ad=owner.animation_data
    track=ad.nla_tracks.new()
    track.name=name
    strip=track.strips.new(name,1,action)
    if slot is not None and hasattr(strip,"action_slot"):
        strip.action_slot=slot
    strip.blend_type="REPLACE"
    strip.extrapolation="NOTHING"
    track.mute=True
    return track

def install(armature=None,morph_owners=None):
    """Add exactly ten actions to the supplied character. Returns morph datablocks for preview."""
    armature=armature or next(o for o in bpy.context.scene.objects if o.type=="ARMATURE")
    if morph_owners is None:
        arm_meshes=[o for o in bpy.context.scene.objects if o.type=="MESH" and
                    (o.parent==armature or any(m.type=="ARMATURE" and m.object==armature for m in o.modifiers))]
        morph_owners=[o.data.shape_keys for o in arm_meshes if o.data.shape_keys and
                      any(n in o.data.shape_keys.key_blocks for n in MORPHS)]
    morph_owners=list(dict.fromkeys(morph_owners))
    bpy.context.scene.render.fps=FPS
    bpy.context.scene.render.fps_base=1.
    armature.animation_data_clear()
    for owner in morph_owners:
        owner.animation_data_clear()
    rig=Rig(armature)
    for name,(seconds,_reviewf,_angle) in CLIPS.items():
        last=round(seconds*FPS)
        acts=[]
        owners=[armature]+morph_owners
        for owner in owners:
            ad=owner.animation_data_create()
            ad.use_nla=False
            ad.action=bpy.data.actions.new(name if owner==armature else name+"__face__"+owner.name)
            acts.append(ad.action)
        qprev={}
        for f in range(last+1):
            t=f/last if f!=last else 0.
            choreography(rig,name,t)
            rig.bake_frame(f+1,qprev)
            values=facial(name,t,seconds)
            for owner in morph_owners:
                for mk,val in zip(MORPHS,values):
                    key=owner.key_blocks.get(mk)
                    if key is not None:
                        key.value=val
                        key.keyframe_insert("value",frame=f+1)
        for owner,act in zip(owners,acts):
            _interpolation(act)
            slot=getattr(owner.animation_data,"action_slot",None)
            owner.animation_data.action=None
            _track(owner,act,slot,name)
    for owner in [armature]+morph_owners:
        owner.animation_data.use_nla=True
    for p in armature.pose.bones:
        p.matrix_basis=Matrix.Identity(4)
    for k in morph_owners:
        for kb in k.key_blocks:
            kb.value=0.0
    bpy.context.scene.frame_set(1)
    return armature,morph_owners

def export_glb(path, selected=False, draco=True):
    bpy.ops.export_scene.gltf(filepath=str(path),export_format="GLB",
        use_selection=selected, export_animations=True, export_animation_mode="NLA_TRACKS",
        export_anim_slide_to_zero=True, export_frame_range=False, export_force_sampling=True,
        export_frame_step=1, export_anim_single_armature=False, export_extras=True,
        export_draco_mesh_compression_enable=draco, export_draco_position_quantization=16,
        export_draco_normal_quantization=12)

def _area(name,center,target,power,size,rgb):
    d=bpy.data.lights.new(name,"AREA")
    d.energy=power; d.shape="DISK"; d.size=size; d.color=rgb
    o=bpy.data.objects.new(name,d); bpy.context.scene.collection.objects.link(o)
    o.location=center; o.rotation_euler=(xyz(target)-o.location).to_track_quat("-Z","Y").to_euler()
    return o

def _material(name,rgb,rough=.7,metal=0.):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*rgb,1)
    p.inputs["Roughness"].default_value=rough
    p.inputs["Metallic"].default_value=metal
    return m

def _add_cube(name,dim,loc,mat,bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    ob=bpy.context.object; ob.name=name; ob.dimensions=dim
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    b=ob.modifiers.new("Round edges","BEVEL")
    b.width=bevel; b.segments=3
    ob.data.materials.append(mat)
    return ob

def _add_cylinder(name,radius,depth,loc,mat,vertices=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=depth, location=loc)
    ob=bpy.context.object;ob.name=name; ob.data.materials.append(mat)
    for p in ob.data.polygons: p.use_smooth=len(p.vertices)==4
    return ob

def _add_rod(name,tail,tip,radius,mat):
    vec=xyz(tip)-xyz(tail)
    p=_add_cylinder(name,radius,vec.length,(xyz(tip)+xyz(tail))*.5,mat,20)
    p.rotation_euler=vec.to_track_quat("Z","Y").to_euler()
    return p

def _preview_text(camera,text,name,x,y,size,material,align="LEFT",track=1.2):
    c=bpy.data.curves.new(name,"FONT"); c.body=text; c.align_x=align; c.size=size;c.space_character=track
    o=bpy.data.objects.new(name,c);bpy.context.scene.collection.objects.link(o)
    o.parent=camera;o.location=(x,y,-.35);o.data.materials.append(material)
    return o

def _emission(name,col):
    m=bpy.data.materials.new(name);m.use_nodes=True
    t=m.node_tree;t.nodes.clear(); n=t.nodes.new("ShaderNodeEmission");n.inputs[0].default_value=(*col,1)
    out=t.nodes.new("ShaderNodeOutputMaterial");t.links.new(n.outputs[0],out.inputs[0])
    return m

def review(directory, armature, morphs, names=None, prefix="", render_threads=6, prepare_pose=None):
    """Render one 390x844 stylized proof per named animation. Call only AFTER saving/export."""
    directory=Path(directory); directory.mkdir(parents=True,exist_ok=True)
    scene=bpy.context.scene
    names=names or list(CLIPS)
    cam_data=bpy.data.cameras.new("Motion review")
    cam_data.type="ORTHO";cam_data.ortho_scale=2.40;cam_data.clip_start=.025
    camera=bpy.data.objects.new("Motion review",cam_data)
    scene.collection.objects.link(camera);scene.camera=camera
    scene.render.engine="CYCLES"
    scene.cycles.samples=32
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=4
    scene.render.threads_mode="FIXED";scene.render.threads=render_threads
    scene.render.resolution_x=390;scene.render.resolution_y=844;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    scene.render.film_transparent=False
    scene.view_settings.view_transform="AgX"
    scene.view_settings.look="AgX - Medium High Contrast"
    world=bpy.data.worlds.new("Review environment")
    scene.world=world; world.use_nodes=True
    bg=world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value=(.235,.30,.335,1);bg.inputs[1].default_value=.31
    for ob in scene.objects:
        if ob.type=="LIGHT": ob.hide_render=True
    _area("Key softbox",(-1.9,-3.0,3.8),(0,0,1.04),270,3.0,(1.0,.883,.78))
    _area("Window fill",(2.7,-1.7,2.1),(0,0,1.05),138,2.6,(.76,.86,1.0))
    _area("Rear rim",(1.0,1.9,3.2),(0,0,1.05),205,1.4,(1.0,.91,.78))
    floor=_material("Review slate",(.087,.132,.14),.87)
    support=_material("Review support / clay",(.29,.215,.154),.78)
    foam=_material("Review linen",(.35,.273,.195),.92)
    porcelain=_material("Review ceramic",(.50,.62,.56),.27)
    ink=_material("Review ink",(.025,.055,.054),.54)
    warm=_emission("Warm review label",(.74,.67,.53))
    faded=_emission("Faded review label",(.40,.48,.45))
    _add_cube("Review cyclorama",(200,200,.035),(0,0,-.018),floor,.001)
    title=_preview_text(camera,"","Review title",-.498,1.04,.066,warm,track=1.)
    no=_preview_text(camera,"","Review rubric",-.498,1.138,.025,faded,track=1.39)
    foot=_preview_text(camera,"","Review footer",-.498,-1.129,.026,warm,track=1.26)
    props={}
    try:
        from interaction_props import build
        props=build()
        for prop in props.values(): prop.hide_render=True
    except ImportError:
        pass
    records={}; names_map={"sit_sofa":"Sit on Sofa","watch_movie":"Watch a Movie",
                          "board_game":"Play a Board Game","drink_tea":"Drink Tea"}
    for index,name in enumerate(names):
        sec,frame,deg=CLIPS[name]
        if prepare_pose is not None:
            prepare_pose(name)
        for owner in [armature]+morphs:
            for track in owner.animation_data.nla_tracks:
                track.mute=track.name!=name
        scene.frame_set(frame+1)
        h=armature.pose.bones["Head"].head.z+.14
        y_center=-.235 if name=="board_game" else -.175 if name in ("sit_sofa","watch_movie","cook","paint") else -.04
        x_center=-.065 if name in ("wave","paint","drink_tea") else 0
        center=xyz((x_center,y_center,h/2.0))
        cam_data.ortho_scale=2.37 if h>1.47 else 2.23 if name=="board_game" else 2.18
        w=cam_data.ortho_scale*390/844
        title.location=(w*-.456,cam_data.ortho_scale*.436,-.35)
        no.location=(w*-.456,cam_data.ortho_scale*.476,-.35)
        foot.location=(w*-.456,cam_data.ortho_scale*-.471,-.35)
        angle=math.radians(deg)
        camera.location=center+Vector((3.45*math.sin(angle),-3.45*math.cos(angle),.66 if h>1.47 else .85))
        camera.rotation_euler=(center-camera.location).to_track_quat("-Z","Y").to_euler()
        title.data.body=names_map.get(name,name.title())
        no.data.body=f"MOTION STUDY    /    {list(CLIPS).index(name)+1:02d}"
        foot.data.body=f"{frame/FPS:.2f} s  /  {round(sec*FPS)/FPS:.2f} s      +      30 fps"
        fixtures=[]
        # Minimal physical height cues match room anchors without portraying a fictional room asset.
        if name in ("sit_sofa","watch_movie","board_game"):
            height=.45 if name=="board_game" else .44
            width=.53 if name=="board_game" else .86
            fixtures.append(_add_cube("Seat cushion",(width,.55,.10),(0,.155,height-.05),foam,.036))
            fixtures.append(_add_cube("Seat frame",(width*.96,.49,.21),(0,.16,.22),support,.04))
            fixtures.append(_add_cube("Seat back",(width*.96,.12,.48),(0,.418,.477),foam,.040))
        if name in ("cook","board_game"):
            z=.88 if name=="cook" else .795
            y=-.591 if name=="cook" else -.652
            width=.60 if name=="cook" else .65
            fixtures.append(_add_cube("Table work surface",(width,.40,.044),(0,y,z-.022),support,.018))
            for x in (-width*.41,width*.41):
                fixtures.append(_add_rod("Fixture leg",(x,y,0.0),(x,y,z-.044),.015,support))
            fixtures.append(_add_cylinder("Cooking pan",.121,.064,(-.220,-.552,.911),ink) if name=="cook"
                            else _add_cube("Board game surface",(.34,.24,.018),(.013,-.603,.805),porcelain,.008))
            if name=="board_game":
                for x,y0 in ((-.092,-.54),(-.052,-.59),(.105,-.57),(.049,-.49)):
                    fixtures.append(_add_cylinder("Game piece",.012,.025,(x,y0-.045,.828),ink,12))
        if name=="paint":
            fixtures.append(_add_cube("Canvas",(.35,.023,.47),(-.07,-.645,1.405),porcelain,.009))
            fixtures.append(_add_rod("Easel back support",(-.07,-.83,0),(-.07,-.674,1.62),.017,support))
            for x in (-.235,.095):
                fixtures.append(_add_rod("Easel front support",(x,-.55,0),(x,-.674,1.30),.017,support))
        if name in ("drink_tea","cook","paint","board_game"):
            hand=armature.pose.bones["R_Hand"]; hand_p=armature.matrix_world @ hand.head
            palm=(armature.matrix_world@hand.tail)-hand_p
            role=POSE_META[name]["propRole"]
            if role in props:
                prop=props[role].copy(); prop.name=props[role].name+"_Visible"
                scene.collection.objects.link(prop); prop.hide_render=False;fixtures.append(prop)
                if name=="drink_tea":
                    prop.location=hand_p+palm.normalized()*.102+xyz((-.019,-.025,.050))
                    prop.rotation_euler=(math.radians(-7),0,math.radians(-6))
                elif name=="board_game":
                    prop.location=hand_p+palm.normalized()*.082+xyz((0,0,-.013))
                else:
                    prop.location=hand_p+palm.normalized()*(.078 if name=="paint" else .067)
                    prop.rotation_euler=palm.normalized().to_track_quat("Y","Z").to_euler()
            elif name=="drink_tea":
                hand_p+=palm.normalized()*.102
                # Slightly tapered stoneware cup, open top, with a ceramic handle.
                bpy.ops.mesh.primitive_cone_add(vertices=40,radius1=.036,radius2=.043,depth=.083,
                                                location=hand_p+xyz((.032,-.025,.006)))
                cup=bpy.context.object;cup.name="Tea cup preview";cup.data.materials.append(porcelain);fixtures.append(cup)
                bpy.ops.mesh.primitive_torus_add(major_radius=.025,minor_radius=.0045,
                                                location=cup.location+xyz((-.045,0,.002)),
                                                rotation=(math.pi/2,0,0), major_segments=24,minor_segments=8)
                ob=bpy.context.object;ob.name="Cup handle preview";ob.data.materials.append(porcelain);fixtures.append(ob)
                fixtures.append(_add_cylinder("Tea surface",.0395,.001,cup.location+xyz((0,0,.042)),support))
            elif name!="board_game":
                d=palm.normalized()
                hand_p+=d*.078
                fixtures.append(_add_rod("Held brush" if name=="paint" else "Held spoon",
                                         hand_p-d*.031,hand_p+d*.115,.0055,support))
                fixtures.append(_add_rod("Tip of prop", hand_p+d*.105,hand_p+d*.151,.007,ink))
        scene.render.filepath=str(directory/(prefix+"motion-"+name.replace("_","-")+".png"))
        bpy.ops.render.render(write_still=True)
        records[name]={"frame":frame,"path":scene.render.filepath, "width":390,"height":844}
        for ob in fixtures:
            bpy.data.objects.remove(ob,do_unlink=True)
    for owner in [armature]+morphs:
        for track in owner.animation_data.nla_tracks:
            track.mute=True
    return records

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--export"); parser.add_argument("--save"); parser.add_argument("--preview")
    parser.add_argument("--clips"); parser.add_argument("--prefix",default="")
    parser.add_argument("--draco",action="store_true")
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    arm,morph=install()
    if args.save:
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.save).resolve()))
    if args.export:
        export_glb(Path(args.export).resolve(),draco=args.draco)
    if args.preview:
        review(args.preview,arm,morph,args.clips.split(",") if args.clips else None,args.prefix)

if __name__=="__main__":
    main()
