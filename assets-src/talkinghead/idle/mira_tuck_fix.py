"""Hand-keyed reach, temple contact, behind-ear follow-through, and release."""
from math import pi,sin
from mathutils import Vector as V
from author_call_contact import rot,slerp,val

# Time, temple-to-ear path in the bind head frame. Blender is Z-up.
# These tracks are deliberately different: the waves stand far off the bob,
# and the ponytail's strand begins higher at the temple.
TOUCH={
 'default':((1.71,-.102,1.644),(1.96,-.080,1.651),(2.21,-.055,1.648),(2.51,-.023,1.643)),
 'low-ponytail':((1.74,-.088,1.683),(1.98,-.070,1.678),(2.22,-.051,1.668),(2.51,-.024,1.650)),
 'shoulder-waves':((1.72,-.101,1.650),(1.97,-.078,1.652),(2.21,-.057,1.649),(2.51,-.023,1.645)),
}
MIRA_CAPTURE={'default':1.96,'low-ponytail':1.98,'shoulder-waves':1.97}

def make_mira_tuck_pose(r,t,style):
    r.restore()
    def K(rows):return val(rows,t)
    amp=K(((0,0.),(.42,0.),(1.43,1.),(2.77,1.),(4.05,0.),(5.2,0.)))
    if not amp:return 0.,{},None
    r.delta('Spine2',rot((0,0,1),.065*amp))
    r.delta('RightShoulder',rot((0,1,0),.087*amp)@rot((0,0,1),.056*amp))
    r.delta('Head',rot((0,1,0),.080*amp)@rot((0,0,1),.155*amp))
    rows=TOUCH[style]
    guide=K(tuple((u,V((0,y,z))) for u,y,z in rows))
    normal=V((.80,-.58,.12)) if style=='low-ponytail' else V((.94,-.13,.14))
    d=K(((0,V((.10,.19,.98))),(1.52,V((.11,.25,.96))),
         (2.12,V((.09,.55,.83))),(2.57,V((.03,.82,.57))),
         (2.95,V((.01,.71,.70)))))
    q=r.hand_orientation(d,normal)
    edge=r.tuck_surface.outer(guide.y,guide.z)
    if edge is None:raise ValueError(f'No {style} hair on path at {t:.3f}')
    # Start clear of the temple, trace the locked head-local path and leave
    # laterally before the arm descends. Contact is defined on finger skin,
    # not on the bone endpoint, which sits inside the pad.
    lift=K(((0,.075),(1.43,.040),(rows[0][0],0.),
            (rows[-1][0],0.),(2.81,.056),(3.4,.091),(5.2,.091)))
    # The pad passes close to a legacy bob card between two keys.
    # Give it a millimetre of ease across that interpolated crossing.
    if style=='default':
        lift+=K(((0,0.),(1.97,0.),(2.0,.0018),(2.04,.0018),(2.08,0.),(5.2,0.)))
    aim=r.head_point(edge+V((-lift-.007,0,0)))
    side=(r.bm('Head')@r.head_rest.inverted()).to_3x3()@V((-1,0,0))
    rest_index=r.W@r.pb['RightHandIndex4'].bone.head_local-r.hand_rest.translation
    wrist=r.base_world.lerp(aim-(q@r.rh_native.inverted())@rest_index,amp)+V((-.075,-.109,.027))*sin(pi*amp)
    handq=slerp(r.base_hand,q,amp**1.95)
    pole=V((-.53,-.42,-1))
    # Solve once to measure the flexed index pad location in the live skin.
    err=r.arm(wrist,handq,pole)
    r.fingers('tuck-hair',amp)
    # Close the thumb gently against the hand rather than leaving it
    # opposed into the face while the index pad follows the side strand.
    delta=handq@r.rh_native.inverted()
    along,across,palm=(delta@r.rh_ref.col[i] for i in range(3))
    for i in (1,2,3):
        bone='RightHandThumb'+str(i)
        nxt='RightHandThumb'+str(i+1)
        here=r.pos(bone)
        current=(r.pos(nxt)-here).normalized()
        target=(along*.93-across*.26-palm*(.69 if i==1 else .27)).normalized()
        r.aim(bone,nxt,here+current.lerp(target,amp*.88).normalized())
    if amp>.45:
        # Keep the finger curl while translating the wrist at fixed rotation.
        index=r.pos('RightHandIndex4')
        correction=(aim-index)*amp**5
        wrist+=correction
        err=r.arm(wrist,handq,pole)
        # Keep the entire posed hand on the exterior, including index pads,
        # ring finger and knuckles when the direction turns around the ear.
        hp=r.tuck_surface.hand()
        allowed=0.
        for point in hp:
            surface=r.tuck_surface.outer(point.y,point.z)
            if surface:
                allowed=max(allowed,point.x-surface.x+.0018)
            skin,*_=r.surface.ray_cast(V((-.35,point.y,point.z)),V((1,0,0)),.35)
            if skin:allowed=max(allowed,point.x-skin.x+.00105)
        # Index correction can bring another pad closer to the groom. Use
        # whole-hand support rather than intersecting to force a literal zero.
        if allowed>0:err=r.arm(wrist+side*allowed,handq,pole)
        # Triangle interiors can hit a thin card between two exterior vertices.
        # Step out by at most a few millimetres, and never steer into the hair.
        for _ in range(8):
            overlap,_=r.tuck_surface.measure()
            if not overlap:break
            allowed+=.001
            err=r.arm(wrist+side*allowed,handq,pole)
    return err,{'intent':'finger pads trace the temple strand behind the upper ear',
                'guide':list(edge)},None
