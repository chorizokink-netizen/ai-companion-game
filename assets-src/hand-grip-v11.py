"""Blender 4.3: anatomically opposed spoon grip for the two packed v11 hands.

blender -b assets-src/characters/humanoid.blend -t 3 \
    --python assets-src/hand-grip-v11.py -- public/models/activities
"""
import sys
import math
from importlib import import_module
from pathlib import Path
from mathutils import Quaternion, Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
motion=import_module('activity-motion-v10')
prior_cook=motion.cook

# MCP/PIP/DIP and distal skin pad landmarks in packed model coordinates.
# The finger axes are untouched. Only local rotation keys are exported.
LANDMARKS={
    'woman': {
        'Thumb':((-.446,1.056,.203),(-.442,1.047,.236),(-.434,1.034,.265),(-.429,1.027,.275)),
        'Index':((-.487,1.027,.260),(-.488,1.014,.275),(-.488,1.001,.291),(-.486,.995,.296)),
        'Middle':((-.499,1.016,.243),(-.504,.995,.260),(-.509,.975,.276),(-.510,.967,.280)),
        'Ring':((-.507,1.008,.227),(-.516,.989,.238),(-.522,.968,.249),(-.523,.958,.252)),
        'Pinky':((-.510,1.003,.210),(-.515,.987,.215),(-.520,.971,.220),(-.520,.963,.220)),
    },
    'man': {
        'Thumb':((-.470,1.054,.225),(-.464,1.048,.262),(-.454,1.037,.294),(-.450,1.030,.308)),
        'Index':((-.512,1.030,.288),(-.511,1.017,.306),(-.511,1.004,.323),(-.511,.998,.333)),
        'Middle':((-.524,1.016,.272),(-.529,.994,.290),(-.534,.974,.308),(-.538,.966,.317)),
        'Ring':((-.534,1.007,.254),(-.542,.985,.267),(-.549,.964,.280),(-.553,.953,.288)),
        'Pinky':((-.537,.998,.235),(-.543,.980,.241),(-.547,.963,.247),(-.550,.955,.252)),
    }
}
# A diagonally gripped shaft leaves each pad at a different station. Thumb
# presses the rounded shaft from the opposite side to the four finger pads,
# rather than collapsing onto the index finger. Space at the creases and
# rounded pads keeps the phalanges individually defined.
PADS={
    'Thumb':(.013,-.012,-.035),
    'Index':(-.010,.018,-.028),
    'Middle':(-.007,.016,-.009),
    'Ring':(-.008,.017,.013),
    'Pinky':(-.010,.016,.034),
}
CURL={'Thumb':.76,'Index':1.26,'Middle':1.39,'Ring':1.43,'Pinky':1.36}

def enter_rest_landmarks(r,model,digit):
    keys=['R_'+digit+'_'+str(k) for k in (1,2,3)]
    landmarks=[motion.YUP@Vector(v) for v in LANDMARKS[model][digit]]
    original={k:r.relative[k] for k in keys}
    before={k:r.r[k].copy() for k in keys}
    for k,p in zip(keys,landmarks):
        bone=r.m[k].copy()
        bone.translation=p
        parent=r.b[k].parent.name
        base=r.m[parent].copy()
        if parent in keys:base.translation=landmarks[keys.index(parent)]
        r.relative[k]=base.inverted()@bone
    pad=r.qrest[keys[-1]].inverted()@(landmarks[-1]-landmarks[-2])
    return keys,pad,original,before

def target_pad(r,model,digit,target):
    keys,pad,original,before=enter_rest_landmarks(r,model,digit)
    # Constrained CCD finishes the contact while retaining the seeded
    # anatomical curl. Each segment has a separate bound and the thumb
    # bases carry most of the opposition so the tip needn't bend backwards.
    for _ in range(17):
        for k,cap in zip(reversed(keys),(.76,1.05,1.04) if digit=='Thumb' else (.26,.40,.34)):
            center=r.matrix(k).translation
            a=r.matrix(keys[-1])@pad-center
            b=target-center
            if min(a.length,b.length)<1.e-5:continue
            base=r.base(k).to_quaternion()
            delta=(base.inverted()@a.normalized()).rotation_difference(base.inverted()@b.normalized())
            candidate=Quaternion().slerp(delta,.42)@r.r[k]
            diff=candidate.rotation_difference(before[k]).angle
            if diff>cap:candidate=before[k].slerp(candidate,cap/diff)
            r.r[k]=candidate.normalized()
    error=(r.matrix(keys[-1])@pad-target).length
    for k in keys:r.relative[k]=original[k]
    return error

def grip_v11(r,t,duration,model='woman'):
    props,metrics=prior_cook(r,t,duration,model)
    active=motion.window(t,4.70,5.42)*(1-motion.window(t,8.35,8.98))
    if active<1.e-7:return props,metrics
    # Blend toward the authored grasp as the hand catches the spoon. The pot
    # and spoon path themselves, the other hand, and the knife are unchanged.
    grip,q=props['CookSpoon']
    old={key:r.r[key].copy() for key in r.order if key.startswith(('R_Clavicle','R_UpperArm','R_Forearm','R_Hand','R_Thumb','R_Index','R_Middle','R_Ring','R_Pinky'))}
    axis=q@Vector((0,1,0))
    tilt=Quaternion(axis,math.radians(49))
    forward=Vector((.81,.12,-.36))
    forward=tilt@(forward-axis*forward.dot(axis)).normalized()
    normal=axis.cross(forward).normalized()
    reach=.076 if model=='man' else .061
    depth=.023 if model=='man' else .024
    wrist=grip-forward*reach-normal*depth
    actual=motion.align_hand(r,'R',wrist,forward,normal,1.,2.8)
    for digit in PADS:
        for i in (1,2,3):
            key=f'R_{digit}_{i}'
            spin=r.r[key]
            r.r[key]=Quaternion(spin.axis,spin.angle*CURL[digit])
    # Make the thumb’s retargeted pad face the opposing set of fingers.
    for digit,coords in PADS.items():
        if digit=='Thumb' and model=='man':coords=(.022,-.021,-.039)
        target_pad(r,model,digit,grip+tilt@(q@(motion.YUP@Vector(coords))))
    metrics['grip_mm']=1000*(actual-wrist).length
    for key in old:r.r[key]=old[key].slerp(r.r[key],active)
    return props,metrics

if __name__=='__main__':
    motion.cook=grip_v11
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
    for spec in ('cook','cook-man'):motion.bake(out,spec)
