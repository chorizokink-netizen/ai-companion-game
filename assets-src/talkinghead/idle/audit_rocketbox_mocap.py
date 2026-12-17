"""Replays 24 Hz retargeted GLBs at 48 Hz on the actual evaluated RB meshes.

Run from repository root with Blender 4.3+. See ROCKETBOX-MOCAP.md.
blender -b -t 4 --python-exit-code 1 --python audit_rocketbox_mocap.py -- PREP_DIR ANIMS_DIR AUDIT_JSON
"""
import struct,sys,json
from bisect import bisect_right
from math import degrees
from pathlib import Path
import bpy
from mathutils import Quaternion
from mathutils.bvhtree import BVHTree
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path.cwd()/'assets-src/talkinghead/idle'))
from author_rocketbox_sip import RocketRig
from author_call_contact import C, local_world, fromq, qxy, matrix_q

IDENTITY=Quaternion((1,0,0,0))
RUNTIME_GAINS={'idle':.75,'listening':.78,'talking':.70,'nod':.83,'shrug':.80}

def read_clip(path):
 raw=path.read_bytes()
 size=struct.unpack_from('<I',raw,12)[0]
 g=json.loads(raw[20:20+size])
 bin_start=28+size
 def arr(index,n):
  a=g['accessors'][index];v=g['bufferViews'][a['bufferView']]
  return list(struct.iter_unpack('<'+'f'*n,raw[bin_start+v.get('byteOffset',0):bin_start+v.get('byteOffset',0)+a['count']*n*4]))
 a,=g['animations'];tracks={}
 for c in a['channels']:
  s=a['samplers'][c['sampler']]
  name=g['nodes'][c['target']['node']]['name']
  samples=arr(s['output'],4)
  assert all(abs(q[3]-1)<.00001 and all(abs(v)<.00001 for v in q[:3]) for q in (samples[0],samples[-1]))
  tracks[name]=[fromq(q) for q in samples]
 ts=[v[0] for v in arr(a['samplers'][0]['input'],1)]
 return ts,tracks

def interpolate(clip,time,name):
 ts,tracks=clip
 seq=tracks[name]
 if time<=ts[0]:return seq[0]
 if time>=ts[-1]:return seq[-1]
 i=bisect_right(ts,time)-1
 return seq[i].slerp(seq[i+1],(time-ts[i])/(ts[i+1]-ts[i]))

def pose(r,layers):
 qs={n:fromq(q) for n,q in r.game.items()}
 for role,clip,t,weight in layers:
  for name in clip[1]:
   if role=='talking' and name.startswith(('Left','Right')):continue
   qs[name]=qs.get(name,IDENTITY)@IDENTITY.slerp(interpolate(clip,t,name),weight)
 g,_=local_world(r.gl,r.names,{k:qxy(q) for k,q in qs.items()})
 targets={n:r.Wi@C@g[n]@r.offsets[n] for n in r.pb.keys()}
 for n,b in r.pb.items():
  opts=dict(parent_matrix=targets[b.parent.name],parent_matrix_local=b.parent.bone.matrix_local) if b.parent else {}
  b.matrix_basis=b.bone.convert_local_to_pose(targets[n],b.bone.matrix_local,invert=True,**opts)
 bpy.context.view_layer.update()
 return g

def tri_groups(r):
 mesh=r.body.data;mesh.calc_loop_triangles()
 v=[r.body.matrix_world@x.co for x in mesh.vertices]
 names=[g.name for g in r.body.vertex_groups]
 major=[max([(w.weight,names[w.group]) for w in p.groups],default=(0,''))[1] for p in mesh.vertices]
 tris=[tuple(t.vertices) for t in mesh.loop_triangles]
 torso_names={'Hips','Spine','Spine1','Spine2','Neck','LeftUpLeg','RightUpLeg','LeftShoulder','RightShoulder'}
 hands={side:[t for t in tris if all(major[i].startswith(side+'Hand') for i in t)] for side in ['Left','Right']}
 body=[t for t in tris if all(major[i] in torso_names for i in t)]
 assert len(body)>100 and all(len(ts)>100 for ts in hands.values()) and len(r.face)>100
 return body,hands,r.face,v

def audit(r,groups,baseline_head):
 body,hands,face,_=groups
 eval_=r.body.evaluated_get(bpy.context.evaluated_depsgraph_get())
 p=[eval_.matrix_world@v.co for v in eval_.data.vertices]
 bvh=lambda ts:BVHTree.FromPolygons(p,ts,all_triangles=True)
 fb,tb=bvh(face),bvh(body)
 lip=r.head_point(r.lip)
 out={}
 for side,h in hands.items():
  hb=bvh(h)
  out[side+'FacePairs']=len(hb.overlap(fb))
  out[side+'BodyPairs']=len(hb.overlap(tb))
  out[side+'FingerToLipVerticalClearanceM']=lip.z-max(p[i].z for tri in h for i in tri)
 out['HeadWorldDeltaDegrees']=degrees(baseline_head.rotation_difference(matrix_q(r.bm('Head'))).angle)
 return out

def summarize(samples):
 keys=next(iter(samples.values())).keys()
 return {
  'samples':len(samples),
  'collisionMax':{k:max(s[k] for s in samples.values()) for k in keys if k.endswith('Pairs')},
  'minFingerToLipVerticalClearanceM':{k[:k.index('Finger')]:round(min(s[k] for s in samples.values()),4) for k in keys if k.endswith('M')},
  'maxHeadWorldDeltaDegrees':round(max(min(s['HeadWorldDeltaDegrees'],360-s['HeadWorldDeltaDegrees']) for s in samples.values()),3),
  'contactAtSeconds':{k:[t for t,s in samples.items() if s[k]] for k in keys if k.endswith('Pairs')},
 }

def run(r,groups,clips,name,base_head):
 primary=clips[name]
 ts={}
 for i in range(round(48*primary[0][-1])+1):
  t=i/48
  active=[(name,primary,t,RUNTIME_GAINS[name])]
  if name in ['nod','shrug']:
   base='listening' if name=='nod' else 'talking'
   parent=clips[base]
   # Sample the concurrent actual runtime layers at an offset: strongest
   # capture pose x mature base. The weights below conservatively omit fades.
   active.insert(0,(base,parent,(t+1.4)%parent[0][-1],RUNTIME_GAINS[base]))
  pose(r,active)
  ts[round(t,4)]=audit(r,groups,base_head)
 return summarize(ts)

if __name__=='__main__':
 prep,anims,out=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
 data={'sampleRate':48,'method':'Blender evaluated skinned triangles, nominal TalkingHead stance; both hands/fingers against torso and face. Runtime masks and gains; matched listening+nodding / talking+shrugging envelopes sampled concurrently. No skin, material, or model edits. Not a physical iPhone test.','casts':{}}
 for cast in ['mira','marko']:
  r=RocketRig(prep/(cast+'.glb'),cast)
  groups=tri_groups(r)
  pose(r,[])
  head=matrix_q(r.bm('Head'))
  clips={style:read_clip(anims/f'{cast}-rb-mocap-{style}.glb') for style in RUNTIME_GAINS}
  result={'triangleCounts':{'torso':len(groups[0]),'hands':{side:len(ts) for side,ts in groups[1].items()},'face':len(groups[2])},
          'neutralBaseline':audit(r,groups,head),'clips':{}}
  for name in RUNTIME_GAINS:
   result['clips'][name]=run(r,groups,clips,name,head)
   print(cast,name,result['clips'][name],flush=True)
  data['casts'][cast]=result
  out.write_text(json.dumps(data,indent=2)+'\n')
