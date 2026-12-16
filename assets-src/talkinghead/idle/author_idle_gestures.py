"""Hand-keyed shared TalkingHead idle actions, authored and baked in Blender.

From the repo root:
  blender -b --python-exit-code 1 --python assets-src/talkinghead/idle/author_idle_gestures.py -- public/anims

Only animated nodes with exact runtime-equivalent bone names are exported. Each
key represents an identity-relative local quaternion; the render consumer
post-multiplies the result onto TalkingHead's freshly resolved pose. There are
no meshes, absolute rest poses, rig scaling, root motion or facial morph data.
"""
from pathlib import Path
import math
import sys

import bpy
from mathutils import Quaternion

FPS=30
# Common world-space camera-facing pose calibration for the two production
# avatars. XYZW here matches the glTF/Three convention. We use these only to
# express a physically intuitive world tilt in a side-specific bone's axis.
NOMINAL_WORLD={
    'Spine':(-.0528782,-.0136459,.0181103,.9983435),
    'Spine1':(-.0308964,-.0243343,-.0157606,.999102),
    'Spine2':(.0354779,-.0301702,-.0467893,.9978185),
    'Neck':(.0490837,-.0278073,-.0462307,.9973366),
    'Head':(.0859228,-.0618728,-.0479434,.9932223),
    'LeftShoulder':(.4890502,.555968,-.5071896,.4410081),
    'RightShoulder':(.4630311,-.5493043,.5733579,.3938625),
}
DURATION={'breath-shift':6.8,'shoulder-stretch':6.0,'soft-laugh':4.8}

# Individual hand-authored motion landmarks, in seconds. These are control
# points for eased holds and releases; Blender bakes them into the final GLBs.
BREATH=[(0,0),(.38,.04),(1.54,1),(1.85,.88),(2.44,.44),(3.36,.0),
        (3.80,.02),(4.86,.68),(5.10,.65),(5.64,.36),(6.34,.0),(6.8,0)]
WEIGHT=[(0,0),(.42,0),(1.67,.68),(2.63,1),(3.11,.87),(4.16,.22),
        (4.71,-.19),(5.23,-.27),(6.17,-.03),(6.8,0)]
CHEST_OPEN=[(0,0),(.58,.05),(1.48,.63),(2.17,1),(2.73,.98),
            (3.23,.81),(4.06,.21),(4.58,-.12),(5.33,-.04),(6,0)]
SCAP_LEFT=[(0,0),(.54,0),(1.38,.68),(2.04,1),(2.45,.95),
           (3.14,.72),(3.82,.29),(4.42,-.07),(5.48,0),(6,0)]
SCAP_RIGHT=[(0,0),(.79,0),(1.62,.65),(2.27,1),(2.71,.96),
            (3.25,.78),(4.03,.22),(4.62,-.06),(5.5,0),(6,0)]
STRETCH_NECK=[(0,0),(.68,0),(1.94,.76),(2.64,.98),(3.04,.89),
              (3.41,.63),(4.18,-.07),(5.32,0),(6,0)]
LAUGH_INCLINE=[(0,0),(.45,0),(.96,.43),(1.42,.97),(1.84,.85),
               (2.24,1),(2.55,.76),(3.22,.44),(3.88,.16),(4.45,0),(4.8,0)]
# Offbeat shoulder/chest rebounds instead of a uniform oscillation.
LAUGH_PULSES=[(0,0),(.68,0),(1.06,.11),(1.40,1),(1.60,.53),(1.78,-.13),
              (2.02,.76),(2.23,.41),(2.42,-.08),(2.63,.37),
              (2.83,.19),(3.10,0),(3.34,-.05),(3.94,0),(4.8,0)]

def envelope(points,t):
    if t<=points[0][0]:return points[0][1]
    if t>=points[-1][0]:return points[-1][1]
    for i,((a,l),(b,r)) in enumerate(zip(points,points[1:])):
        if t<=b:
            # Cubic Hermite with hand-key extrema clamped, giving continuous
            # velocity but never overshooting a breath hold, release or recoil.
            u=(t-a)/(b-a);delta=(r-l)/(b-a)
            ml=mr=0.
            if i:
                q=(l-points[i-1][1])/(a-points[i-1][0])
                if q*delta>0:ml=math.copysign(min(.68*(abs(q)+abs(delta)),2.3*abs(q),2.3*abs(delta)),delta)
            if i+2<len(points):
                q=(points[i+2][1]-r)/(points[i+2][0]-b)
                if q*delta>0:mr=math.copysign(min(.68*(abs(q)+abs(delta)),2.3*abs(q),2.3*abs(delta)),delta)
            return l+(r-l)*(3*u*u-2*u**3)+(b-a)*(ml*(u**3-2*u*u+u)+mr*(u**3-u*u))
    raise AssertionError(t)

def pose_degrees(ident,t):
    if ident=='breath-shift':
        breath=envelope(BREATH,t)
        shy=envelope(BREATH,max(0,t-.11))
        w=envelope(WEIGHT,t);counter=envelope(WEIGHT,max(0,t-.17))
        return {
            'Spine':(-.52*breath, .62*w, -2.35*w),
            'Spine1':(-.77*breath, .44*w, -1.09*w),
            'Spine2':(-1.36*shy, .38*w, .48*w),
            'Neck':(.71*shy, -.51*counter, .55*counter),
            'Head':(.39*shy, -.75*counter, 1.68*counter),
            'LeftShoulder':(.10*shy, .72*w+.47*shy, 1.37*shy+.18*w),
            'RightShoulder':(.21*shy, .48*w-.55*shy,-1.23*shy+.26*w),
        }
    if ident=='shoulder-stretch':
        chest=envelope(CHEST_OPEN,t)
        left=envelope(SCAP_LEFT,t);right=envelope(SCAP_RIGHT,t)
        n=envelope(STRETCH_NECK,t)
        return {
            'Spine':(-.8*chest, -.5*chest, -.37*chest),
            'Spine1':(-1.30*chest, -.40*chest, -.55*chest),
            'Spine2':(-2.31*chest, .62*chest, .53*chest),
            'Neck':(1.47*n, -.58*n, 1.74*n),
            'Head':(1.08*n, 1.36*n, 2.71*n),
            'LeftShoulder':(-1.70*left, 10.1*left, 11.6*left),
            'RightShoulder':(-.95*right, -8.7*right, -10.2*right),
        }
    if ident=='soft-laugh':
        inc=envelope(LAUGH_INCLINE,t)
        pulse=envelope(LAUGH_PULSES,t)
        echo=envelope(LAUGH_PULSES,max(0,t-.079))
        return {
            'Spine':(1.08*inc-.38*pulse, -.22*inc, -1.06*inc),
            'Spine1':(1.31*inc-1.11*pulse, .18*inc, -.79*inc),
            'Spine2':(1.04*inc-1.62*pulse, .41*inc, -.22*inc),
            'Neck':(.75*inc+.57*pulse, .89*inc, -1.48*inc),
            'Head':(4.62*inc+1.58*echo, 2.49*inc, -5.15*inc-.74*echo),
            'LeftShoulder':(-.36*echo, -.49*inc+.29*pulse, .60*inc+3.46*echo),
            'RightShoulder':(-.22*pulse, .18*inc-.37*echo, -.27*inc-2.89*pulse),
        }
    raise KeyError(ident)

def local_delta(bone,xyz):
    a,b,c=(math.radians(v) for v in xyz)
    q=Quaternion((1,0,0),a)@Quaternion((0,1,0),b)@Quaternion((0,0,1),c)
    x,y,z,w=NOMINAL_WORLD[bone]
    reference=Quaternion((w,x,y,z));reference.normalize()
    return (reference.inverted() @ q @ reference).normalized()

def make_clip(ident,target):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    action_name='CallIdle_'+ident.replace('-','_')
    s.name=action_name;s.render.fps=FPS
    s.frame_start=1;s.frame_end=round(DURATION[ident]*FPS)+1
    carrier=bpy.data.objects.new(action_name,None);s.collection.objects.link(carrier)
    for name in NOMINAL_WORLD:
        j=bpy.data.objects.new(name,None);s.collection.objects.link(j)
        j.parent=carrier;j.rotation_mode='QUATERNION'
        for frame in range(s.frame_start,s.frame_end+1):
            t=(frame-1)/FPS
            xyz=(0.,0.,0.) if frame in (s.frame_start,s.frame_end) else pose_degrees(ident,t)[name]
            j.rotation_quaternion=local_delta(name,xyz)
            j.keyframe_insert(data_path='rotation_quaternion',frame=frame,group='Local rotation')
        ac=j.animation_data.action;ac.name=action_name+'_'+name
        for fc in ac.fcurves:
            for k in fc.keyframe_points:k.interpolation='LINEAR'
    s.frame_set(1)
    target.mkdir(parents=True,exist_ok=True)
    # No axis swizzle: scene is empty except for identity-axis data carriers,
    # and delta components are already expressed in the production glTF axes.
    bpy.ops.export_scene.gltf(
        filepath=str(target/f'idle-{ident}.glb'),export_format='GLB',
        export_yup=False,export_animations=True,export_animation_mode='ACTIVE_ACTIONS',
        export_nla_strips_merged_animation_name=action_name,
        export_frame_range=True,export_anim_slide_to_zero=True,
        export_force_sampling=False,export_optimize_animation_size=True,
        export_materials='NONE',export_cameras=False,export_lights=False,
    )

if __name__=='__main__':
    dest=Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else Path('public/anims')
    for ident in DURATION:make_clip(ident,dest)
