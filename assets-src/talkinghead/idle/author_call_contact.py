"""Blender contact animation authoring; source GLB first converted losslessly with transport.mjs.
blender -b -t 6 --python-exit-code 1 --python author_call_contact.py -- MIRA_PREP MARKO_PREP MIRA_NEUTRAL MARKO_NEUTRAL OUT [--preview]
World-space contact paths are manually keyed in Blender metres. Actions are baked from the
original body rig's Blender pose bones and serialized as native glTF quaternion channels.
"""
import bpy
import sys,json,struct
from math import sin,cos,pi,sqrt
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
from pathlib import Path
from array import array

DEST=None
FPS=24
C=Matrix.Rotation(pi/2,4,'X')
I=Matrix.Identity(4)
Q=Quaternion((1,0,0,0))
V=Vector
FINGERS=dict(Thumb=3,Index=3,Middle=3,Ring=3,Pinky=3)
CHANT=tuple('RightHand'+f+str(n) for f,c in FINGERS.items() for n in range(1,c+1))
CHANNELS=('Hips','Spine','Spine1','Spine2','Neck','Head','RightShoulder','RightArm','RightForeArm','RightHand')+CHANT
T0=(0,0,0)
def mix(a,b,u):return a+(b-a)*u
def soft(t):return t*t*(3-2*t)
def slerp(a,b,u):return a.slerp(b,max(0.,min(1.,u)))
def qxy(q):return [q.x,q.y,q.z,q.w]
def fromq(q):return Quaternion((q[3],*q[:3])).normalized()
def val(keys,t,ease=True):
    if t<=keys[0][0]:return keys[0][1]
    for (a,x),(b,y) in zip(keys,keys[1:]):
        if t<=b:
            r=(t-a)/(b-a);r=soft(r) if ease else r
            if isinstance(x,Quaternion):return slerp(x,y,r)
            return mix(x,y,r)
    return keys[-1][1]
def safe(v):return v.normalized()
def basis(d,n):
    d=safe(d);n=safe(n-d*n.dot(d));s=n.cross(d)
    return Matrix((d,s,n)).transposed()
def rot(axis,angle):return Quaternion(V(axis),angle)
def matrix_q(m):return m.to_3x3().normalized().to_quaternion()
def worldq(o):return matrix_q(o)
def local_world(rest,names,keys):
    parents={}
    for i,node in enumerate(rest['nodes']):
        for child in node.get('children',[]):parents[child]=i
    mats={}
    def at(i):
        if i not in mats:
            node=rest['nodes'][i];q=keys.get(node.get('name'))
            if 'matrix' in node and q is None:
                m=Matrix([node['matrix'][j:j+4] for j in range(0,16,4)]).transposed()
            else:
                r=fromq(q or node.get('rotation',[0,0,0,1]))
                m=Matrix.LocRotScale(V(node.get('translation',T0)),r,V(node.get('scale',(1,1,1))))
            mats[i]=(at(parents[i]) if i in parents else I)@m
        return mats[i]
    return ({name:at(i) for name,i in names.items()}, {name:at(parents[i]) if i in parents else I for name,i in names.items()})
def map_glb(path):
    b=Path(path).read_bytes();j=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
    return j,{n['name']:i for i,n in enumerate(j['nodes']) if 'name' in n}
def pack_clip(dst,id,data,time):
    # Standard GLB animation transport. No armature skin, duplicate meshes or textures;
    # named target nodes carry absolute quaternions in the live TalkingHead local frame.
    chunk=bytearray();views=[];access=[]
    def stream(seq,typ,n):
        col=array('f',seq);buf=col.tobytes();views.append({'buffer':0,'byteOffset':len(chunk),'byteLength':len(buf)})
        chunk.extend(buf);a={'bufferView':len(views)-1,'componentType':5126,'count':n,'type':typ}
        if typ=='SCALAR':a.update(min=[time[0]],max=[time[-1]])
        access.append(a);return len(access)-1
    idx=stream(time,'SCALAR',len(time))
    nodes=[];ch=[];samples=[]
    for name,q in data.items():
        i=len(nodes);nodes.append({'name':name})
        samples.append({'input':idx,'output':stream([v for row in q for v in row],'VEC4',len(time)),'interpolation':'LINEAR'})
        ch.append({'sampler':i,'target':{'node':i,'path':'rotation'}})
    gltf={'asset':{'version':'2.0','generator':'Blender 4.3 / native TalkingHead bone bake'},
          'scene':0,'scenes':[{'nodes':list(range(len(nodes)))}],'nodes':nodes,
          'buffers':[{'byteLength':len(chunk)}],'bufferViews':views,'accessors':access,
          'animations':[{'name':id,'samplers':samples,'channels':ch}]}
    raw=json.dumps(gltf,separators=(',',':')).encode();raw+=b' '*((-len(raw))%4)
    dst.write_bytes(struct.pack('<III',0x46546c67,2,12+16+len(raw)+len(chunk))+struct.pack('<I4s',len(raw),b'JSON')+raw+struct.pack('<I4s',len(chunk),b'BIN\0')+chunk)
def bvh(ob):
    m=ob.data;m.calc_loop_triangles()
    return BVHTree.FromPolygons([ob.matrix_world@v.co for v in m.vertices],[tuple(t.vertices) for t in m.loop_triangles],all_triangles=True)

class Rig:
 def __init__(self,path,key,tag):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path,bone_heuristic='BLENDER')
    self.tag=tag;self.rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
    self.rig.animation_data_clear();self.pb=self.rig.pose.bones
    self.W=self.rig.matrix_world.copy();self.Wi=self.W.inverted()
    gl,nm=map_glb(path);self.names=nm
    self.restg,self.restp=local_world(gl,nm,{})
    self.game=json.loads(Path(key).read_text());g,gp=local_world(gl,nm,self.game)
    self.statics={};self.gbase={};self.offsets={};self.neutral={}
    for name in [b.name for b in self.pb]:
        self.offsets[name]=(C@self.restg[name]).inverted()@self.W@self.pb[name].bone.matrix_local
        self.gbase[name]=g[name]
        self.statics[name]=g[name].inverted()@gp[name] if not self.pb[name].parent else None
        self.neutral[name]=C@g[name]@self.offsets[name]
    self.body=next(o for o in bpy.data.objects if o.name.startswith('Skin_') and o.type=='MESH')
    self.surface=bvh(self.body)
    xyz=[self.body.matrix_world@v.co for v in self.body.data.vertices]
    frames=list(self.body.data.loop_triangles)
    self.fit_faces={
     "face":[tuple(t.vertices) for t in frames if min(xyz[i].z for i in t.vertices)>1.507 and max(abs(xyz[i].x) for i in t.vertices)<.15],
     "hand":[tuple(t.vertices) for t in frames if max(xyz[i].x for i in t.vertices)<-.677],
    }
    self.head_rest=self.W@self.pb['Head'].bone.matrix_local
    self.hand_rest=self.W@self.pb['RightHand'].bone.matrix_local
    def rp(name):return self.W@self.pb[name].bone.head_local
    d=(rp('RightHandMiddle1')-rp('RightHand')).normalized()
    cross=(rp('RightHandIndex1')-rp('RightHandPinky1')).normalized()
    n=-d.cross(cross).normalized()
    self.rh_ref=basis(d,n)
    self.rframe=self.hand_rest.to_3x3().normalized()
    self.rh_native=self.rframe.to_quaternion()
    self.anchors={
     'tuck-hair':rp('RightHandMiddle4')-rp('RightHand')+V((.001,0,-.0007)),
     'listen-cheek':(rp('RightHandMiddle1')-rp('RightHand'))*.46+n*.008,
     'sip-cup':(rp('RightHandMiddle1')-rp('RightHand'))*.85+n*.014
    }
    self.base_world=self.neutral['RightHand'].translation.copy()
    self.base_hand=matrix_q(self.neutral['RightHand'])
    self.cup_hand=self.hand_orientation(V((.13 if tag=='mira' else -.02,-.94,.44)),V((.98,.16,.03)))
    self.cup_offset=self.cup_hand@self.rh_native.inverted()@self.anchors['sip-cup']+V((.020,0. if tag=='mira' else -.011,-.008))
    self.lip_z=1.564 if tag=='mira' else 1.569
    ray,_,_,_=self.surface.ray_cast(V((0,-.27,self.lip_z)),V((0,1,0)),.23)
    self.lip=ray if ray else V((0,-.154,self.lip_z))
    ray,_,_,_=self.surface.ray_cast(V((-.22,-.113,1.565)),V((1,0,0)),.24)
    self.cheek=ray if ray else V((-.058,-.113,1.564))
    self.cheek_push=V((-.029,-.012,-.014) if tag=='mira' else (-.015,-.012,-.006));self.cheek_dir=V((-.44,-.40,.84))
    self.tuck_extra=V((0,0,0));self.cheek_extra=V((0,0,0))
    self.ear_back=V((-.103,-.041,1.624)) if tag=='mira' else V((-.101,-.035,1.632))
    self.glb_root_parent={name:matrix_q(gp[name]) for name in self.pb.keys()}
 def restore(self):
    for name,b in self.neutral.items():self.pb[name].matrix=self.Wi@b;bpy.context.view_layer.update()
 def pos(self,name):return self.W@self.pb[name].head
 def bm(self,name):return self.W@self.pb[name].matrix
 def setorient(self,name,world):
    b=self.pb[name];m=self.bm(name)
    b.matrix=self.Wi@Matrix.LocRotScale(m.translation,world,V((1,1,1)));bpy.context.view_layer.update()
 def delta(self,name,delta):
    if abs(delta.angle)>.00001:self.setorient(name,delta@matrix_q(self.bm(name)))
 def native(self,name):
    return C.inverted()@self.bm(name)@self.offsets[name].inverted()
 def native_quat(self,name):
    bone=self.pb[name];parent=bone.parent
    if not parent:return self.glb_root_parent[name].inverted()@matrix_q(self.native(name))
    return matrix_q(self.native(parent.name)).inverted()@matrix_q(self.native(name))
 def hand_orientation(self,d,n):
    return (basis(d,n)@self.rh_ref.transposed()).to_quaternion()@self.rh_native
 def seat(self,anchor,orientation,ref):
    return anchor-(orientation@self.rh_native.inverted())@self.anchors[ref]
 def aim(self,bone,child,goal):
    root=self.pos(bone);cur=safe(self.pos(child)-root);new=safe(goal-root)
    self.setorient(bone,cur.rotation_difference(new)@matrix_q(self.bm(bone)))
 def arm(self,wrist,pose,pole,align=0.):
    s,e,h='RightArm','RightForeArm','RightHand'
    a,b,c=self.pos(s),self.pos(e),self.pos(h)
    A=(b-a).length;B=(c-b).length
    d=safe(wrist-a);dist=max(abs(A-B)+.001,min(A+B-.001,(wrist-a).length))
    pole=safe(pole-d*d.dot(pole))
    x=(A*A+dist*dist-B*B)/(2*dist)
    joint=a+d*x+pole*sqrt(max(0,A*A-x*x))
    self.aim(s,e,joint);self.aim(e,h,a+d*dist)
    if align>.0001:
        aim=safe(self.pos(h)-self.pos(e))
        normal=pose@self.rh_native.inverted()@self.rh_ref.col[2]
        if abs(aim.dot(normal))>.96:normal=V((1,0,0))
        pose=slerp(pose,self.hand_orientation(aim,normal),align)
    self.setorient(h,pose)
    return (self.pos(h)-wrist).length
 def fingers(self,form,weight):
    hand=self.bm('RightHand')
    wrist=matrix_q(hand)
    palm=wrist@self.rh_native.inverted()@self.rh_ref.col[2]
    shapes={
     'tuck-hair':[(.13,.14,.08),(.09,.27,.11),(.036,.16,.08),(.20,.38,.28),(.26,.39,.33)],
     'listen-cheek':[(.17,.23,.10),(.11,.18,.10),(.12,.19,.09),(.14,.28,.18),(.19,.32,.24)],
     'sip-cup':[(.20,.33,.14),(.32,.68,.44),(.38,.75,.49),(.44,.80,.52),(.47,.80,.55)],
    }
    for (f,n),desired in zip(FINGERS.items(),shapes[form]):
        for i in range(1,n+1):
            name='RightHand'+f+str(i);bone=self.pb[name]
            # Start from bind orientation for opening/touch, then flex in the
            # local finger plane using actual phalanx world position.
            rest=self.W@bone.bone.matrix_local
            parent=bone.parent
            offset=(self.W@parent.bone.matrix_local).inverted()@rest
            anatomical=self.bm(parent.name)@offset
            nxt=self.W@self.pb['RightHand'+f+str(i+1)].bone.head_local
            axis=safe((anatomical.to_3x3()@rest.to_3x3().inverted()@(nxt-rest.translation)).cross(palm))
            bent=rot(axis,desired[i-1])@matrix_q(anatomical)
            self.setorient(name,slerp(matrix_q(self.bm(name)),bent,weight))
    if form=='listen-cheek':
        # Tuck the thumb against the index side of the palm; leaving it
        # opposed as in an open grip buries it in the cheek near the jaw.
        delta=wrist@self.rh_native.inverted()
        along,across,normal=(delta@self.rh_ref.col[i] for i in range(3))
        for i in (1,2,3):
            bone='RightHandThumb'+str(i);nxt='RightHandThumb'+str(i+1)
            cur=safe(self.pos(nxt)-self.pos(bone))
            target=safe(along*.93-across*(.32 if i==1 else .13)-normal*(.46 if i==1 else .18))
            self.aim(bone,nxt,self.pos(bone)+safe(cur.lerp(target,weight)))
 def head_point(self,ref):return self.bm('Head')@self.head_rest.inverted()@ref
 def cup_socket(self):
    # Reconstruct the authored cup world transform relative to the live
    # right-hand native joint, and orient the prop root in glTF x/y/z.
    cup=Matrix.Translation(self.pos('RightHand')+self.cup_offset)
    bind=self.native('RightHand').inverted()@C.inverted()@cup@C
    q=matrix_q(bind)
    return {'parent':'RightHand','position':list(bind.translation),'quaternion':qxy(q)}

def make_contact_pose(r,clip,t):
    r.restore()
    def K(rows):return val(rows,t)
    if clip=='tuck-hair':
        amp=K(((0,0.),(.45,0.),(1.40,1.),(2.42,1.),(3.92,0.),(5.20,0.)))
        if not amp:return 0.,{},None
        r.delta('Spine2',rot((0,0,1),.065*amp))
        r.delta('RightShoulder',rot((0,1,0),.087*amp)@rot((0,0,1),.056*amp))
        r.delta('Head',rot((0,1,0),.084*amp)@rot((0,0,1),.076*amp))
        path=K(((0,V((-.048,-.073,-.03))),(1.39,V((-.034,-.060,-.023))),
                (1.80,V((-.027,-.044,.010))),(2.28,V((-.012,.010,.022))),
                (2.65,V((-.032,.029,-.006))),(3.8,V((-.067,-.022,-.032)))))
        brush=K(((0,0.),(1.35,0.),(1.73,1.),(1.89,1.),(2.09,0.),(5.2,0.)))
        x=(.010 if r.tag=='mira' else .019)*brush
        if r.tag=='mira':x-=K(((0,0.),(1.75,0.),(1.96,.008),(2.38,.011),(2.65,0.),(5.2,0.)))
        anchor=r.head_point(r.ear_back+path+V((x,0,0))+r.tuck_extra*K(((0,0.),(1.40,0.),(1.72,1.),(2.62,1.),(2.88,0.),(5.2,0.))))
        q=r.hand_orientation(V((.12,K(((0,.18),(1.45,.18),(2.25,.84),(3.70,.57))),.94)),V((.92,.17,.04)))
        wrist=r.base_world.lerp(r.seat(anchor,q,clip),amp)+V((-.071,-.151,.034))*sin(pi*amp)
        err=r.arm(wrist,slerp(r.base_hand,q,amp**2.25),V((-.43,-.54,-1)),sin(pi*amp)**.62)
        r.fingers(clip,amp)
        return err,{'intent':'finger brushes along temple then behind ear','measuredAnchor':list(anchor)},None
    if clip=='listen-cheek':
        amp=K(((0,0.),(.32,0.),(1.48,1.),(4.05,1.),(5.23,0.),(6.10,0.)))
        if not amp:return 0.,{},None
        r.delta('Spine2',rot((0,1,0),-.029*amp)@rot((1,0,0),.074*amp))
        r.delta('Neck',rot((0,1,0),-.045*amp))
        r.delta('RightShoulder',rot((0,1,0),.056*amp)@rot((0,0,1),.035*amp))
        r.delta('Head',rot((0,1,0),-.148*amp)@rot((1,0,0),.048*amp))
        anchor=r.head_point(r.cheek+r.cheek_push+r.cheek_extra+V((-.016*sin(pi*amp) if r.tag=='marko' else 0,0,.0014*sin(3*t)*amp)))
        q=r.hand_orientation(r.cheek_dir,V((.92,.08,.32)))
        wrist=r.base_world.lerp(r.seat(anchor,q,clip),amp)+V((-.071,-.151,.034))*sin(pi*amp)
        err=r.arm(wrist,slerp(r.base_hand,q,amp**2.25),V((-.55,-.27,-1)),sin(pi*amp)**.62*min(1.,max(0.,(.94-amp)/.19)))
        r.fingers(clip,amp)
        return err,{'intent':'palm heel supports outer cheek','skinAnchor':list(anchor)},None
    if clip=='sip-cup':
        amp=K(((0,0.),(.25,0.),(.88,1.),(4.98,1.),(5.60,0.),(6.40,0.)))
        phase=K(((0,0.),(.30,0.),(1.12,.42),(1.75,.78),(2.27,1.),
                 (3.15,1.),(3.63,.69),(4.34,.40),(5.15,0.),(6.40,0.)))
        lean=K(((0,0.),(1.40,0.),(2.27,1.),(3.15,1.),(3.73,0.),(6.40,0.)))
        if lean:
            r.delta('Spine2',rot((1,0,0),.017*lean));r.delta('Head',rot((1,0,0),-.072*lean)@rot((0,0,1),.041*lean))
        cup_q=rot((1,0,0),-.268*lean)@rot((0,1,0),.037*lean)
        grip_drop=r.base_world+r.cup_offset+V((0,-.055,0))
        guard=V((-.189,-.298,1.236))
        lip=r.head_point(r.lip)
        rim=V((.075,.044,.049))
        touch=lip-cup_q@rim+V((0,-.006,-.003))
        origin=grip_drop.lerp(guard,min(1.,phase/.44))+V((-.038,-.051,.045))*sin(pi*phase/.44) if phase<=.44 else guard.lerp(touch,(phase-.44)/.56)
        pose=cup_q@r.cup_hand
        wrist=r.base_world.lerp(origin-cup_q@r.cup_offset,amp)+V((-.054,-.070,.040))*sin(pi*amp)
        if amp:r.delta('RightShoulder',rot((0,1,0),.075*phase)@rot((0,0,1),.030*phase))
        err=r.arm(wrist,slerp(r.base_hand,pose,amp**2.35),V((-.44,-.69,-1))) if amp else 0.
        if amp:r.fingers(clip,amp)
        return err,{'intendedRimDistanceM':(origin+cup_q@rim-lip).length,'lip':list(lip)},(origin,cup_q,amp)
    raise RuntimeError(clip)

def audit(r,cup,held,clip):
    ev=r.body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    v=[ev.matrix_world@a.co for a in ev.data.vertices]
    fit={k:BVHTree.FromPolygons(v,f,all_triangles=True) for k,f in r.fit_faces.items()}
    rep={'faceHandPairs':len(fit['face'].overlap(fit['hand']))}
    if held and held[2]>.99:
        origin,q,_=held
        cm=cup.data;cm.calc_loop_triangles()
        cv=[origin+q@a.co for a in cm.vertices]
        mug=BVHTree.FromPolygons(cv,[tuple(t.vertices) for t in cm.loop_triangles],all_triangles=True)
        rep['cupFacePairs']=len(fit['face'].overlap(mug))
        mugBody=BVHTree.FromPolygons(cv,[tuple(t.vertices) for t in cm.loop_triangles if t.polygon_index<cup['handleFaceStart']],all_triangles=True)
        mugHandle=BVHTree.FromPolygons(cv,[tuple(t.vertices) for t in cm.loop_triangles if t.polygon_index>=cup['handleFaceStart']],all_triangles=True)
        rep['cupHandPairs']=len(fit['hand'].overlap(mug))
        rep['cupBodyHandPairs']=len(fit['hand'].overlap(mugBody))
        rep['cupHandleHandPairs']=len(fit['hand'].overlap(mugHandle))
    return rep
def cup_mesh():
    materials=[]
    def color(name,c,rough):
        m=bpy.data.materials.new(name);m.diffuse_color=(*c,1);m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*c,1)
        bs.inputs['Roughness'].default_value=rough;return m
    materials.extend((color('Sea salt · celadon glaze',(.22,.40,.34),.44),
        color('Ivory interior',(.59,.53,.42),.39),color('Warm unglazed foot',(.24,.17,.11),.81),
        color('Tea',(.095,.031,.009),.25),color('Light rim',(.42,.56,.45),.38)))
    v=[];f=[];mi=[]
    def ring(rows,sides=52):
        start=len(v)
        for radius,z,_ in rows:
            for i in range(sides):
                a=2*pi*i/sides;v.append((.075+radius*cos(a),radius*sin(a),z))
        for r in range(len(rows)-1):
            for i in range(sides):
                j=(i+1)%sides;k=start+r*sides;
                f.append((k+i,k+j,k+sides+j,k+sides+i));mi.append(rows[r][2])
    ring(((.0001,-.043,2),(.026,-.043,2),(.030,-.041,2),(.032,-.039,2),(.033,-.034,0),
          (.036,-.025,0),(.039,-.013,0),(.042,.014,0),(.044,.032,0),(.0445,.045,0),
          (.0442,.0487,4),(.0430,.049,4),(.0418,.0475,1),(.0413,.043,1),(.0388,.016,1),
          (.0356,-.012,1),(.0313,-.027,1),(.0270,-.032,1),(.0001,-.033,1)))
    ring(((.0001,.013,3),(.0378,.013,3),(.0382,.0132,3)),48)
    N=30;M=12;base=len(v);handleStart=len(f)
    for i in range(N+1):
        a=pi*.05+pi*.90*i/N
        x=.033-.041*sin(a);z=.038*cos(a)
        tangent=V((-.041*cos(a),0,-.038*sin(a))).normalized()
        radial=V((tangent.z,0,-tangent.x))
        for j in range(M):
            b=2*pi*j/M;tube=.0065+.0014*sin(pi*i/N)
            p=V((x,0,z))+radial*tube*cos(b)+V((0,tube*.86*sin(b),0));v.append(tuple(p))
        if i:
            for j in range(M):
                a0=base+(i-1)*M;j1=(j+1)%M
                f.append((a0+j,a0+j1,a0+M+j1,a0+M+j));mi.append(0)
    mesh=bpy.data.meshes.new('Handheld pottery');mesh.from_pydata(v,[],f);mesh.update()
    import bmesh
    bm=bmesh.new();bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(mesh);bm.free()
    for m in materials:mesh.materials.append(m)
    for poly,i in zip(mesh.polygons,mi):poly.material_index=i;poly.use_smooth=True
    ob=bpy.data.objects.new('IdleCup',mesh);bpy.context.scene.collection.objects.link(ob)
    ob['handleFaceStart']=handleStart
    return ob

def studio(r):
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=6;s.cycles.use_denoising=False
    s.render.resolution_x=340;s.render.resolution_y=480;s.render.resolution_percentage=100
    s.render.image_settings.file_format='JPEG'
    s.view_settings.view_transform='AgX';s.world=bpy.data.worlds.new('Studio');s.world.color=(.19,.19,.19)
    for n,p,col,pow,size in [('Soft key',(-.4,-1.2,2.1),(1,.89,.76),48,1.4),
                 ('Window',(.6,-.55,1.85),(.69,.85,1),18,.8),('Rim',(-.6,.65,2.2),(1,.79,.60),34,.65)]:
        d=bpy.data.lights.new(n,'AREA');d.energy=pow;d.size=size;d.color=col
        o=bpy.data.objects.new(n,d);s.collection.objects.link(o);o.location=p
        o.rotation_euler=(V((0,-.04,1.58))-o.location).to_track_quat('-Z','Y').to_euler()
    data=bpy.data.cameras.new('Call');data.lens=57
    cam=bpy.data.objects.new('Call',data);s.collection.objects.link(cam);s.camera=cam
    for ob in bpy.data.objects:
        if ob.name=='Icosphere':ob.hide_render=True
    return s,cam
def preview(r,cup,clip,t,s,cam,label_angle):
    s.frame_set(round(t*FPS))
    _,_,held=make_contact_pose(r,clip,t)
    cup.hide_render=not held
    if held:
        cup.location,cq,_=held;cup.rotation_mode='QUATERNION';cup.rotation_quaternion=cq
    a,label=label_angle;target=V((0,-.045,1.56))
    cam.location=target+V((sin(a)*.907,-cos(a)*.907,.016))
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    s.render.filepath=str(DEST/f'{r.tag}-{clip}-{label}.jpg')
    bpy.ops.render.render(write_still=True)

durations={'tuck-hair':5.2,'listen-cheek':6.1,'sip-cup':6.4}
TIMES={'tuck-hair':1.94,'listen-cheek':2.60,'sip-cup':2.73}
if __name__=='__main__':
    ARGS=sys.argv[sys.argv.index('--')+1:]
    DEST=Path(ARGS[4]);DEST.mkdir(parents=True,exist_ok=True)
    PRE='--preview' in ARGS
    RESULTS={}
    for idx,tag in enumerate(('mira','marko')):
        r=Rig(ARGS[idx],ARGS[idx+2],tag)
        # Cache the Blender pose-bone local bases after adapting from actual live
        # glTF/Three neutral. Subsequent samples never mutate the bind matrices.
        r.restore()
        r.saved_basis={n:b.matrix_basis.copy() for n,b in r.pb.items()}
        def reset(r=r):
            for n,b in r.pb.items():b.matrix_basis=r.saved_basis[n]
            bpy.context.view_layer.update()
        r.restore=reset
        cup=cup_mesh()
        if idx==0:
            bpy.ops.object.select_all(action='DESELECT');cup.select_set(True);bpy.context.view_layer.objects.active=cup
            bpy.ops.export_scene.gltf(filepath=str(DEST/'idle-cup.glb'),export_format='GLB',use_selection=True,
                export_animations=False,export_texcoords=False)
        if PRE:s,cam=studio(r)
        RESULTS[tag]={}
        takes=[(name,name,duration) for name,duration in durations.items()]
        if tag=='mira':takes.append(('tuck-hair','tuck-hair-shoulder-waves',durations['tuck-hair']))
        for clip,filename,duration in takes:
            if tag=='mira':
                r.tuck_extra=(V((-.028,-.012,-.008)) if filename.endswith('shoulder-waves')
                              else V((-.014,-.004,0.)))
                r.cheek_extra=V((.031,-.044,.008));r.cheek_dir=V((-.49,-.30,.84))
            data={name:[] for name in CHANNELS}; times=[duration*i/round(duration*FPS) for i in range(round(duration*FPS)+1)]
            errors=[];notes={};fitaudit={};r.rig.animation_data_clear()
            if '--blends' in ARGS:
                action=bpy.data.actions.new(clip);action.use_fake_user=True
                r.rig.animation_data_create().action=action
            for frame,t in enumerate(times):
                err,report,held=make_contact_pose(r,clip,t)
                if report:notes[round(t,3)]=report
                errors.append(err)
                if '--fit' in ARGS and frame%max(1,FPS//8)==0:
                    fitaudit[round(t,3)]=audit(r,cup,held,clip)
                for name in CHANNELS:
                    q=r.native_quat(name).normalized()
                    if len(data[name]) and q.dot(fromq(data[name][-1]))<0:q.negate()
                    data[name].append(qxy(q))
                    if '--blends' in ARGS:
                        bone=r.pb[name];basis_now=bone.matrix_basis.copy()
                        bone.rotation_mode='QUATERNION';bone.matrix_basis=basis_now
                        bone.keyframe_insert(data_path='rotation_quaternion',frame=frame+1,group=name)
                if clip=='sip-cup' and abs(t-2.70)<.023 and held and held[2]>.99:
                    origin,cq,_=held
                    bind=r.native('RightHand').inverted()@C.inverted()@Matrix.LocRotScale(origin,cq,V((1,1,1)))@C
                    RESULTS[tag]['cupSocket']={'parent':'RightHand','position':list(bind.translation),'quaternion':qxy(matrix_q(bind))}
            data={n:q for n,q in data.items() if any(abs(fromq(k).dot(fromq(q[0])))<.999998 for k in q[1:])}
            file=DEST/f'{tag}-idle-{filename}.glb';pack_clip(file,clip,data,times)
            RESULTS[tag][filename]={'duration':duration,'bytes':file.stat().st_size,'tracks':list(data),'maxWristResidualM':max(errors)}
            if fitaudit:RESULTS[tag][filename]['fitSamples']=fitaudit
            if notes:
                gaze=min(notes,key=lambda t:abs(t-TIMES[clip]))
                RESULTS[tag][filename]['contactSample']=notes[gaze]
            if PRE:
                r.rig.animation_data_clear()
                for a,l in ((0,'front'),(-.46,'angle')):
                    preview(r,cup,clip,TIMES[clip],s,cam,(a,filename+'-'+l))
        if '--blends' in ARGS:
            r.rig.animation_data_clear();r.restore()
            bpy.ops.wm.save_as_mainfile(filepath=str(DEST/(tag+'-contact-poses.blend')))
    (DEST/'contact-authoring.json').write_text(json.dumps(RESULTS,indent=2)+'\n')
