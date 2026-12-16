"""CC0 procedural adult housecat; Blender (no external models/textures)."""
import math
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector

args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0]);out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
rig=bpy.data.objects.new('Cat_Armature',bpy.data.armatures.new('Cat_Armature'))
S.collection.objects.link(rig);rig.show_in_front=True
bpy.context.view_layer.objects.active=rig;rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
B={}
def bone(k,start,end,parent=None):
    k='Cat_'+k
    b=rig.data.edit_bones.new(k);b.head=start;b.tail=end
    if parent:b.parent=rig.data.edit_bones['Cat_'+parent]
    B[k]=(Vector(start),Vector(end))
    return b
bone('Root',(0,0,0),(0,0,.07)).use_deform=False
bone('Pelvis',(0,.145,.213),(0,.040,.227),'Root')
bone('Spine',(0,.040,.227),(0,-.065,.233),'Pelvis')
bone('Chest',(0,-.065,.233),(0,-.153,.219),'Spine')
bone('Neck',(0,-.153,.219),(0,-.235,.243),'Chest')
bone('Head',(0,-.235,.243),(0,-.326,.255),'Neck')
bone('Tail_01',(0,.222,.223),(0,.315,.253),'Pelvis')
bone('Tail_02',(0,.315,.253),(0,.440,.278),'Tail_01')
bone('Tail_03',(0,.440,.278),(0,.536,.312),'Tail_02')
for side,s in [('L',1),('R',-1)]:
    bone('Ear_'+side,(s*.043,-.263,.290),(s*.070,-.252,.384),'Head')
    for part,x,anchors,parent in [
        ('Front',s*.051,[(-.142,.213),(-.115,.108),(-.151,.030),(-.193,.018)],'Chest'),
        ('Back',s*.054,[(.163,.203),(.123,.107),(.209,.045),(.164,.016)],'Pelvis')]:
        for i,k in enumerate(['Upper','Lower','Paw']):
            tag=f'{part}_{side}_{k}'
            bone(tag,(x,*anchors[i]),(x,*anchors[i+1]),parent)
            parent=tag
bpy.ops.object.mode_set(mode='OBJECT')
rig.select_set(False)
if '--rig-only' in args:
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'cat-rig-initial-v21.blend'),compress=True)
    sys.exit(0)

# Entire main form is voxel-joined from hand-authored anatomical lobes.
# Coordinates are meters in Blender Z-up, cat facing −Y.
def active(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True);bpy.context.view_layer.objects.active=o

def mesh(name,verts,faces):
    m=bpy.data.meshes.new(name);m.from_pydata(verts,[],faces);m.update()
    o=bpy.data.objects.new(name,m);S.collection.objects.link(o)
    for f in m.polygons:f.use_smooth=True
    return o

lobes=[]
def blob(loc,r,aim=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=10,location=loc)
    o=bpy.context.object;o.scale=r
    if aim is not None:o.rotation_euler=Vector(aim).to_track_quat('Z','Y').to_euler()
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    lobes.append(o)
    return o

def limb(a,b,w,d,pad=.006):
    a=Vector(a);b=Vector(b);return blob((a+b)*.5,(w,d,(b-a).length*.5+pad),b-a)

for center,r in [
    ((0,.026,.186),(.067,.214,.077)), ((0,-.107,.186),(.071,.100,.081)),
    ((0,.151,.181),(.073,.093,.079)), ((0,.046,.153),(.063,.155,.063)),
    ((0,-.155,.160),(.062,.063,.071)), ((0,-.206,.213),(.052,.064,.054)),
    ((0,-.265,.245),(.057,.062,.054)), ((0,-.287,.257),(.049,.046,.043)),
    ((0,-.301,.200),(.036,.039,.017)), ((0,-.316,.230),(.035,.035,.026)),
    ((0,-.326,.238),(.022,.031,.023))]:blob(center,r)
for k,s in [('L',1),('R',-1)]:
    blob((s*.026,-.283,.228),(.034,.039,.032))
    blob((s*.020,-.335,.219),(.025,.025,.017))
    for part in ['Front','Back']:
        a,b=B[f'Cat_{part}_{k}_Upper'];_,c=B[f'Cat_{part}_{k}_Lower'];_,d=B[f'Cat_{part}_{k}_Paw']
        if part=='Front':
            limb(a,b,.027,.030,.018)
            limb(b,c,.015,.019,.012)
            limb(c,d,.014,.017,.007)
            blob((d.x,d.y+.002,.018),(.021,.027,.017))
        else:
            limb(a,b,.036,.046,.020)
            limb(b,c,.021,.024,.011)
            limb(c,d,.015,.016,.009)
            blob((d.x,d.y-.006,.015),(.023,.026,.014))
    ew=[]
    ring=[(-.030,0),(-.019,-.016),(.011,-.019),(.028,-.010),(.027,.009),(.010,.019),(-.019,.015)]
    ear_levels=[(.041,-.263,.285,1.),(.048,-.266,.316,.87),(.055,-.258,.349,.53),(.064,-.252,.375,.19)]
    for x,y,z,f in ear_levels:
        ew.extend((s*(x+w*f),y+d*f,z) for w,d in ring)
    ew.append((s*.069,-.252,.385))
    er=[tuple(reversed(range(7)))]
    for j in range(len(ear_levels)-1):
        for i in range(7):
            er.append((j*7+i,j*7+(i+1)%7,(j+1)*7+(i+1)%7,(j+1)*7+i))
    er.extend((21+i,21+(i+1)%7,28) for i in range(7))
    if s<0:er=[tuple(reversed(f)) for f in er]
    lobes.append(mesh('Ear volume',ew,er))
tail=[(0,.204,.221),(0,.239,.235),(0,.287,.253),(.001,.337,.263),(.004,.386,.267),(.010,.432,.277),(.016,.477,.289),(.019,.518,.306),(.020,.544,.321)]
for i,(a,b) in enumerate(zip(tail,tail[1:])):
    w=.028-i*.0020
    limb(a,b,w,w,.010-w*.1)
    if i:blob(a,(w*1.03,w*1.04,w*1.05))
blob(tail[-1],(.013,.015,.014))
bpy.ops.object.select_all(action='DESELECT')
for o in lobes:o.select_set(True)
bpy.context.view_layer.objects.active=lobes[0]
bpy.ops.object.join()
cat=bpy.context.object;cat.name='Cat_Body';cat.data.name='Feline skin low poly'
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
r=cat.modifiers.new('Organic whole-mesh union','REMESH');r.mode='VOXEL';r.voxel_size=.0041;r.use_smooth_shade=True
bpy.ops.object.modifier_apply(modifier=r.name)
sm=cat.modifiers.new('Fur silhouette relaxation','SMOOTH');sm.factor=.65;sm.iterations=4
bpy.ops.object.modifier_apply(modifier=sm.name)
t=cat.modifiers.new('Explicit mobile triangle budget','TRIANGULATE')
bpy.ops.object.modifier_apply(modifier=t.name)
d=cat.modifiers.new('Feline mobile retopology','DECIMATE');d.ratio=min(1.,2470/len(cat.data.polygons));d.use_collapse_triangulate=True
bpy.ops.object.modifier_apply(modifier=d.name)
# Grounded neutral contact without distorting lower leg silhouettes.
for v in cat.data.vertices:
    if v.co.z<.006:v.co.z=max(.001,v.co.z-.0018)
for f in cat.data.polygons:f.use_smooth=True

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1);return v*v*(3-2*v)
def unit(v):
    v=Vector(v);return v.normalized()
def normalize(w):
    w={k:v for k,v in w.items() if v>.008}
    w=dict(sorted(w.items(),key=lambda x:-x[1])[:4])
    return {k:v/max(1.e-9,sum(w.values())) for k,v in w.items()}
def mix(w,b,f):
    f=float(np.clip(f,0,1))
    w={k:v*(1.-f) for k,v in w.items()}
    for k,v in b.items():w[k]=w.get(k,0)+f*v
    return w
def limb_weights(v,chain):
    score=[]
    for k in chain:
        a,b=B[k];t=np.clip((v-a).dot(b-a)/max((b-a).length_squared,1.e-10),0,1)
        dis=(v-a-(b-a)*t).length
        score.append((dis,k,t))
    sc=min(score)
    k=sc[1];t=sc[2];i=chain.index(k)
    blend={}
    if t<.24 and i>0:blend[chain[i-1]]=.46*(1.-float(step(0,.24,t)))
    if t>.76 and i+1<len(chain):blend[chain[i+1]]=.46*float(step(.76,1.,t))
    blend[k]=1.-sum(blend.values())
    return blend
def body_weights(v):
    x,y,z=v
    w={'Cat_Pelvis':1.}
    w=mix(w,{'Cat_Spine':1.},1.-step(.015,.103,y))
    w=mix(w,{'Cat_Chest':1.},1.-step(-.109,-.036,y))
    w=mix(w,{'Cat_Neck':1.},1.-step(-.211,-.151,y))
    w=mix(w,{'Cat_Head':1.},1.-step(-.257,-.210,y))
    s='L' if x>=0 else 'R'
    front=(1.-step(-.080,-.024,y))*(1.-step(.119,.202,z))*step(.012,.036,abs(x))
    back=step(.058,.112,y)*(1.-step(.100,.222,z))*step(.012,.039,abs(x))
    if front>0:
        l=[f'Cat_Front_{s}_{k}' for k in ['Upper','Lower','Paw']];w=mix(w,limb_weights(v,l),front)
    if back>0:
        l=[f'Cat_Back_{s}_{k}' for k in ['Upper','Lower','Paw']];w=mix(w,limb_weights(v,l),back)
    if y>.205 and z>.188:
        w=mix(w,limb_weights(v,['Cat_Tail_01','Cat_Tail_02','Cat_Tail_03']),step(.209,.267,y)*step(.188,.227,z))
    if z>.292 and y<-.22:
        w=mix(w,{'Cat_Ear_'+s:1.},step(.294,.338,z)*step(.020,.047,abs(x)))
    return normalize(w)

def bind(o,distribution):
    o.parent=rig
    m=o.modifiers.new('Feline deformation','ARMATURE');m.object=rig;m.use_deform_preserve_volume=True
    groups={}
    for v in o.data.vertices:
        for k,w in distribution(v.co).items():
            if k not in groups:groups[k]=o.vertex_groups.new(name=k)
            groups[k].add([v.index],w,'REPLACE')
bind(cat,body_weights)

# Surfaces for eye, muzzle, ears all snap against final mobile topology.
from mathutils.bvhtree import BVHTree
bvh=BVHTree.FromPolygons([v.co.copy() for v in cat.data.vertices],
                        [list(p.vertices) for p in cat.data.polygons],all_triangles=True)
def surface(p,n,offset):
    p=Vector(p); n=unit(n)
    hit,_,_,_=bvh.ray_cast(p+.035*n,-n,.100)
    return (p if hit is None else hit)+offset*n
def mat(name,c,rough=.53):
    m=bpy.data.materials.new(name);m.diffuse_color=(*c,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*c,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Specular IOR Level'].default_value=.23
    return m
fur=mat('Cat_Fur_V21',(.54,.30,.14),.88);cat.data.materials.append(fur)
rim=mat('Cat_Eye_Rim',(.020,.014,.009),.69)
iris=mat('Cat_Iris_Hazel',(.35,.235,.034),.38)
iris2=mat('Cat_Iris_Inner',(.47,.35,.066),.38)
pupil=mat('Cat_Pupil',(.008,.010,.008),.25)
glint=mat('Cat_Eye_Spark',(.72,.72,.62),.30)
earmat=mat('Cat_Ear_Flesh',(.32,.147,.122),.91)
nosemat=mat('Cat_Nose_Leather',(.132,.043,.038),.69)
whiskmat=mat('Cat_Whisker_Matte',(.61,.55,.41),.92)
mouthmat=mat('Cat_Muzzle_Line',(.104,.046,.039),.88)
details=[]
def assign(o,m,b='Cat_Head'):
    o.data.materials.append(m);bind(o,lambda _: {b:1.});details.append(o);return o

def face_patch(name,center,N,U,rz,rx,m,offset,npts=14,almond=False):
    n=unit(N);u=unit(U);w=n.cross(u).normalized()
    p=Vector(center)
    verts=[surface(p,n,offset+.0019)]
    for i in range(npts):
        a=2*math.pi*i/npts;c=math.cos(a);s=math.sin(a)
        z=s*(.76+.24*abs(s)) if almond else s
        verts.append(surface(p+rx*c*u+rz*z*w,n,offset))
    fs=[(0,i+1,(i+1)%npts+1) for i in range(npts)]
    return assign(mesh(name,verts,fs),m)
for tag,s in [('L',1),('R',-1)]:
    n=(s*.55,-.835,.04);u=(.835,s*.55,.095*s)
    c=Vector((s*.033,-.302,.265))
    face_patch('Cat_Orbital_Rim_'+tag,c,n,u,.0109,.0171,rim,.0007,16,True)
    face_patch('Cat_Iris_'+tag,c,n,u,.0086,.0145,iris,.0017,16,True)
    face_patch('Cat_Iris_Centre_'+tag,c,n,u,.0074,.0093,iris2,.0027,12)
    face_patch('Cat_Pupil_'+tag,c,n,u,.0073,.0033,pupil,.0037,12)
    face_patch('Cat_Eye_Glint_'+tag,c+Vector((-.003,0,.0036)),n,u,.0017,.00155,glint,.00465,6)
    patch=[(s*.039,-.280,.306),(s*.058,-.272,.315),(s*.065,-.261,.357),(s*.048,-.271,.338),
           (s*.034,-.277,.320),(s*.048,-.280,.321)]
    verts=[surface(p,(s*.05,-1,.10),.00092) for p in patch]
    fs=[(5,i,(i+1)%5) for i in range(5)]
    if s<0:fs=[tuple(reversed(f)) for f in fs]
    assign(mesh('Cat_Ear_Inner_'+tag,verts,fs),earmat,'Cat_Ear_'+tag)
noseoutline=[(-.013,.228),(-.008,.232),(0,.231),(.008,.232),(.013,.228),(.008,.223),(.003,.220),(0,.219),(-.003,.220),(-.008,.223)]
verts=[surface((0,-.355,.226),(0,-1,.01),.0034)]
verts.extend(surface((x,-.356,z),(0,-1,.01),.0014) for x,z in noseoutline)
assign(mesh('Cat_Nose',verts,[(0,(i+1)%10+1,i+1) for i in range(10)]),nosemat)

def strand(name,path,radii,m,sides=3):
    verts=[]
    for i,p in enumerate(path):
        p=Vector(p);t=unit(Vector(path[min(i+1,len(path)-1)])-Vector(path[max(0,i-1)]))
        u=t.cross(Vector((0,0,1))).normalized()
        if u.length_squared<.1:u=t.cross(Vector((0,1,0))).normalized()
        v=t.cross(u)
        for j in range(sides):
            a=2*math.pi*j/sides
            verts.append(p+radii[i]*(u*math.cos(a)+v*math.sin(a)))
    fs=[]
    for i in range(len(path)-1):
        for j in range(sides):
            ni=(j+1)%sides
            fs.append((i*sides+j,i*sides+ni,(i+1)*sides+ni,(i+1)*sides+j))
    if len(verts)>2:assign(mesh(name,verts,fs),m)
for s in (-1,1):
    for i in range(3):
        root=surface((s*(.026+i*.004),-.343,.221-i*.005),(s*.47,-.88,0),.0008)
        strand('Cat_Whisker',[root, root+Vector((s*.026,-.005,(1-i)*.002)),
                root+Vector((s*.067,.007,(1-i)*.012))],[.00061,.00045,.00012],whiskmat)
    path=[surface((x,-.355,z),(0,-1,0),.00082) for x,z in
          [(0,.220),(s*.003,.210),(s*.012,.207),(s*.021,.208)]]
    strand('Cat_Mouth_Seam',path,[.0007,.00076,.00069,.0002],mouthmat)

S['cat_world_axes']='Blender -Y forward / Z up; glTF +Z forward / +Y up, origin floor.'
S['cat_coat_uv']='Cat_Fur_V21 diffuse texture phases X offsets: ginger=0 gray=1/3 black-white=2/3.'
if '--skin-only' in args:
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'cat-rig-v21.blend'),compress=True)
    sys.exit(0)

N=256
active(cat)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(65),island_margin=.009,area_weight=.18,correct_aspect=False)
bpy.ops.object.mode_set(mode='OBJECT')
texcoords=cat.data.uv_layers.active.data
pos=np.asarray([list(v.co) for v in cat.data.vertices])
uv=np.asarray([list(t.uv) for t in texcoords])
# 4-pixel atlas edge padding wrapped as a common left-aligned frame.
u=.019+uv*.962
shape=np.zeros((N,N,3),dtype=np.float32)
valid=np.zeros((N,N),dtype=bool)
for f in cat.data.polygons:
    ids=np.asarray(f.loop_indices)
    u0,u1,u2=u[ids]*N-.5
    b0=max(0,int(np.floor(min(u0[0],u1[0],u2[0])))); b1=min(N,int(np.ceil(max(u0[0],u1[0],u2[0])))+1)
    a0=max(0,int(np.floor(min(u0[1],u1[1],u2[1])))); a1=min(N,int(np.ceil(max(u0[1],u1[1],u2[1])))+1)
    if b1<=b0 or a1<=a0:continue
    tmpx,tmpy=np.meshgrid(np.arange(b0,b1),np.arange(a0,a1))
    du=u1-u0;dv=u2-u0;den=du[0]*dv[1]-du[1]*dv[0]
    if abs(den)<1.e-7:continue
    sx=(tmpx-u0[0]);sy=(tmpy-u0[1])
    v=(dv[1]*sx-dv[0]*sy)/den
    w=(du[0]*sy-du[1]*sx)/den
    q=1-v-w
    # Slight conservative fill prevents subpixel holes along triangle seams.
    ok=(v>=-.045)&(w>=-.045)&(q>=-.045)
    X,Y=tmpx[ok],tmpy[ok]
    vp=pos[list(f.vertices)]
    shape[Y,X]=q[ok,None]*vp[0]+v[ok,None]*vp[1]+w[ok,None]*vp[2]
    valid[Y,X]=True
def coat(p,variant):
    x,y,z=p.T;a=np.abs(x)
    n=(.46*np.sin(92*x+34*z)*np.sin(89*y-24*z)
      +.22*np.sin(207*x+133*y-158*z)
      +.19*np.sin(377*x+222*y-181*z))
    wave=np.sin(92*y+9*x*x*120.+2.6*np.cos(44*z)+.61*np.cos(94*y+67*z)+.24*n)
    side=step(.071,.151,z)*step(.026,.066,a)*(1.-step(.213,.246,z))
    dorsal=step(.16,.244,z)*(1.-step(.026,.054,a))*(1.-step(.210,.257,y)) * step(-.24,-.17,y)
    tab=step(.38,.93,wave)*side
    streak=step(.14,.80,np.sin(104*z+17*y+2.6*np.sin(a*80)+.50*n))
    leg=step(.018,.04,a)*(1.-step(.08,.169,z))*(step(.025,.100,y)+1.-step(-.075,-.026,y))
    tail=step(.221,.307,y)*step(.162,.233,z)
    ring=step(.10,.74,np.sin(110*y+5*a+8*z+.2*n))
    head=1.-step(-.228,-.188,y)
    crown=head*step(.262,.288,z)*(1.-step(.050,.065,a))
    crownmark=step(.22,.80,np.cos(405*a+73*y-24*z+4.*np.sin(79*y)+.18*n))*crown
    cheek=head*step(.028,.052,a)*step(.203,.217,z)*(1.-step(.240,.263,z))
    cheekstripe=cheek*step(.13,.74,np.sin(235*z+24*y+16*a+.14*n))
    strip=np.clip(.76*tab+.46*streak*leg+.82*tail*ring+.45*crownmark+.62*cheekstripe,0,1)
    underside=(1.-step(.100,.153,z))*(1.-step(.024,.081,a))*(1.-step(.097,.181,y))*step(-.175,-.123,y)
    muzzle=(1.-step(.021,.051,a))*(1.-step(-.306,-.275,y))*(1.-step(.217,.241,z))
    ruff=(1.-step(.036,.060,a))*(1.-step(-.118,-.090,y))*(1.-step(.145,.213,z))*(1.-head*.65)
    pale=np.clip(.38*underside+.80*muzzle+.27*ruff,0,1)
    blend=lambda a,b,w: np.asarray(a)*(1.-w[:,None])+np.asarray(b)*w[:,None]
    if variant==0:
        body=blend([.65,.322,.111],[.41,.148,.055],strip*.78+dorsal*.12)
        body=blend(body,[.88,.655,.398],pale*.84)
    elif variant==1:
        body=blend([.435,.434,.413],[.110,.113,.108],strip*.98+dorsal*.10)
        body=blend(body,[.74,.703,.64],pale*.94)
    else:
        mask=(-.214-y)*3.9+(.236-z)*8-8.1*a+.10*np.sin(52*y+47*x)+.016*n
        blaze=(1.-step(.008,.025,abs(x-.008*np.sin(44*z))))*(1.-step(.235,.274,z))*(1.-step(-.298,-.274,y))
        chest=(1.-step(.026,.061,a))*(1.-step(-.118,-.075,y))*(1.-step(.167,.227,z))
        socks=(1.-step(.031,.050+.009*np.sin(24*y+24*x),z))*step(.024,.038,a)
        white=np.maximum.reduce((step(.15,.31,mask)*head,blaze,chest,.95*socks,.55*underside))
        body=blend([.067,.060,.054],[.032,.033,.031],np.clip(.24*strip+.34*dorsal,0,1))
        body=blend(body,[.87,.849,.796],white)
    return np.clip(body*(1.+.037*n[:,None]),0,1)
result=np.zeros((N,N*3,4),dtype=np.float32)
for phase in range(3):
    f=np.zeros((N,N,3),dtype=np.float32)
    f[valid]=coat(shape[valid],phase)
    padding=valid.copy()
    # Extend bake boundaries so mipmapped sampling never sees black seams.
    for i in range(12):
        for dy,dx in [(-1,0),(1,0),(0,-1),(0,1)]:
            v=np.roll(padding,(dy,dx),(0,1));missing=~padding&v
            f[missing]=np.roll(f,(dy,dx),(0,1))[missing]
            padding[missing]=True
    f[~padding]=[.45,.32,.23] if phase==0 else [.39,.39,.39] if phase==1 else [.135,.125,.11]
    result[:,phase*N:(phase+1)*N,:3]=f
    result[:,phase*N:(phase+1)*N,3]=1
image=bpy.data.images.new('CatCoatStrip_V21',width=N*3,height=N,alpha=False)
image.colorspace_settings.name='sRGB';image.pixels.foreach_set(result.ravel())
image.filepath_raw=str(out/'cat-coat-v21.png');image.file_format='PNG';image.save();image.pack()
nodes=fur.node_tree.nodes
tex=nodes.new('ShaderNodeTexImage');tex.image=image;tex.label='Ginger · silver tabby · tuxedo (one atlas)'
fur.node_tree.links.new(tex.outputs['Color'],nodes.get('Principled BSDF').inputs['Base Color'])
for i,tcoord in enumerate(texcoords):tcoord.uv=(u[i,0]/3,u[i,1])
# All facial detail pieces retain materials, but are one skinned mesh to
# keep the bone tree and primitive budgets small.
if details:
    bpy.ops.object.select_all(action='DESELECT')
    for o in details:o.select_set(True)
    bpy.context.view_layer.objects.active=details[0]
    bpy.ops.object.join()
    detail=bpy.context.object;detail.name='Cat_Details';detail.data.name='Feline eye, nose and whisker layers'
    detail.select_set(False)
bpy.context.view_layer.objects.active=rig
S['cat_triangle_count']=sum(len(p.vertices)-2 for o in S.objects if o.type=='MESH' for p in o.data.polygons)
assert S['cat_triangle_count']<=3000,S['cat_triangle_count']
print('CAT TRIANGLES',S['cat_triangle_count'],flush=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out/'cat-rig-v21.blend'),compress=True)
