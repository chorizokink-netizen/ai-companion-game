"""Blender key poses for Marko's backward brush, calibrated by hairstyle."""
from math import pi, sin
from mathutils import Vector
from author_call_contact import rot, safe, slerp, val, matrix_q

V = Vector
# Temple/frontal ridge -> above ear -> sweep back -> release.
# Each row: time, fingertip XYZ at bind head, hand forward slope.
MARKO_CAPTURE = {key: 2.38 for key in ("default","side-sweep","brushed-back")}
CONTACT = {
    'default': (
        (1.72, (-0.065,-0.112,1.706), 0.270),
        (2.12, (-0.062,-0.082,1.722), 0.460),
        (2.56, (-0.072,-0.043,1.717), 0.620),
        (2.93, (-0.079,-0.007,1.716), 0.690),
    ),
    'side-sweep': (
        (1.72, (-0.065,-0.112,1.708), 0.270),
        (2.12, (-0.062,-0.082,1.726), 0.460),
        (2.56, (-0.072,-0.043,1.720), 0.620),
        (2.93, (-0.079,-0.007,1.721), 0.690),
    ),
    'brushed-back': (
        (1.72, (-0.065,-0.124,1.725), 0.270),
        (2.12, (-0.062,-0.087,1.737), 0.460),
        (2.56, (-0.072,-0.043,1.729), 0.620),
        (2.93, (-0.079,-0.007,1.725), 0.690),
    ),
}

def make_marko_tuck_pose(r, t, style):
    r.restore()
    def K(rows): return val(rows,t)
    amp = K(((0,0.),(.38,0.),(1.62,1.),(3.21,1.),(4.44,0.),(5.2,0.)))
    if not amp:
        return 0.,{},None
    brush = K(((0,0.),(.65,0.),(1.65,1.),(2.98,1.),(3.86,0.),(5.2,0.)))
    r.delta('Spine2',rot((0,0,1),.065*amp))
    r.delta('RightShoulder',rot((0,1,0),.105*amp)@rot((0,0,1),.051*amp))
    r.delta('Head',rot((0,1,0),.071*brush)@rot((0,0,1),.055*brush))
    rows = CONTACT[style]
    local = K(tuple((time,V(xyz)) for time,xyz,_ in rows))
    local += K(((0,V((-.055,-.035,.035))),(1.60,V((-.012,-.006,.010))),
                (1.72,V((0,0,0))),(2.93,V((0,0,0))),
                (3.17,V((-.024,.018,.024))),(4.44,V((-.09,.02,.025)))))
    q = r.hand_orientation(V((.31,.86,K(tuple((time,dz) for time,_,dz in rows)))),
                            V((.90,.06,-.44)))
    anchor = r.head_point(local)
    wrist = r.base_world.lerp(r.seat(anchor,q,'tuck-hair'),amp)+V((-.084,-.110,.04))*sin(pi*amp)
    err = r.arm(wrist,slerp(r.base_hand,q,amp**1.65),V((-.54,-.58,-1)),
                sin(pi*amp)**.7)
    r.fingers('tuck-hair',amp)
    # Relax the thumb against the palm rather than splaying it into the ear.
    wrist_orientation=matrix_q(r.bm('RightHand'))
    hand_delta=wrist_orientation@r.rh_native.inverted()
    along,across,normal=(hand_delta@r.rh_ref.col[i] for i in range(3))
    for i in (1,2,3):
        bone='RightHandThumb'+str(i)
        nxt='RightHandThumb'+str(i+1)
        cur=safe(r.pos(nxt)-r.pos(bone))
        target=safe(along*.93-across*(.32 if i==1 else .13)-normal*(.52 if i==1 else .20))
        r.aim(bone,nxt,r.pos(bone)+safe(cur.lerp(target,amp)))
    # Resolve the authored fingertip path on the chosen groom, moving the
    # whole hand along the outer crown normal, never through the scalp.
    # This is Blender-only calibration; the game plays ordinary baked keys.
    fit = K(((0,0.),(1.48,0.),(1.65,1.),(3.13,1.),(3.31,0.),(5.2,0.)))
    if fit > 0:
        normal = V((-.87,.0,.49)).normalized()
        required = 0.
        surface = r.tuck_surface
        for v in surface.hand():
            hit,_,_,dist=surface.hair.ray_cast(v+normal*.07,-normal,.085)
            if hit is not None:
                required=max(required,.07-dist)
        amount=(required+.0014)*fit
        shift=r.head_point(local+normal*amount)-anchor
        err=r.arm(wrist+shift,slerp(r.base_hand,q,amp**1.65),V((-.54,-.58,-1)),
                  sin(pi*amp)**.7)
        anchor+=shift
    return err,{'intent':'finger pads skim front-to-back along the outer groom',
                'measuredAnchor':list(anchor)},None
