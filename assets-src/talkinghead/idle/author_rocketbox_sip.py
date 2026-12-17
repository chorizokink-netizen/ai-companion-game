"""Bake the Rocketbox-only ceramic cup contacts and audit evaluated skin triangles.

Use Blender 4.3+, from the repo root, after running transport.mjs prepare on both
Rocketbox avatars. Pass PREP_DIR OUTPUT_DIR after --. The default sampled fit
covers full-speed keys and in-between poses at 48 Hz.
"""
import bpy
import sys
import json
from pathlib import Path
from math import sin, cos, tan, radians, pi
from mathutils import Vector as V, Matrix
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode=True
BASE=Path.cwd()/'assets-src/talkinghead/idle'
sys.path.insert(0,str(BASE))
from author_call_contact import (
    Rig, C, basis, local_world, map_glb, matrix_q, qxy, fromq, rot, slerp,
    val, bvh, cup_mesh, pack_clip, CHANT,
)

CHANNELS=('Hips','Spine','Spine1','Spine2','Neck','Head','RightShoulder','RightArm','RightForeArm','RightHand')+CHANT
DURATION=5.5
FPS=24
VIEWS=[V((sin(radians(yaw)),-cos(radians(yaw)),tan(radians(pitch)))).normalized()
       for yaw in range(-60,61,10) for pitch in range(-20,21,10)]

class RocketRig(Rig):
    def __init__(self,path,tag):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path),bone_heuristic='BLENDER')
        self.tag=tag;self.rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
        self.rig.animation_data_clear();self.pb=self.rig.pose.bones
        self.W=self.rig.matrix_world.copy();self.Wi=self.W.inverted()
        gl,nm=map_glb(path)
        self.gl=gl;self.names=nm
        # TalkingHead 1.8.2 "side" template is shared by the avatars.
        self.game=json.loads((BASE/'mira-neutral-call.json').read_text())
        rest,_=local_world(gl,nm,{})
        g,gp=local_world(gl,nm,self.game)
        self.offsets={n:(C@rest[n]).inverted()@self.W@b.bone.matrix_local for n,b in self.pb.items()}
        self.neutral={n:C@g[n]@self.offsets[n] for n in self.pb.keys()}
        self.glb_root_parent={n:matrix_q(gp[n]) for n in self.pb.keys()}
        self.body=bpy.data.objects['Rocketbox_HiPoly'];self.surface=bvh(self.body)
        self.head_rest=self.W@self.pb['Head'].bone.matrix_local
        self.hand_rest=self.W@self.pb['RightHand'].bone.matrix_local
        def rp(n):return self.W@self.pb[n].bone.head_local
        d=(rp('RightHandMiddle1')-rp('RightHand')).normalized()
        cross=(rp('RightHandIndex1')-rp('RightHandPinky1')).normalized()
        n=-d.cross(cross).normalized()
        self.rh_ref=basis(d,n)
        self.rh_native=matrix_q(self.hand_rest)
        self.base_world=self.neutral['RightHand'].translation.copy()
        self.base_hand=matrix_q(self.neutral['RightHand'])
        self.cup_hand=self.hand_orientation(V((.13 if tag=='mira' else -.02,-.94,.44)),V((.98,.16,.03)))
        # Sit the handle just beyond the palm, not the broad cup wall.
        self.cup_offset=self.cup_hand@self.rh_native.inverted()@((rp('RightHandMiddle1')-rp('RightHand'))*.85+n*.014)+V((.055,0. if tag=='mira' else -.011,-.008))
        self.cup_offset+=V((-.034,-.005 if tag=='mira' else .007,.021))
        eye=(rp('LeftEye')+rp('RightEye'))*.5
        lip_z=eye.z-(.071 if tag=='mira' else .082)
        ray,_,_,_=self.surface.ray_cast(V((0,-.4,lip_z)),V((0,1,0)),.52)
        if ray is None:raise RuntimeError('No mouth surface')
        self.lip=ray
        print(tag,'fit rest mouth',list(ray),'eye',list(eye),'hand',list(self.base_world),flush=True)
        self.body.data.calc_loop_triangles()
        xyz=[self.body.matrix_world@v.co for v in self.body.data.vertices]
        tris=[tuple(t.vertices) for t in self.body.data.loop_triangles]
        self.face=[t for t in tris if min(xyz[i].z for i in t)>rp('Neck').z+.018 and max(abs(xyz[i].x) for i in t)<.15]
        hand_x=rp('RightHand').x+.008
        reach_x=rp('RightArm').x-.018
        self.hand=[t for t in tris if min(xyz[i].x for i in t)<hand_x]
        self.arm_triangles=[t for t in tris if min(xyz[i].x for i in t)<reach_x and min(xyz[i].z for i in t)>1.18]
        self.torso=[t for t in tris if min(xyz[i].x for i in t)>reach_x+.018 and max(xyz[i].z for i in t)<rp('Neck').z+.080]
        self.digits={}
        names=[g.name for g in self.body.vertex_groups]
        def digit(i):
            options=[(w.weight,names[w.group]) for w in self.body.data.vertices[i].groups if names[w.group] in CHANT]
            if not options:return None
            return max(options)[1][9:-1]
        labels=[digit(i) for i in range(len(xyz))]
        for name in ['Thumb','Index','Middle','Ring','Pinky']:
            self.digits[name]=[t for t in self.hand if all(labels[i]==name for i in t)]
        # Work from one fixed local quaternion baseline on both rigs.
        Rig.restore(self)
        self.saved_basis={n:b.matrix_basis.copy() for n,b in self.pb.items()}
    def restore(self):
        for n,b in self.pb.items():b.matrix_basis=self.saved_basis[n]
        bpy.context.view_layer.update()

def pose(r,t):
    r.restore()
    def K(rows):return val(rows,t)
    lift=K(((0,0.),(.25,0.),(1.05,1.),(4.20,1.),(4.98,0.),(DURATION,0.)))
    reach=K(((0,0.),(.82,0.),(1.38,.46),(1.80,.55),(2.48,1.),(2.81,1.),(3.43,.57),(3.75,.43),(4.36,0.),(DURATION,0.)))
    sip=K(((0,0.),(1.90,0.),(2.51,1.),(2.79,1.),(3.38,0.),(DURATION,0.)))
    if not lift:return None
    r.delta('Spine2',rot((1,0,0),.010*sip))
    r.delta('Head',rot((1,0,0),-.057*sip)@rot((0,0,1),.029*sip))
    lip=r.head_point(r.lip)
    cup_q=rot((1,0,0),-.22*sip)@rot((0,1,0),.017*sip)
    # Tilt a single sip, take the back rim off the lip along the same route.
    guard=lip+V((-.22,-.23,-.27))
    drop=r.base_world+r.cup_offset+V((-.08,-.064,-.025))
    # A small offset from the geometric contact avoids face penetration.
    rim=V((.075,.044,.049))
    touch=lip-cup_q@rim+V((-.009,-.012,-.003))
    origin=drop.lerp(guard,min(1.,reach/.49)) if reach<=.49 else guard.lerp(touch,(reach-.49)/.51)
    grip=cup_q@r.cup_hand
    wrist=r.base_world.lerp(origin-cup_q@r.cup_offset,lift)+V((-.069,-.064,.035))*sin(pi*lift)
    r.delta('RightShoulder',rot((0,1,0),.074*reach)@rot((0,0,1),.03*reach))
    r.arm(wrist,slerp(r.base_hand,grip,lift**2),V((-.70,-.63,-1.)))
    r.fingers('sip-cup',lift)
    return lip

def replay(r,tracks,t):
    # Audit the baked glTF viewer's 24 Hz keys and their quaternion midpoints.
    f=min(DURATION,t)*FPS
    i=min(round(DURATION*FPS)-1,int(f));u=f-i
    keys={**r.game,**{n:qxy(slerp(fromq(q[i]),fromq(q[i+1]),u)) for n,q in tracks.items()}}
    g,_=local_world(r.gl,r.names,keys)
    targets={n:r.Wi@C@g[n]@r.offsets[n] for n in r.pb.keys()}
    for n,b in r.pb.items():
        options=dict(parent_matrix=targets[b.parent.name],parent_matrix_local=b.parent.bone.matrix_local) if b.parent else {}
        b.matrix_basis=b.bone.convert_local_to_pose(targets[n],b.bone.matrix_local,invert=True,**options)
    bpy.context.view_layer.update()

def socket(r):
    basis=r.native('RightHand').inverted()@C.inverted()@Matrix.LocRotScale(r.pos('RightHand')+rot((1,0,0),-.22)@rot((0,1,0),.017)@r.cup_offset,rot((1,0,0),-.22)@rot((0,1,0),.017),V((1,1,1)))@C
    return basis,{'parent':'RightHand','position':list(basis.translation),'quaternion':qxy(matrix_q(basis))}

def audit(r,cup,local,t):
    d=bpy.context.evaluated_depsgraph_get();o=r.body.evaluated_get(d)
    verts=[o.matrix_world@v.co for v in o.data.vertices]
    def tree(tris):return BVHTree.FromPolygons(verts,tris,all_triangles=True)
    hand,face,body,arm=(tree(xs) for xs in (r.hand,r.face,r.torso,r.arm_triangles))
    trans=C@r.native('RightHand')@local@C.inverted()
    mugverts=[trans@v.co for v in cup.data.vertices]
    mugtris=[tuple(x.vertices) for x in cup.data.loop_triangles]
    mug=BVHTree.FromPolygons(mugverts,mugtris,all_triangles=True)
    wall=BVHTree.FromPolygons(mugverts,[tuple(x.vertices) for x in cup.data.loop_triangles if x.polygon_index<cup['handleFaceStart']],all_triangles=True)
    lip=r.head_point(r.lip)
    # Ray test through the mouth at portrait orbit yaw ±60°, pitch ±20°.
    cover=1.05<=t<=4.20 and any(mug.ray_cast(lip+offset+view*.7,-view,.7)[0] is not None
              for offset in [V((0,0,0)),V((-.022,0,0)),V((.022,0,0)),V((0,0,.009)),V((0,0,-.009))]
              for view in VIEWS)
    # Ignore expected resting contact between hand and flank off-frame.
    pairs={'faceHand':len(face.overlap(hand)),'faceArm':len(face.overlap(arm)),
      'torsoHand':len(body.overlap(hand)), 'mouthCovered':cover}
    if 1.05<=t<=4.20:
        pairs.update(cupFace=len(mug.overlap(face)),cupWallHand=len(wall.overlap(hand)),cupTorso=len(mug.overlap(body)),cupHandleHand=len(mug.overlap(hand))-len(wall.overlap(hand)))
    if 0.0<=t<=DURATION:
        digits=[tree(xs) for xs in r.digits.values() if xs]
        pairs['interDigit']=sum(len(p.overlap(q)) for i,p in enumerate(digits) for q in digits[i+1:])
    return pairs

def render_proof(r,cup,sock,t,dest):
    from author_call_contact import studio
    s,cam=studio(r)
    s.render.resolution_x=510;s.render.resolution_y=640
    s.cycles.samples=10;s.cycles.use_denoising=False
    pose(r,t)
    cup.matrix_world=C@r.native('RightHand')@sock@C.inverted()
    lip=r.head_point(r.lip);target=lip+V((-.04,0,-.009))
    for label,offset in [('front',V((0,-.72,.05))),('three-quarter',V((-.36,-.62,.075)))]:
        cam.location=target+offset
        cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        s.render.filepath=str(dest/f'{r.tag}-sip-{label}.jpg')
        bpy.ops.render.render(write_still=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    prep,dest=map(Path,args[:2]);dest.mkdir(parents=True,exist_ok=True)
    result={}
    for tag in ('mira','marko'):
        r=RocketRig(prep/(tag+'.glb'),tag)
        cup=cup_mesh();cup.data.calc_loop_triangles()
        pose(r,2.65);transform,record=socket(r)
        times=[i/FPS for i in range(round(DURATION*FPS)+1)]
        transform_by_frame={name:[] for name in CHANNELS}
        for t in times:
            pose(r,t)
            for name in CHANNELS:
                q=r.native_quat(name).normalized();series=transform_by_frame[name]
                if series and q.dot(fromq(series[-1]))<0:q.negate()
                series.append(qxy(q))
        file=dest/f'{tag}-rb-idle-sip-cup.glb'
        pack_clip(file,'sip-cup',transform_by_frame,times)
        checked=[]
        for i in range(round(DURATION*48)+1):
            t=i/48;replay(r,transform_by_frame,t);checked.append(audit(r,cup,transform,t))
        maxima={name:max(sample.get(name,0) for sample in checked) for name in set().union(*checked)}
        counts={name:[round(i/48,3) for i,sample in enumerate(checked) if sample.get(name,0)] for name in maxima}
        result[tag]={'cupSocket':record,'bytes':file.stat().st_size,'duration':DURATION,
          'sampleRate':48,'samples':len(checked),'maxima':maxima,
          'coveredDurationUpperBoundSeconds':(max(counts['mouthCovered'])-min(counts['mouthCovered'])+2/48) if counts['mouthCovered'] else 0.,
          'counts':counts}
        (dest/'rocketbox-sip-audit.json').write_text(json.dumps(result,indent=2)+'\n')
        print(tag, file.stat().st_size, maxima, {k:(len(v),min(v),max(v)) for k,v in counts.items() if v},flush=True)
        if '--preview' in args:render_proof(r,cup,transform,2.65,dest)
