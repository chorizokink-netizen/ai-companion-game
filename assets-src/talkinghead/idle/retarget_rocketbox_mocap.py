"""Retarget the official Microsoft Rocketbox FBXs to this game's Mixamo poses.

Run from the game root using Blender 4.3+. See ROCKETBOX-MOCAP.md for sources.
blender -b -t 4 --python-exit-code 1 --python retarget_rocketbox_mocap.py -- FBX_DIR RUNTIME_AVATAR_DIR OUT_DIR
"""
from hashlib import sha256
import json
from math import degrees, radians
from pathlib import Path
import sys
import bpy
from mathutils import Euler, Quaternion, Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path.cwd()/'assets-src/talkinghead/idle'))
from author_call_contact import C, local_world, map_glb, matrix_q, pack_clip, qxy

COMMIT='0943055db6ec570bcef9f2c8b41c9e5467c808f9'
UPSTREAM='Assets/Animations/all_animations_max_motextr_static'
BASE=Path.cwd()/'assets-src/talkinghead/idle'
FPS=24
TORSO={'Spine':'Spine','Spine1':'Spine1','Spine2':'Spine2','Neck':'Neck','Head':'Head'}
ARMS={name:f'{side[0]} {joint}' for side in ['Left','Right']
      for name,joint in [(side+'Shoulder','Clavicle'),(side+'Arm','UpperArm'),
                         (side+'ForeArm','Forearm'),(side+'Hand','Hand')]}
SOURCES={
 'mira':{
  'idle':('f_idle_neutral_02',.35,6.6,6.6),
  'talking':('f_gestic_talk_relaxed_01',5.4,4.4,4.4),
  'listening':('f_gestic_listen_relaxed_01',.0,5.0,5.0),
  'nod':('f_gestic_listen_accept_03',.0,4.0,4.0),
  'shrug':('f_gestic_shrug_02',.0,4.7,4.8),
 },'marko':{
  'idle':('m_idle_neutral_02',5.8,6.6,6.6),
  'talking':('m_gestic_talk_relaxed_01',.7,4.4,4.4),
  'listening':('m_gestic_listen_relaxed_01',1.8,5.0,5.0),
  'nod':('m_gestic_listen_accept_03',.0,4.0,4.0),
  'shrug':('m_gestic_shrug_02',.0,4.7,4.8),
 }
}
IDENTITY=Quaternion((1,0,0,0))
def smooth(x):
 x=min(1.,max(0.,x))
 return x*x*(3-2*x)
def clamp(x,m):
 return max(-m,min(m,x))

def channels(style):
 if style=='nod':return {k:TORSO[k] for k in ['Neck','Head']}
 if style=='talking':return {**TORSO,**{k:v for k,v in ARMS.items() if k.startswith('Right')}}
 if style=='shrug':return {**TORSO,**{k:v for k,v in ARMS.items() if k.endswith(('Shoulder','Arm'))}}
 return TORSO

def limits(style,name):
 # Gains and rotation envelopes in Blender global anatomical axes: pitch,
 # side tilt and yaw. Keeping yaw particularly quiet protects camera gaze.
 if name in ['Head','Neck']:
  if style=='nod':return (.56,(10.0,2.4,2.2))
  if style=='idle':return (.65,(2.3,1.8,1.4))
  return (.49,(4.0,2.0,1.6))
 if name.endswith('Shoulder'):
  return (.48,(4.0,6.0,5.0))
 if name.endswith('ForeArm'):
  return (.85,(31.,24.,16.))
 if name.endswith('Arm'):
  return (.75,(23.,18.,10.))
 if name.endswith('Hand'):
  return (.44,(9.,7.,6.))
 if style=='idle':return (1.45,(3.0,2.25,1.1))
 return (.65,(4.6,3.8,2.4))

def ready(cast,avatar_dir):
 source=avatar_dir/(cast+'-rb.glb')
 gl,names=map_glb(source)
 neutral=json.loads((BASE/(cast+'-neutral-call.json')).read_text())
 worlds,_=local_world(gl,names,neutral)
 return source,{k:matrix_q(C@m) for k,m in worlds.items()}

def build_clip(cast,style,target_axes,fbx,begin,source_span,duration,output):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.fbx(filepath=str(fbx),ignore_leaf_bones=True,use_anim=True)
 scene=bpy.context.scene
 rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
 action=rig.animation_data.action
 action_lo,action_hi=action.frame_range
 source_fps=scene.render.fps/scene.render.fps_base
 start=min(action_hi,action_lo+source_fps*begin)
 end=min(action_hi,start+source_fps*source_span)
 actual=(end-start)/source_fps
 selected=channels(style)
 supported={name:rig.pose.bones['Bip01 '+source] for name,source in selected.items()}
 def setframe(f):scene.frame_set(int(f),subframe=f-int(f));bpy.context.view_layer.update()
 def qstack():
  world={name:matrix_q(rig.matrix_world@b.matrix) for name,b in supported.items()}
  relative={name:matrix_q(b.parent.matrix).inverted()@matrix_q(b.matrix) for name,b in supported.items()}
  return world,relative
 setframe(start)
 ref_world,ref_local=qstack()
 tracks={k:[] for k in selected}
 times=[i*duration/round(duration*FPS) for i in range(round(duration*FPS)+1)]
 max_angle={k:0 for k in selected}
 for t in times:
  # Resample the capture in real time; the short shrug and approval nod keep
  # their recorded pace and are padded at neutral to a 4 s runtime container.
  pad=max(0.,duration-actual)
  mt=max(0.,min(actual,t-pad*.22))
  setframe(start+source_fps*mt)
  _,relative=qstack()
  ease=smooth(mt/.32)*smooth((actual-mt)/.47)
  for name in selected:
   src=(ref_local[name].inverted()@relative[name]).normalized()
   if src.w<0:src.negate()
   src_world=ref_world[name]@src@ref_world[name].inverted()
   physical=src_world.to_euler('XYZ')
   gain,caps=limits(style,name)
   angles=[radians(clamp(degrees(v)*gain,m))*ease for v,m in zip(physical,caps)]
   motion=target_axes[name].inverted()@Euler(angles,'XYZ').to_quaternion()@target_axes[name]
   motion.normalize()
   if motion.w<0:motion.negate()
   max_angle[name]=max(max_angle[name],degrees(motion.angle))
   tracks[name].append(qxy(motion))
 path=output/f'{cast}-rb-mocap-{style}.glb'
 pack_clip(path,'mocap-'+style,tracks,times)
 # Keep the source notice with each standalone animation artifact.
 blob=path.read_bytes()
 import struct
 json_n=struct.unpack_from('<I',blob,12)[0]
 header=json.loads(blob[20:20+json_n])
 header['asset']['copyright']='Copyright (c) 2020 Microsoft; derived from Microsoft Rocketbox under MIT'
 header['asset']['generator']='Blender 4.3 / Microsoft Rocketbox FBX motion retarget'
 header['extras']={'upstream':f'https://github.com/microsoft/Microsoft-Rocketbox/blob/{COMMIT}/{UPSTREAM}/{fbx.stem}.max.fbx','captureWindowSeconds':[begin,begin+actual]}
 payload=json.dumps(header,separators=(',',':')).encode();payload+=b' '*((-len(payload))%4)
 tail=blob[20+json_n:]
 path.write_bytes(struct.pack('<III',0x46546c67,2,20+len(payload)+len(tail))+struct.pack('<I4s',len(payload),b'JSON')+payload+tail)
 report={'upstream':header['extras']['upstream'],'captureWindowSeconds':[round(begin,3),round(begin+actual,3)],
  'sourceSHA256':sha256(fbx.read_bytes()).hexdigest(),'bytes':path.stat().st_size,
  'sha256':sha256(path.read_bytes()).hexdigest(),'duration':duration,'fps':FPS,'frames':len(times),
  'tracks':list(tracks),'maximumLocalDeltaDegrees':{k:round(v,3) for k,v in max_angle.items()}}
 print(cast,style,report,flush=True)
 return report

if __name__=='__main__':
 source,models,destination=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
 destination.mkdir(parents=True,exist_ok=True)
 report={}
 for cast,cues in SOURCES.items():
  model,axes=ready(cast,models)
  report[cast]={'targetSHA256':sha256(model.read_bytes()).hexdigest(),'clips':{}}
  for style,(name,at,take,length) in cues.items():
   report[cast]['clips'][style]=build_clip(cast,style,axes,source/(name+'.fbx'),at,take,length,destination)
 (destination/'rocketbox-mocap-source-audit.json').write_text(json.dumps(report,indent=2)+'\n')
