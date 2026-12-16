"""Centered cinema blocking on the measured 0.690 m middle sofa cushion.

Blender 4.3: blender -b assets-src/characters/humanoid.blend -t 3 \
    --python assets-src/movie-seat-v13.py -- /tmp/movie-v13
"""
import importlib.util
import math
import sys
from pathlib import Path
from mathutils import Vector

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
def read(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module

v12=read('movie-seat-v12')
v10=v12.v10
V=Vector
# Central box cushion authored x bounds, before rounding; 690 mm depth.
SOFA_BACK,SOFA_FRONT=-2.815,-2.125
ANCHOR=((SOFA_BACK+SOFA_FRONT)*.5,.008,.840)

def hip_angle(r):
    hips=r.matrix('Hips').translation
    neck=r.matrix('Neck').translation
    thighs=sum((r.matrix(k+'_Shin').translation-r.matrix(k+'_Thigh').translation
                for k in ('L','R')),V((0,0,0)))
    return math.degrees(thighs.angle(neck-hips))

def sofa_movie(r,t,duration,male=False):
    u=t/duration
    breath=.86*v10.s(u+.15)+.14*v10.s(2*u+.3)
    glance=v10.bump(u,.19,.31,.49,.69)
    r.reset()
    r.move('Hips',(.002*v10.s(u),-r.pelvis.y,(.521 if male else .525)+.0012*breath-r.pelvis.z))
    r.additive('Hips',-4.9+.3*breath,0,.49*v10.s(u))
    for side,j in r.sign.items():
        ankle=r.sole[side]
        # Soles stay on the floor, just ahead of the rolled seat edge.
        r.leg(side,(j*.143,-.452+(.017 if j>0 else -.009),ankle.z-.006),yaw=j*6)
    r.additive('Chest',(-3.2 if male else -4.1)+.38*breath,-.24*v10.s(u),3.7+.8*glance)
    # Solve the *measured* hip opening instead of assuming Euler pitch is
    # the hip opening. The thigh descends a few degrees toward the knee.
    lo,hi=-35.,14.
    for _ in range(14):
        spine=(lo+hi)*.5
        r.additive('Spine',spine,.45*v10.s(u),1.2)
        if hip_angle(r)>105.+.45*breath:lo=spine
        else:hi=spine
    r.additive('Neck',7.4+.68*glance,0,13.4)
    r.additive('Head',max(6.,min(24.,10.4-spine*.47))+.74*glance,
        .5*v10.s(u+.36),23.8+1.4*glance)
    center=V((.018,-.250-.010*glance,.704+.007*glance+.003*breath))
    near=center-V((.126,0,0));q=v10.rot(1.3+.9*v10.s(u+.18),-1.6*v10.c(u),.65*v10.s(u))
    d1=V((.37,-.75,-.38)); n1=V((.80,.05,-.76))
    d2=V((-.48,-.77,.16)); n2=V((-.91,.04,.29))
    er=v10.grip_hand(r,'R',near+q@V((.009,-.010,-.014)),d1,n1,.69,.059,.014,2.8)
    el=v10.grip_hand(r,'L',near+q@V((.235,-.003,-.040)),d2,n2,.70,.059,.017,2.8)
    v10.roll_for(r,'R',d1,-.23);v10.roll_for(r,'L',d2,.23)
    return {'MovieBowl':(near,q)}, {'grip_mm':max(er,el)*1000}

if __name__=='__main__':
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
    v10.movie=sofa_movie
    v10.bake(out,'movie')
    v10.movie=lambda r,t,duration:sofa_movie(r,t,duration,True)
    v10.bake(out,'movie-man')
