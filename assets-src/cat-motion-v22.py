"""Refine cat sleep/petting only, preserving original v21 action authoring.

blender -b CAT_RIG.blend -t 4 --python cat-motion-v22.py -- OUTPUT
"""
from importlib import import_module
import math
from pathlib import Path
import sys
import bpy
from mathutils import Vector as V,Quaternion as Q
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
base=import_module('cat-motion-v21')
from cat_timing_v22 import DURATION,reaction

original_sofa=base.sofa
original_lids=base.sleeping_lids
original_stroke=base.play
original_strip=base.strip

def sleep(r,t,total):
    u=t/total
    breath=.0013*base.S(2*u)
    r.move('Root',-.117,-.015,.024)
    r.move('Pelvis',0,0,-.106+breath)
    r.turn('Pelvis',2,1.0,12)
    r.turn('Spine',0.0,1.1,33)
    r.turn('Chest',2+breath*110,1.0,33)
    # Place the chin down and across the forepaws with explicitly aimed
    # joints, rather than letting an accumulation of yaw and FK pitch
    # suspend the forehead or muzzle over the bed.
    r.aim('Neck',V((.073,.043,-.012)))
    r.aim('Head',V((.038,.085,-.012-.002*base.S(2*u))))
    r.turn('Ear_L',-8,8,2.4*base.S(2*u))
    r.turn('Ear_R',-6,-7,-3.6*base.S(2*u+.15))
    r.aim('Tail_01',V((.045,-.039,-.067)))
    r.aim('Tail_02',V((.089,-.072,-.037)))
    r.aim('Tail_03',V((.092,-.022,-.005+.004*base.S(u))))
    err=[]
    for i,side in enumerate('LR'):
        a=r.base('Back_'+side+'_Upper').translation
        orient=r.pose('Pelvis').to_quaternion()@r.m['Pelvis'].to_quaternion().inverted()
        direction=orient@V((0,-1,0));direction.z=0;direction.normalize()
        target=a+direction*.061+V((.010 if i else -.008,0,0));target.z=.065+.004*i
        err.append(r.leg('Back',side,target,axis=direction+V((.22 if i else -.18,0,-.27))))
        r.orient('Back_'+side+'_Paw',Q((0,0,1),math.atan2(direction.x,-direction.y)))
    for i,side in enumerate('LR'):
        target=V((.137-.035*i,.006-.018*i,.033+.004*i))
        d=V((.39,.92,0))
        err.append(r.leg('Front',side,target,axis=V((-.60,-.80,0))))
        r.orient('Front_'+side+'_Paw',Q((0,0,1),math.atan2(d.x,-d.y)))
    return err,[]

def sofa_with_response(r,t,total,purr=False):
    # The v21 dispatcher passes through this function for purr. Use the
    # active action name so the old, independently selectable purr stays
    # exactly as shipped and only cat_petting gets the extra reaction.
    e,plants=original_sofa(r,t,total,purr)
    if getattr(bpy.data.objects['Cat_Armature'].animation_data.action,'name',None)!='cat_petting':
        return e,plants
    w=reaction(t)
    u=t/total
    r.move('Pelvis',.002*base.S(u),.022,-.093+.004*base.S(u)+.0065*w)
    r.turn('Spine',-3+1.6*base.S(u+.21)-5.8*w,-.2,1.2)
    r.turn('Chest',16.9+1.1*base.S(2*u+.11)+3.6*w,0,0)
    r.turn('Neck',6+1.8*base.S(u+.12)-3.4*w,.9*base.S(u),3.7*base.S(u))
    r.turn('Head',5.5+1.63*base.S(2*u+.29)-2.5*w,-2*base.S(u),-5+2*base.S(u)+3.2*w)
    e=[]
    for side in 'LR':
        a=1 if side=='L' else -1
        for end,target in {'Front':(a*.049,-.144+(.005 if a==1 else 0),.030),'Back':(a*.067,.134,.046)}.items():
            e.append(r.leg(end,side,V(target),spread=a*.13))
    return e,plants

def body_clip(r,t,total):
    if getattr(bpy.data.objects['Cat_Armature'].animation_data.action,'name',None)=='cat_petting':
        return sofa_with_response(r,t,total,True)
    return original_stroke(r,t,total)

def keep_tracks(o,name,act,slot):
    if getattr(o,'name','')=='Cat_Ball' and name=='cat_petting':
        # The existing Blender loop routes unknown body actions through
        # body_clip. Only the original cat_play drives the ball.
        return
    return original_strip(o,name,act,slot)

def lid_clips():
    original_lids()
    mesh=bpy.data.objects['Cat_Details'].data
    owner=mesh.shape_keys
    lids=owner.key_blocks['Cat_Lids_Closed']
    ad=owner.animation_data_create()
    action=bpy.data.actions.new('cat_petting lids');ad.action=action;ad.use_nla=False
    for i in range(round(30*DURATION)+1):
        t=i/30.
        lids.value=max(base.gate(t,.97,1.10,1.53,1.71),base.gate(t,1.83,1.99,2.41,2.60))
        lids.keyframe_insert('value',frame=i,group='Cat_Face')
    slot=getattr(ad,'action_slot',None);ad.action=None
    base.interpolation(action);base.strip(owner,'cat_petting',action,slot)
    ad.use_nla=True;lids.value=0.

base.sleep=sleep
base.sofa=sofa_with_response
base.play=body_clip
base.sleeping_lids=lid_clips
base.strip=keep_tracks
base.CLIPS={**base.CLIPS,'cat_petting':DURATION}
if __name__=='__main__':base.build(Path(sys.argv[sys.argv.index('--')+1]).resolve())
