"""Original cat choreography for the Blender-authored CC0 quadruped.
blender -b CAT_RIG.blend -t 4 --python cat-motion-v21.py -- EXPORT_DIR
All distances are metres. Blender -Y faces forward (+Z in GLB); +Z is up.
"""
import json, math, sys
from pathlib import Path
import bpy
from mathutils import Matrix, Vector as V, Quaternion as Q
from mathutils.bvhtree import BVHTree

FPS=30
WALK=.90
SPEED=.44
STANCE=.61
RUB=2.70
BALL_R=.030
UP=V((0,0,1))
I=Q((1,0,0,0))
TAU=math.tau
CLIPS={
    'cat_sleep':5.4,'cat_walk_in_place':WALK,'cat_sofa_sit':4.2,
    'cat_purr':3.6,'cat_rub':RUB,'cat_play':3.2,
}
def clip(x,a=0.,b=1.):return min(max(x,a),b)
def E(x):
    x=clip(x)
    return x*x*x*(x*(6*x-15)+10)
def gate(t,a,b,c,d):return E((t-a)/(b-a))*(1-E((t-c)/(d-c)))
def S(t):return math.sin(TAU*t)
def C(t):return math.cos(TAU*t)
def R(x=0,y=0,z=0):
    return Q((0,0,1),math.radians(z))@Q((0,1,0),math.radians(y))@Q((1,0,0),math.radians(x))

class Cat:
    def __init__(self,rig):
        self.b={p.name.removeprefix('Cat_'):p for p in rig.pose.bones}
        self.m={k:p.bone.matrix_local.copy() for k,p in self.b.items()}
        self.parent={k:p.parent.name.removeprefix('Cat_') if p.parent else None for k,p in self.b.items()}
        self.rest={k:(self.m[self.parent[k]].inverted()@v if self.parent[k] else v) for k,v in self.m.items()}
        self.ready()
    def ready(self):
        self.q={k:I.copy() for k in self.b};self.l={k:V((0,0,0)) for k in self.b}
    def base(self,k):
        p=self.parent[k]
        return self.pose(p)@self.rest[k] if p else self.rest[k]
    def pose(self,k):
        return self.base(k)@Matrix.Translation(self.l[k])@self.q[k].to_matrix().to_4x4()
    def aim(self,k,d):
        local=self.base(k).to_3x3().inverted()@d.normalized()
        self.q[k]=V((0,1,0)).rotation_difference(local)
    def turn(self,k,*angles):
        if k not in self.b:return
        rest=self.m[k].to_quaternion()
        self.q[k]=rest.inverted()@R(*angles)@rest
    def move(self,k,x,y,z):
        self.l[k]=self.base(k).to_3x3().inverted()@V((x,y,z))
    def orient(self,k,q):
        self.q[k]=self.base(k).to_quaternion().inverted()@q@self.m[k].to_quaternion()
    def leg(self,end,side,target,angle=0,spread=0,axis=None):
        stem=end+'_'+side+'_'
        h,m,p=(stem+k for k in ('Upper','Lower','Paw'))
        a=self.base(h).translation
        v=target-a
        u=v.normalized()
        A=(self.m[m].translation-self.m[h].translation).length
        B=(self.m[p].translation-self.m[m].translation).length
        dt=clip(v.length,abs(A-B)+.001,A+B-.001)
        # Cat elbows point backward; stifles forward. Keep both knee hinge
        # poles in their sagittal planes, with just enough lateral slack.
        bend=V((spread,1 if end=='Front' else -1,0)) if axis is None else axis.copy()
        bend-=u*bend.dot(u)
        bend.normalize()
        c=clip((A*A+dt*dt-B*B)/(2*A*dt),-1,1)
        knee=a+A*(u*c+bend*math.sqrt(max(0,1-c*c)))
        self.aim(h,knee-a);self.aim(m,a+dt*u-knee)
        self.orient(p,R(angle,0,0))
        return (self.pose(p).translation-target).length
    def write(self,frame,prev):
        for k,b in self.b.items():
            b.rotation_mode='QUATERNION'
            q=self.q[k]
            if k in prev:q.make_compatible(prev[k])
            b.rotation_quaternion=q
            b.location=self.l[k]
            b.keyframe_insert('rotation_quaternion',frame=frame,group=b.name)
            if k in ('Root','Pelvis'):b.keyframe_insert('location',frame=frame,group=b.name)
            prev[k]=q.copy()

def standing(r,t):
    y=S(t)
    r.move('Pelvis',0,0,-.021+.002*y)
    r.turn('Spine',-.5*y,0,0)
    r.turn('Head',-.5*y,1.3*y,0)

def walk(r,t,amp=1.,speed=SPEED,shift=0.,rub=0.):
    u=t/WALK
    r.move('Root',0,-shift,0)
    r.move('Pelvis',amp*.006*S(u)+.008*rub,0,-.051+amp*.005*C(2*u))
    r.turn('Pelvis',amp*2.7*S(2*u+.17),amp*2.4*S(u),amp*3*S(u+.26))
    r.turn('Spine',amp*.9*C(2*u),amp*2.6*S(u+.51),amp*3*S(u-.14))
    r.turn('Chest',amp*1.6*C(2*u+.31),amp*2.8*S(u+.56),amp*2.5*S(u+.33))
    r.turn('Neck',amp*1.5*C(2*u+.4),amp*.5*S(u),amp*2.1*S(u+.53)-9*rub)
    r.turn('Head',amp*1.4*C(2*u+.73)+4*rub,amp*2*S(u)+17*rub,amp*2.5*S(u)-14*rub)
    r.turn('Tail_01',-8+amp*4*C(u),amp*4*S(u),amp*9*S(u+.13))
    r.turn('Tail_02',-12+amp*4*C(u+.1),0,amp*11*S(u-.07))
    r.turn('Tail_03',-14+amp*3*C(u+.35),0,amp*12*S(u-.20))
    err=[];planted=[]
    for end,side,start in [('Back','L',0.),('Front','L',.17),('Back','R',.50),('Front','R',.67)]:
        v=(u-start)%1
        span=speed*WALK*STANCE
        if v<STANCE:
            dy=(v/STANCE-.5)*span
            z=0;pitch=0
        else:
            w=(v-STANCE)/(1-STANCE); h=speed*WALK*(1-STANCE)
            dy=(2*w**3-3*w*w+1)*span/2+(w**3-2*w*w+w)*h+(-2*w**3+3*w*w)*(-span/2)+(w**3-w*w)*h
            z=(.045 if end=='Front' else .043)*max(0.,math.sin(math.pi*w))**1.55
            pitch=14*math.sin(2*math.pi*w)
        name=end+'_'+side+'_Paw'
        neutral=r.m[name].translation
        tar=neutral+V((0,dy*amp-shift,z*amp))
        e=r.leg(end,side,tar,angle=pitch*amp)
        err.append(e)
        if v<STANCE:
            planted.append((name,r.pose(name).translation.copy()))
    return err,planted

def sofa(r,t,total,purr=False):
    u=t/total
    breath=.004*S(u)
    pulse=.0013*S(u*8) if purr else 0
    r.move('Pelvis',.002*S(u),.022,-.106+breath)
    r.turn('Pelvis',-20.+1.2*S(u),.4*S(u),2.0)
    r.turn('Spine',-3+1.6*S(u+.21),-.2,1.2)
    r.turn('Chest',17+1.2*S(u+.21),.9*S(u),-1.6)
    r.turn('Neck',6+1.8*S(u+.12),.9*S(u),3.7*S(u))
    r.turn('Head',3.+2.25*S(u+.18),1.9*S(u),5.8*S(u+.12))
    r.turn('Ear_L',-1,2.4*S(u*2),3.8*S(u*2))
    r.turn('Ear_R',-1.7,-2.8*S(u*2+.11),-4*S(u*2+.11))
    if purr:
        # 8 tiny throat vibrations over 3.6 s, under the two slower
        # breathe/relax cycles. Translation <1.4 mm, no visible jitter.
        r.turn('Chest',16.9+1.1*S(2*u+.11)+pulse*102,0,0)
        r.turn('Head',5.5+1.63*S(2*u+.29)+pulse*120,-2*S(u),-5+2*S(u))
    r.turn('Tail_01',+6.6,6,-68+3*S(u))
    r.turn('Tail_02',-5.0,0,-35+8*S(u+.1))
    r.turn('Tail_03',-5.0,0,12+11*S(u+.31))
    out=[]
    for side in 'LR':
        a=1 if side=='L' else -1
        pts={'Front':(a*.049,-.144+(0.005 if a==1 else 0),.030),'Back':(a*.067,.134,.046)}
        for end,target in pts.items():
            out.append(r.leg(end,side,V(target),spread=a*.13))
    return out,[]

def sit_down(r,t,total):
    err,_=sofa(r,t,total)
    blend=E((t-.10)/.88)
    if blend>=1.:return err,[]
    want_q=r.q.copy();want_l=r.l.copy()
    r.ready()
    r.move('Pelvis',0,.010,-.034)
    r.turn('Tail_01',-26,1,-32)
    r.turn('Tail_02',-7,1,-23)
    r.turn('Tail_03',14,5,8)
    for k in r.b:
        r.q[k]=r.q[k].slerp(want_q[k],blend)
        r.l[k]=r.l[k].lerp(want_l[k],blend)
    for side in 'LR':
        a=1 if side=='L' else -1
        r.leg('Front',side,V((a*.049,-.144+(.005 if a==1 else 0),.030)),spread=a*.13)
        tt=E((t-(.18 if a==1 else .27))/.58)
        tar=V((a*(.054+.013*tt),.209-.075*tt,.046+.022*math.sin(math.pi*tt)))
        r.leg('Back',side,tar,spread=a*.13)
    return err,[]

def sleep(r,t,total):
    u=t/total
    breath=.0024*S(2*u)
    r.move('Pelvis',0,0,-.099+breath)
    # A horizontal C-shaped torso, ventrum down. Curl in yaw, rather
    # than rolling or balancing the ribcage on its lowest corner.
    r.turn('Pelvis',2,1.0,12)
    r.turn('Spine',0.0,1.1,33)
    r.turn('Chest',2+breath*110,1.0,33)
    r.turn('Neck',4,0,42)
    r.turn('Head',8+1.4*S(2*u+.18),3,29)
    r.turn('Ear_L',-8,8,2.4*S(2*u))
    r.turn('Ear_R',-6,-7,-3.6*S(2*u+.15))
    r.aim('Tail_01',V((-.050,-.040,-.067)))
    r.aim('Tail_02',V((.050,-.111,-.024)))
    r.aim('Tail_03',V((.085,-.047,.008+.005*S(u))))
    err=[]
    for i,side in enumerate('LR'):
        for end,trunk in [('Front','Chest'),('Back','Pelvis')]:
            a=r.base(end+'_'+side+'_Upper').translation
            orient=r.pose(trunk).to_quaternion()@r.m[trunk].to_quaternion().inverted()
            direction=orient@V((0,-1,0));direction.z=0;direction.normalize()
            target=a+direction*(.043 if end=='Front' else .059)
            target.z=((.034 if end=='Front' else .044)+.005*i)
            err.append(r.leg(end,side,target,axis=direction*(-1 if end=='Front' else 1)))
            paw=end+'_'+side+'_Paw'
            r.orient(paw,Q(UP,math.atan2(direction.x,-direction.y)))
    # Place the curled anatomical silhouette at the center of the bed.
    r.move('Root',-.117,-.015,.024)
    return err,[]

def rub(r,t):
    on=E((t-.05)/.40); off=E((2.61-t)/.41)
    amp=on*off
    touch=gate(t,.15,.65,1.43,2.17)
    offset=.43*E(t/2.5)
    err,feet=walk(r,t,amp=.58*amp,speed=.38,shift=offset,rub=touch)
    # Lean toward the character on cat -X. Keep the pelvis beside rather
    # than intersecting the legs; the nearer cheek leads + shoulder passes.
    r.move('Root',-.051*touch,-offset,0)
    r.turn('Tail_01',68+9*touch,4*S(t),14*S(t*.32))
    r.turn('Tail_02',-14,4*S(t+.15),13*S(t*.32+.12))
    r.turn('Tail_03',-18,0,15*S(t*.32+.18))
    return err,[]

def ball_path(t):
    front=E((t-1.025)/.68)
    recover=E((t-2.27)/.78)
    h=gate(t,1.02,1.13,1.13,1.33)*.018
    # One forward tap; the slight reverse leg is a separate return pass
    # after the cat paws the toy back toward itself.
    return V((.046-.064*front*(1-recover),-.279-.158*front*(1-recover),BALL_R+h))

def play(r,t,total):
    u=t/total
    tap=gate(t,.44,1.01,1.06,1.52)
    chase=gate(t,1.17,1.70,2.20,2.87)
    pull=gate(t,1.51,2.20,2.36,2.84)
    bodyshift=.083*chase
    r.move('Root',0,-bodyshift,0)
    r.move('Pelvis',-.011*tap,0,-.046-.013*tap+.004*S(u))
    r.turn('Pelvis',1+2*tap,0,3.8*tap)
    r.turn('Spine',2+1.0*tap,0,-3*tap)
    r.turn('Chest',3+1.8*tap,-3.0*tap,4*tap)
    r.turn('Neck',7+1.6*tap,-4.0*tap,4*tap)
    r.turn('Head',4+2.0*tap,-2.5*tap,13*chase)
    r.turn('Tail_01',-19,-8*S(2*u),16*S(2*u))
    r.turn('Tail_02',-10,-6*S(2*u+.1),22*S(2*u-.2))
    r.turn('Tail_03',-6,6*S(2*u+.27),21*S(2*u-.39))
    err=[]
    for side in 'LR':
        x=1 if side=='L' else -1
        for end in ('Front','Back'):
            name=end+'_'+side+'_Paw'; q=r.m[name].translation.copy()
            q.y-=bodyshift
            if end=='Front' and side=='L':
                b=ball_path(1.02)
                # The toe is +4.2 cm ahead of the wrist. Its pad reaches
                # within the radius of the nearest toy surface on impact.
                strike=V((b.x,b.y+BALL_R+.063,b.z+.001))
                q=q.lerp(strike,tap)
                q.z+=.038*gate(t,.38,.72,.72,1.02)
            if end=='Front' and side=='R':
                b=ball_path(2.22); tug=V((b.x,b.y+.027+.042,.041))
                q=q.lerp(tug,.82*pull)
                q.z+=.017*pull
            err.append(r.leg(end,side,q))
    return err,[]

def create_ball():
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=BALL_R)
    o=bpy.context.object;o.name='Cat_Ball'
    for name,color in [('Ochre woven wool',(.43,.119,.040)),('Cream wool seam',(.76,.46,.184))]:
        m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=.86
        o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index=int(abs(p.center.z)<.007 or .019<p.center.z<.023)
        p.use_smooth=True
    return o

def strip(o,name,act,slot):
    ad=o.animation_data
    track=ad.nla_tracks.new();track.name=name
    st=track.strips.new(name,0,act)
    if slot is not None and hasattr(st,'action_slot'):st.action_slot=slot
    # Each mode is a standalone loop on export, not stacked in Blender.
    st.blend_type='REPLACE';st.extrapolation='NOTHING';track.mute=True

def interpolation(a):
    for f in a.fcurves:
        for kp in f.keyframe_points:kp.interpolation='LINEAR'

def sleeping_lids():
    detail=bpy.data.objects.get('Cat_Details')
    if detail is None:return
    body=bpy.data.objects['Cat_Body']
    mesh=detail.data
    detail.shape_key_add(name='Basis',from_mix=False)
    closed=detail.shape_key_add(name='Cat_Lids_Closed',from_mix=False)
    tree=BVHTree.FromPolygons([v.co.copy() for v in body.data.vertices],
                              [list(face.vertices) for face in body.data.polygons],all_triangles=True)
    for face in mesh.polygons:
        material=mesh.materials[face.material_index].name
        if not material.startswith(('Cat_Eye_Rim','Cat_Iris_','Cat_Pupil','Cat_Eye_Spark')):continue
        for i in face.vertices:
            v=mesh.vertices[i].co.copy()
            sign=1 if v.x>0 else -1
            normal=V((sign*.55,-.835,.04)).normalized()
            if material=='Cat_Eye_Rim':
                # Compress the colored orbital rim to a fine closed crease;
                # ray project it back on the actual cat surface.
                v.z=.264+.095*(v.z-.265)-.0025*((abs(v.x)-.033)/.016)**2
                hit,*_=tree.ray_cast(v+.035*normal,-normal,.10)
                closed.data[i].co=(hit if hit else v)+.0011*normal
            else:
                # The closed lids occlude irises, pupil and catchlight.
                closed.data[i].co=v-.026*normal
    owner=mesh.shape_keys
    for name in ('cat_sleep','cat_purr'):
        ad=owner.animation_data_create();act=bpy.data.actions.new(name+' lids');ad.action=act;ad.use_nla=False
        duration=CLIPS[name]
        for frame in range(0,round(FPS*duration)+1):
            t=frame/FPS
            if name=='cat_sleep':
                # The sleeping animal stays closed, with a tiny lid settling.
                closed.value=.995+.005*C(t/duration)
            else:
                closed.value=gate(t,1.10,1.34,1.45,1.75)
            closed.keyframe_insert('value',frame=frame,group='Cat_Face')
        slot=getattr(ad,'action_slot',None);ad.action=None;interpolation(act);strip(owner,name,act,slot)
    closed.value=0.
    owner.animation_data.use_nla=True

def build(out):
    rig=bpy.data.objects['Cat_Armature']
    cat=Cat(rig); actions={}
    ball=create_ball()
    scene=bpy.context.scene
    scene.render.fps=FPS
    for name,dur in CLIPS.items():
        ad=rig.animation_data_create()
        act=bpy.data.actions.new(name);ad.action=act;ad.use_nla=False
        positions=[];eall=[];feet={};prev={}
        for i in range(round(FPS*dur)+1):
            t=i/FPS;cat.ready()
            if name=='cat_sleep':e,plants=sleep(cat,t,dur)
            elif name=='cat_walk_in_place':e,plants=walk(cat,t)
            elif name=='cat_sofa_sit':e,plants=sit_down(cat,t,dur)
            elif name=='cat_purr':e,plants=sofa(cat,t,dur,True)
            elif name=='cat_rub':e,plants=rub(cat,t)
            else:e,plants=play(cat,t,dur)
            eall.extend(e)
            for k,point in plants:feet.setdefault(k,[]).append((i,t,point.y-t*SPEED,point.z))
            cat.write(i,prev)
            positions.append([i,list(cat.pose('Chest').translation),list(cat.pose('Head').translation)])
        slot=getattr(ad,'action_slot',None);ad.action=None;interpolation(act);strip(rig,name,act,slot)
        drift=[]
        for vals in feet.values():
            for a,b in zip(vals,vals[1:]):
                if b[0]==a[0]+1:drift.append(abs(a[2]-b[2]))
        actions[name]={'duration':dur,'speedMps':SPEED if feet else 0.,'maxIKmm':round(1000*max(eall,default=0.),2),
          'maxPlantedDriftPerFrameMm':round(1000*max(drift,default=0.),3),'chestHead':positions}
    ad=ball.animation_data_create();act=bpy.data.actions.new('cat_play toy');ad.action=act;ad.use_nla=False
    for i in range(round(FPS*CLIPS['cat_play'])+1):
        p=ball_path(i/FPS);p0=ball_path(0)
        ball.location=p
        ball.rotation_mode='QUATERNION'
        d=p-p0
        ball.rotation_quaternion=Q(UP.cross(d).normalized(),d.xy.length/BALL_R) if d.xy.length>1e-8 else I
        ball.keyframe_insert('location',frame=i)
        ball.keyframe_insert('rotation_quaternion',frame=i)
    slot=getattr(ad,'action_slot',None);ad.action=None;interpolation(act);strip(ball,'cat_play',act,slot)
    ball.location=ball_path(0);ball.rotation_quaternion=I
    cat.ready()
    for b in cat.b.values():b.matrix_basis=Matrix.Identity(4)
    for o in (rig,ball):
        o.animation_data.use_nla=True
    sleeping_lids()
    scene.frame_start=0;scene.frame_set(0)
    out.mkdir(parents=True,exist_ok=True)
    (out/'cat-motion-v21.json').write_text(json.dumps(actions,indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'cat-motion-v21.blend'),compress=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [rig,ball,*[ob for ob in scene.objects if ob.type=='MESH' and ob.name!='Cat_Ball' and
          (ob.parent is rig or any(m.type=='ARMATURE' and m.object is rig for m in ob.modifiers))]]:
        o.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.export_scene.gltf(filepath=str(out/'cat-v21.glb'),export_format='GLB',use_selection=True,
      export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
      export_frame_range=False,export_force_sampling=True,export_frame_step=1,
      export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
      export_optimize_animation_keep_anim_object=False,export_extra_animations=True,
      export_extras=False)

if __name__=='__main__':
    build(Path(sys.argv[sys.argv.index('--')+1]).resolve())
