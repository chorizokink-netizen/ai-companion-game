"""Chair/table constrained chess loop, authored and baked in Blender 4.3.

blender -b assets-src/characters/humanoid.blend --factory-startup -t 3 \
    --python-exit-code 1 --python assets-src/game-seat-v11.py -- public/models/activities
"""
import math
import sys
import importlib
from pathlib import Path
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
motion=importlib.import_module('activity-motion-v10')
V=Vector
UP=motion.UP
bump,s,c=motion.bump,motion.s,motion.c
# Released chair top .4495 world; table top .749. The station root is .008
# above the floor, and the table moves .17m toward the chair in v11.
CHAIR=.4415
TABLE=.741
NEAR_TABLE=.379

def posed_wrist(r,side,wrist,pole,d,n,curl,spread):
    # Solve elbow about a target on the top surface rather than an arbitrary
    # pole before orienting the palm and curling the fingers.
    r.solve(side+'_UpperArm',side+'_Forearm',side+'_Hand',wrist,pole,buffer=.0015)
    b=r.m
    hand=side+'_Hand'
    forward=b[side+'_Middle_1'].translation-b[hand].translation
    across=b[side+'_Pinky_1'].translation-b[side+'_Index_1'].translation
    rest_n=forward.cross(across).normalized()
    if rest_n.x*r.sign[side]>0:rest_n.negate()
    r._hinge(hand,d,n,forward,rest_n,0)
    r.fingers(side,curl,spread)
    return r.matrix(hand).translation

def support(r,side,sex,xbias=0):
    j=r.sign[side]
    shoulder=r.base(side+'_UpperArm').translation
    arm=(r.m[side+'_Forearm'].translation-r.m[side+'_UpperArm'].translation).length
    fore=(r.m[side+'_Hand'].translation-r.m[side+'_Forearm'].translation).length
    x=j*(.234+xbias); z=TABLE+(.052 if sex=='woman' else .057)
    y=shoulder.y-math.sqrt(max(.0002,arm**2-(x-shoulder.x)**2-(z-shoulder.z)**2))
    return V((x,y,z)), fore

# Joint centers and fleshy distal pads sampled from the released fitted
# skins in glTF axes; the old Blender source rig precedes the v10 hand resize.
DIGITS={
    'woman':{
        'Index': ((-.487,1.027,.2596),(-.4878,1.0141,.2748),(-.4878,1.001,.2906),(-.4855,.9908,.3014)),
        'Thumb': ((-.446,1.056,.203),(-.4419,1.0467,.2361),(-.4341,1.0342,.2649),(-.4261,1.0235,.2817)),
    },
    'man':{
        'Index': ((-.5115,1.0298,.2884),(-.5108,1.017,.3056),(-.5105,1.0039,.323),(-.5115,.9941,.3384)),
        'Thumb': ((-.4702,1.0537,.2252),(-.4637,1.0477,.2623),(-.4544,1.0369,.294),(-.4474,1.0273,.316)),
    }
}

def pad_pinch(r,sex,digit,target,weight):
    if weight<.001:return
    keys=['R_'+digit+'_'+str(i) for i in (1,2,3)]
    p=[motion.YUP@V(v) for v in DIGITS[sex][digit]]
    original={key:r.relative[key] for key in keys}
    before={key:r.r[key].copy() for key in keys}
    for i,k in enumerate(keys):
        bone=r.m[k].copy()
        bone.translation=p[i]
        parent=r.b[k].parent.name
        base=r.m[parent].copy()
        if i:base.translation=p[i-1]
        r.relative[k]=base.inverted()@bone
    pad=r.qrest[keys[-1]].inverted()@(p[3]-p[2])
    caps=(.33,.68,1.00) if digit=='Index' else (.42,.87,1.14)
    for _ in range(8):
        for k,cap in zip(reversed(keys),caps):
            origin=r.matrix(k).translation
            start=r.matrix(keys[-1])@pad-origin
            end=target-origin
            if min(start.length,end.length)<1.e-5:continue
            local=r.base(k).to_quaternion().inverted()
            dq=(local@start.normalized()).rotation_difference(local@end.normalized())
            candidate=motion.ID.slerp(dq,.62)@r.r[k]
            angle=candidate.rotation_difference(before[k]).angle
            if angle>cap:candidate=before[k].slerp(candidate,cap/angle)
            r.r[k]=candidate.normalized()
    for k in keys:
        r.r[k]=before[k].slerp(r.r[k],weight)
        r.relative[k]=original[k]

def game_pose(r,t,duration,sex):
    u=t/duration
    r.reset()
    piece=motion.board_piece(t,duration)
    hold=max(bump(t,2.74,3.13,4.72,5.08),bump(t,6.52,6.88,8.37,8.82))
    think=bump(t,.17,.80,1.68,2.43)+.55*bump(t,8.79,9.12,9.41,9.97)
    lean=bump(t,2.32,2.94,4.67,5.34)+.88*bump(t,6.18,6.79,8.45,8.93)
    # Back half of the padded chair, both upper thighs passing over its flat
    # 294 mm front-to-rear support surface; movement should tip, not slide.
    r.move('Hips',(.003*s(u),.043+.002*c(u),CHAIR+(.112 if sex=='woman' else .137)+.0015*s(u)-r.pelvis.z))
    r.additive('Hips',2.2,.65*s(u),.65*s(u))
    r.additive('Spine',30.+1.2*lean,1.1*think,-1.2*lean)
    r.additive('Chest',10.2+.65*lean,0,-1.1*lean)
    for side,j in r.sign.items():
        ankle=r.sole[side]
        # Carry real lower-leg weight to fixed world-space ankle targets and
        # keep both toe lines level when the torso moves above them.
        r.leg(side,(ankle.x-j*.040,ankle.y-.389+(.030 if j<0 else -.019),ankle.z-.007),yaw=-j*5)
    r.additive('Neck',-9.+1.2*lean,.9*think,1.0*think)
    r.additive('Head',-12.+3.3*lean,2.0*think,2.0*think)
    r.additive('R_Clavicle',0,2.0,0)
    r.additive('L_Clavicle',0,-2.0,0)
    # Left elbow/forearm remains on the ash tabletop, beyond its curved edge.
    le,fl=support(r,'L',sex)
    ld=V((.28+.07*lean,-.955,.021+.015*think)).normalized()
    lw=le+ld*fl
    posed_wrist(r,'L',lw,le,ld,V((.07,.05,-1)),.11+.18*lean,4.4)
    # Right elbow supports the thinking pose. From that rest, release to the
    # returned trajectory of the pinched piece, not an independent offset.
    re,fr=support(r,'R',sex,.010)
    head=r.matrix('Head').translation
    chin=head+V((-.039,-.115,-.068))
    think_hand=(chin-re).normalized()
    rest_dir=V((-.265,-.96,.04)).normalized()
    fore=rest_dir.lerp(think_hand,think).normalized()
    parked=re+fr*fore
    d=V((-.12,-.99,.055)).lerp(V((.16,-.30,.93)),think).lerp(V((.03,-.74,-.68)),hold).normalized()
    normal=V((.22,.15,-1.)).lerp(V((.55,-.84,.02)),think).lerp(V((.30,-.10,-1)),hold)
    n=(normal-d*d.dot(normal)).normalized()
    pinch=piece[0]-d*(.070 if sex=='woman' else .075)-n*.012
    pinch+=V((-.024,-.006,.025) if sex=='woman' else (-.029,.016,.028))
    right=parked.lerp(pinch,hold)
    pick_pole=V((-.48,-.17,.755))
    elbow=re.lerp(pick_pole,hold)
    actual=posed_wrist(r,'R',right,elbow,d,n,.23+.40*hold+.27*think,3.3-.9*hold)
    motion.roll_for(r,'R',d,-.28*hold)
    # Tuck the free digits as the thumb/index pinch; otherwise their
    # extensions would reach the board during the lowest pickup frame.
    if hold>.001:
        loose={k:r.r[k].copy() for k in r.hand_bones['R']}
        r.fingers('R',1.18,2.4)
        for k,q in loose.items():
            r.r[k]=q.slerp(r.r[k],hold) if any(d in k for d in ('Middle','Ring','Pinky')) else q
    # Pad centers make contact high on the narrow pawn neck rather than
    # pinching empty space where the wrist marker used to be.
    pad_pinch(r,sex,'Index',piece[0]+V((.012,.003,.006)),hold)
    pad_pinch(r,sex,'Thumb',piece[0]+V((-.020 if sex=='woman' else -.025,-.003,.003)),hold)
    # Check actual FK output before export; fallible skin contact is separately
    # checked by sampling the posed shipped meshes, rather than marker bones.
    left=r.matrix('L_Forearm').translation
    if left.y>-NEAR_TABLE or abs(left.z-le.z)>.004:
        raise ValueError(f'Unsupported left elbow at {t:.2f}: {left}')
    return {'GamePiece':piece}, {'grip_mm':(actual-right).length*1000 if hold>.99 else 0}

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    out=Path(args[0]).resolve()
    for sex in args[1:] or ('woman','man'):
        motion.game=lambda r,t,d,sex=sex:game_pose(r,t,d,sex)
        motion.bake(out,'game-man' if sex=='man' else 'game')
