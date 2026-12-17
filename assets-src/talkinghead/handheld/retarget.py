"""Bake Microsoft Rocketbox room locomotion as quaternion deltas for TalkingHead.
Run from the repo root:
  blender -b -t 3 --python-exit-code 1 --python assets-src/talkinghead/handheld/retarget.py -- FBX_DIR public/avatars public/anims
The FBXs and hashes are listed in audit.json. Blender 4.x; no runtime character asset is rewritten.
"""
import json, struct, sys
from hashlib import sha256
from pathlib import Path
import bpy
from mathutils import Quaternion
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path.cwd()/'assets-src/talkinghead/idle'))
from author_call_contact import C, local_world, map_glb, matrix_q, pack_clip, qxy

COMMIT='0943055db6ec570bcef9f2c8b41c9e5467c808f9'
TOR={'Hips':'Pelvis','Spine':'Spine','Spine1':'Spine1','Spine2':'Spine2'}
LEG={name:f'{side[0]} {joint}' for side in ('Left','Right') for name,joint in (
 (side+'UpLeg','Thigh'),(side+'Leg','Calf'),(side+'Foot','Foot'),(side+'ToeBase','Toe0'))}
ARMS={name:f'{side[0]} {joint}' for side in ('Left','Right') for name,joint in (
 (side+'Shoulder','Clavicle'),(side+'Arm','UpperArm'),(side+'ForeArm','Forearm'))}
SOURCE={**TOR,**LEG,**ARMS}
# Keep early settling but omit later changes of leg crossing and posture.
TAKES={'mira': {'walk':(0.,1.),'seat':(.04,.77),'rise':(.21,.79)},
       'marko':{'walk':(0.,1.),'seat':(.01,.90),'rise':(.05,.81)}}
FILES={'walk':('xy','walk_slow_01'),'seat':('xyz','sit_down_chair_01'),'rise':('xyz','sit_stand_up_chair_01')}
FPS=24

def read(fbx):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.fbx(filepath=str(fbx),ignore_leaf_bones=True,use_anim=True)
 sc=bpy.context.scene
 arm=next(o for o in bpy.data.objects if o.type=='ARMATURE')
 a,b=arm.animation_data.action.frame_range
 bones={n:arm.pose.bones['Bip01 '+source] for n,source in SOURCE.items() if arm.pose.bones.get('Bip01 '+source)}
 def sample(t):
  f=a+(b-a)*t;sc.frame_set(int(f),subframe=f-int(f));bpy.context.view_layer.update()
  world={n:matrix_q(arm.matrix_world@p.matrix) for n,p in bones.items()}
  relative={n:matrix_q(p.parent.matrix).inverted()@matrix_q(p.matrix) if p.parent else world[n] for n,p in bones.items()}
  return world,relative
 return sample,(b-a)*sc.render.fps_base/sc.render.fps

def merge_glb_metadata(path,extra):
 blob=path.read_bytes();length=struct.unpack_from('<I',blob,12)[0]
 header=json.loads(blob[20:20+length])
 header['asset']['copyright']='Copyright (c) 2020 Microsoft; derived from Microsoft Rocketbox under MIT'
 header['asset']['generator']='Blender / Microsoft Rocketbox FBX motion retarget'
 header['extras']=extra
 raw=json.dumps(header,separators=(',',':')).encode();raw+=b' '*((-len(raw))%4)
 tail=blob[20+length:]
 path.write_bytes(struct.pack('<III',0x46546c67,2,20+len(raw)+len(tail))+struct.pack('<I4s',len(raw),b'JSON')+raw+tail)

def bake(cast,letter,source,models,out):
 gl,names=map_glb(models/(cast+'-rb.glb'))
 neutral=json.loads((Path('assets-src/talkinghead/idle')/(cast+'-neutral-call.json')).read_text())
 worlds,_=local_world(gl,names,neutral)
 target={n:matrix_q(C@worlds[n]) for n in SOURCE}
 ref_reader,_=read(source/(letter+'_sit_down_chair_01.max.fbx'))
 world,rest=ref_reader(TAKES[cast]['seat'][0])
 def motion(n,delta):
  src=(rest[n].inverted()@delta[n]).normalized()
  anatomical=world[n]@src@world[n].inverted()
  return (target[n].inverted()@anatomical@target[n]).normalized()
 result={}
 for role,(directory,stem) in FILES.items():
  file=source/(f'{letter}_{stem}.max.fbx')
  reader,span=read(file)
  start,end=TAKES[cast][role]
  duration=(end-start)*span
  frames=round(duration*FPS)
  times=[duration*i/frames for i in range(frames+1)]
  tracks={}
  for i,t in enumerate(times):
   _,local=reader(start+(end-start)*(i/frames))
   for n in local:
    if n not in world or (role!='walk' and n in ARMS):continue
    q=motion(n,local)
    # Subtle torso while lens stays steady. Keep hips/knees and feet physical.
    amount=(.40 if n!='Hips' else .7) if n in TOR else (.52 if n in ARMS else 1.)
    q=Quaternion((1,0,0,0)).slerp(q,amount)
    track=tracks.setdefault(n,[])
    if track and q.dot(Quaternion((track[-1][3],*track[-1][:3])))<0:q.negate()
    track.append(qxy(q))
  if role=='walk':
   for track in tracks.values():track[-1]=list(track[0])
  if role=='seat':
   for track in tracks.values():track[0]=[0,0,0,1]
  path=out/(cast+'-rb-handheld-'+role+'.glb')
  pack_clip(path,'call-handheld-'+role,tracks,times)
  info={
    'filename':path.name,'sourceSHA256':sha256(file.read_bytes()).hexdigest(),
    'upstream':f'https://github.com/microsoft/Microsoft-Rocketbox/blob/{COMMIT}/Assets/Animations/all_animations_max_motextr_{directory}/{file.name}',
    'rangeSeconds':[round(start*span,4),round(end*span,4)],'durationSeconds':round(duration,4),
  }
  merge_glb_metadata(path,info)
  result[role]={**info,'clipSHA256':sha256(path.read_bytes()).hexdigest(),'bytes':path.stat().st_size,'frames':frames+1,'channels':list(tracks)}
  print('BAKED',cast,role,path.stat().st_size,flush=True)
 return result

if __name__=='__main__':
 source,models,out=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
 data={cast:bake(cast,letter,source,models,out) for cast,letter in [('mira','f'),('marko','m')]}
 Path(__file__).with_name('audit.json').write_text(json.dumps(data,indent=2)+'\n')
