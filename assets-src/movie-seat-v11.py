"""Re-bake the centered sofa seat and blanket-relative bowl in Blender 4.3.

  blender -b assets-src/characters/humanoid.blend -t 3 \
    --python assets-src/movie-seat-v11.py -- /tmp/movie-v11
"""
import importlib.util
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
loader=importlib.util.spec_from_file_location('activity_v10',HERE/'activity-motion-v10.py')
v10=importlib.util.module_from_spec(loader)
loader.loader.exec_module(v10)
V=Vector

def sofa_movie(r,t,duration,male=False):
    u=t/duration
    breath=.86*v10.s(u+.15)+.14*v10.s(2*u+.3)
    glance=v10.bump(u,.19,.31,.49,.69)
    r.reset()
    # World seat furniture: center cushion x=-2.47, z=.84, y=.441.
    # Avatar root x=-2.60, z=.84 at yaw +90. Back cushion fronts x≈-2.73.
    # Pelvis sits a little forward of the lower back and near the rear half
    # of the central cushion, with shoulder contact much farther aft.
    r.move('Hips',(.003*v10.s(u),-.011 if male else .010,.529+.0015*breath-r.pelvis.z))
    r.additive('Hips',-3.8+.30*breath,0,.7*v10.s(u))
    r.additive('Spine',(-7.5 if male else -13.1)+.50*breath,.6*v10.s(u),1.2)
    r.additive('Chest',(-4.1 if male else -5.8)+.65*breath,-.4*v10.s(u),4.4+.9*glance)
    for side,j in r.sign.items():
        ankle=r.sole[side]
        # Floor-planted feet with shins carried forward of the tall sofa base.
        r.leg(side,(j*.142,-.560+(.018 if j>0 else -.006),ankle.z-.006),yaw=j*6)
    r.additive('Neck',8.+.8*glance,0,13.)
    r.additive('Head',(11.9 if male else 17.9)+.9*glance,.5*v10.s(u+.36),21.8+1.5*glance)
    center=V((.018,-.255-.010*glance,.710+.009*glance+.003*breath))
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
