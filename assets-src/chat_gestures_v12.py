"""Small reusable conversation overlays, baked on the released Blender rig.

Frame zero is the neutral additive reference. All clips ease back to neutral
and only their authored upper-body bone channels are carried into the pack.
"""
import bpy
import sys
import importlib
from pathlib import Path
from mathutils import Matrix, Vector, Quaternion

sys.path.insert(0,str(Path(__file__).resolve().parent))
from animate_companion import Rig, bump, _interpolation, _track

sys.path.insert(0,str(Path(__file__).resolve().parent/'characters'))
from hand_idle_v9 import choreograph as idle_pose
align_hand=importlib.import_module('activity-motion-v10').align_hand

CLIPS={
    'Chat_Nod':1.48,
    'Chat_HeadTilt':2.65,
    'Chat_HandGesture':2.05,
    'Chat_LookCamera':2.73,
}

def pose(r,name,t):
    r.reset()
    if name=='Chat_Nod':
        p=bump(t,.04,.32,.49,.79)-.19*bump(t,.47,.77,.94,1.3)+.36*bump(t,.70,.97,1.08,1.45)
        r.additive('Neck',2.4*p,-.5*p,.3*p)
        r.additive('Head',8.4*p,1.2*p,-.48*p)
    elif name=='Chat_HeadTilt':
        p=bump(t,.10,.65,1.69,2.60)
        wobble=.53*bump(t,.59,.98,1.39,2.51)
        r.additive('Neck',-.58*p,2.3*p,1.6*p)
        r.additive('Head',1.8*p,7.8*p,-3.9*p)
        r.additive('Chest',.55*wobble,-.70*wobble,.1*wobble)
    elif name=='Chat_HandGesture':
        weight=bump(t,.08,.56,1.24,1.98)
        if weight<=1.e-6:return
        emphasis=bump(t,.61,.89,1.07,1.42)
        # Match the shipped relaxed idle arm, solve an actual mid-chest
        # open hand in Blender, and bake deltas from that neutral pose.
        # This lets live idle sway and the speaking loop keep ownership.
        idle_pose(r,'idle',.19)
        reference={k:q.copy() for k,q in r.r.items()}
        align_hand(r,'R',Vector((-.211-.018*emphasis,-.288-.012*emphasis,1.174+.025*emphasis)),
            Vector((.24,-.37,.90)),Vector((-.32,-.90,-.20)),.095,4.7)
        keys=('R_Clavicle','R_UpperArm','R_Forearm','R_Hand')
        delta={k:(reference[k].inverted()@r.r[k]).normalized() for k in keys}
        r.reset()
        for k,q in delta.items():r.r[k]=Quaternion((1,0,0,0)).slerp(q,weight)
        r.additive('Chest',.6*weight,.9*weight,-.55*weight)
    else:
        p=bump(t,.065,.63,1.84,2.68)
        settle=.27*bump(t,.44,1.12,1.72,2.42)
        r.additive('Neck',-1.6*p,1.6*p,-2.1*p)
        r.additive('Head',-3.1*p,-1.0*settle,-6.8*p)

def bake(path):
    sc=bpy.context.scene
    sc.render.fps=30
    sc.render.fps_base=1.
    arm=next(o for o in sc.objects if o.type=='ARMATURE')
    arm.animation_data_clear()
    r=Rig(arm)
    ad=arm.animation_data_create()
    for name,length in CLIPS.items():
        ad.use_nla=False
        ad.action=bpy.data.actions.new(name)
        action=ad.action
        prev={}
        last=round(length*sc.render.fps)
        for f in range(last+1):
            t=f/sc.render.fps if 0<f<last else 0
            pose(r,name,t)
            r.bake_frame(f+1,prev)
        _interpolation(action)
        slot=getattr(ad,'action_slot',None)
        ad.action=None
        _track(arm,action,slot,name)
    ad.use_nla=True
    for b in arm.pose.bones:b.matrix_basis=Matrix.Identity(4)
    sc.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    arm.select_set(True)
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=2,
        export_extra_animations=True,export_extras=False,export_draco_mesh_compression_enable=False,
    )

if __name__=='__main__':
    bake(Path(sys.argv[sys.argv.index('--')+1]).resolve())
