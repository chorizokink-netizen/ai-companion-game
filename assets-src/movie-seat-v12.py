"""Blender 4.3: contact-calibrated cinematic seating, gender-specific motion.

  blender -b assets-src/characters/humanoid.blend -t 3 \
    --python assets-src/movie-seat-v12.py -- /tmp/movie-v12

The room anchors the two avatars at (-2.650, .008, .840), yaw +90°.
Both variants share a floor solve and the existing bowl and throw designs.
"""
import importlib.util
import sys
from pathlib import Path
from mathutils import Vector

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
def read(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'))
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

v11=read('movie-seat-v11')
v10=v11.v10
V=Vector

def sofa_movie(r,t,duration,male=False):
    u=t/duration
    breath=.86*v10.s(u+.15)+.14*v10.s(2*u+.3)
    glance=v10.bump(u,.19,.31,.49,.69)
    r.reset()
    # The anchor is 50 mm farther back than in v11. A gently posterior pelvis
    # sets the lumbar surface into the pad without the upper back cutting it.
    r.move('Hips',(.002*v10.s(u),-.024 if male else -.014,
          (.521 if male else .524)+.0012*breath-r.pelvis.z))
    r.additive('Hips',-6.0+.24*breath,0,.53*v10.s(u))
    r.additive('Spine',(3.1 if male else -9.0)+.32*breath,.45*v10.s(u),1.2)
    r.additive('Chest',(-2.2 if male else -3.2)+.39*breath,-.24*v10.s(u),4.4+.9*glance)
    for side,j in r.sign.items():
        ankle=r.sole[side]
        # Maintain the planted footprint as the hips settle rearward;
        # the calf remains ahead of the sofa's rolled seat lip.
        r.leg(side,(j*.140,-.602+(.016 if j>0 else -.008),ankle.z-.006),yaw=j*6)
    r.additive('Neck',6.5+.7*glance,0,13.)
    r.additive('Head',(4.0 if male else 16.8)+.74*glance,.5*v10.s(u+.36),21.1+1.4*glance)
    center=V((.018,-.268-.010*glance,.703+.008*glance+.003*breath))
    near=center-V((.126,0,0))
    q=v10.rot(1.4+.9*v10.s(u+.18),-1.6*v10.c(u),.65*v10.s(u))
    d1=V((.37,-.75,-.38)); n1=V((.80,.05,-.76))
    d2=V((-.48,-.77,.16)); n2=V((-.91,.04,.29))
    er=v10.grip_hand(r,'R',near+q@V((.009,-.010,-.014)),d1,n1,.69,.059,.014,2.8)
    el=v10.grip_hand(r,'L',near+q@V((.235,-.003,-.040)),d2,n2,.70,.059,.017,2.8)
    v10.roll_for(r,'R',d1,-.23);v10.roll_for(r,'L',d2,.23)
    return {'MovieBowl':(near,q)}, {'grip_mm':max(er,el)*1000}

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    out=Path(args[0]).resolve()
    v10.movie=sofa_movie
    v10.bake(out,'movie')
    v10.movie=lambda r,t,duration:sofa_movie(r,t,duration,True)
    v10.bake(out,'movie-man')
