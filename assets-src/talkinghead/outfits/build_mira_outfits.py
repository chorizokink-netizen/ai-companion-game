"""Blender 4.3: author Mira tops from the rest mesh and skin of the supplied avatar.
Usage: blender -b --python build_mira_outfits.py -- mira.decoded.glb output/
No external art/assets. Texture pixels describe woven yarn in analytic tile coordinates.
"""
import bpy,bmesh,numpy as np,sys,os,math,json
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from collections import Counter,defaultdict,deque

source,out=sys.argv[sys.argv.index('--')+1:][:2];os.makedirs(out,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=source)
bpy.context.view_layer.update()
body=bpy.data.objects['Skin_F_sport']; ref=bpy.data.objects['Outfit_F_sport']; arm=next(o for o in bpy.data.objects if o.type=='ARMATURE')
pi=math.pi
def ease(t): t=min(1.,max(0.,t));return t*t*(3-2*t)
def muladd(*ws):
 r=Counter()
 for a,w in ws:
  for k,v in w.items():r[k]+=a*v
 y=r.most_common(4);n=sum(v for _,v in y)
 return {k:v/n for k,v in y if v>1e-7}
def weight(ob,i):return {ob.vertex_groups[g.group].name:g.weight for g in ob.data.vertices[i].groups if g.weight>1e-6}
def soup(ob):
 verts=[v.co.copy() for v in ob.data.vertices];faces=[tuple(p.vertices) for p in ob.data.polygons]
 return verts,faces,BVHTree.FromPolygons(verts,faces,all_triangles=True)
skinV,skinF,skinB=soup(body)
def sample(p,verts,faces,tree,group):
 q,n,i,d=tree.find_nearest(p); f=faces[i]
 a=barycentric_transform(q,*(verts[k] for k in f),Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)))
 a=[min(1,max(0,t)) for t in a]
 return muladd(*[(a[j],group(k)) for j,k in enumerate(f)])
refV,refF,refB=soup(ref)
def wt(q):return sample(q,refV,refF,refB,lambda i:weight(ref,i))
def wts(q):return sample(q,skinV,skinF,skinB,lambda i:weight(body,i))
keys={}; rv=[];rw=[]; remap=[]
for v in ref.data.vertices:
 xyz=tuple(round(x,5) for x in v.co)
 if xyz not in keys:keys[xyz]=len(rv);rv.append(v.co.copy());rw.append(weight(ref,v.index))
 remap.append(keys[xyz])
rf=[tuple(remap[i] for i in p.vertices) for p in ref.data.polygons]
g=defaultdict(set)
for f in rf:
 for a,b in zip(f,f[1:]+f[:1]):g[a].add(b);g[b].add(a)
top={};q=deque([max(range(len(rv)),key=lambda i:rv[i].z)])
while q:
 i=q.popleft()
 if i in top:continue
 top[i]=len(top);q.extend(sorted(g[i]))
iv=list(top)
rfaces=[tuple(top[i] for i in f) for f in rf if f[0] in top]
base=[rv[i] for i in iv];bw=[rw[i] for i in iv]
ed=Counter(tuple(sorted((a,b))) for f in rfaces for a,b in zip(f,f[1:]+f[:1])); directed={(a,b) for f in rfaces for a,b in zip(f,f[1:]+f[:1])}
boundary={a:b for a,b in directed if ed[tuple(sorted((a,b)))]==1}
loops=[]
while boundary:
 i=next(iter(boundary)); loop=[]
 while i in boundary:loop.append(i);i=boundary.pop(i)
 assert i==loop[0]
 loops.append(loop)
loop_neck=min(loops,key=lambda ids:abs(base[ids[0]].x)+abs(base[ids[0]].z-1.465))
loop_hem=min(loops,key=lambda ids:base[ids[0]].z)
loop_arms=[ids for ids in loops if ids not in [loop_neck,loop_hem]]
assert len(loop_arms)==2 and len(loop_neck)==20
gn=[set() for _ in base]
for f in rfaces:
 for a,b in zip(f,f[1:]+f[:1]):gn[a].add(b);gn[b].add(a)
edgeI=set(sum(loops,[]))

# Seamless analytical textile tiles, each 12cm on the garment. Linear Blender pixel values.
def cloth_texture(kind):
 n=256; z,x=np.mgrid[0:n,0:n]/n
 sm=lambda v,l,h: np.clip((v-l)/(h-l),0,1)**2*(3-2*np.clip((v-l)/(h-l),0,1))
 d=lambda v,c: np.abs((v-c+.5)%1-.5)
 warp=np.cos(2*pi*(x*64+.035*np.sin(z*2*pi*64)))
 weft=np.cos(2*pi*(z*64+.026*np.sin(x*2*pi*64)))
 yarn=.5+.5*warp*weft
 if kind=='sweater':
  z2=z*49+np.sign(np.sin(x*2*pi*61))*np.mod(x*61,.5)*.8
  knit=.5+.5*np.cos(z2*2*pi)
  rgb=np.ones((n,n,3))*np.array([.095,.198,.151]);rgb*= (.92+.16*knit+.04*warp+.035*weft)[...,None]
 else:
  rgb=np.ones((n,n,3))*np.array([.515,.428,.352])
  def stripe(v,ctr,w,c,amount=1.):
   nonlocal rgb
   a=(1-sm(d(v,ctr),w*.48,w*.52))*amount;rgb=(1-a[...,None])*rgb+a[...,None]*np.array(c)
  # Small blue-gray and warm clay yarn blocks, pinstripes woven into each repeat.
  for v,k in [(x,0),(z,1)]:
   stripe(v,.165,.33,(.095,.177,.193),.80 if k==0 else .70)
   stripe(v,.576,.117,(.423,.188,.139),.85)
   stripe(v,.673,.026,(.812,.674,.501),.82)
   stripe(v,.913,.043,(.112,.205,.226),.90)
   stripe(v,.351,.023,(.781,.674,.547),.84)
  rgb*= (.955+.055*yarn+.025*warp+.012*weft)[...,None]
 im=bpy.data.images.new('Mira '+kind+' • repeating 12cm woven textile',width=n,height=n,alpha=False)
 pixels=np.ones((n,n,4),dtype=np.float32);pixels[:,:,:3]=rgb
 im.colorspace_settings.name='Non-Color';im.pixels.foreach_set(pixels.reshape(-1));im.update()
 # Blender renders and exports base color texture as sRGB. Store correctly encoded sRGB bytes.
 rgb=np.where(rgb <= .0031308,12.92*rgb,1.055*np.maximum(rgb,.0031308)**(1/2.4)-.055)
 pixels[:,:,:3]=np.clip(rgb,0,1);im.pixels.foreach_set(pixels.reshape(-1));im.update()
 im.file_format='PNG';im.filepath_raw=os.path.join(out,kind+'-textile.png');im.save(); bpy.data.images.remove(im)
 im=bpy.data.images.load(os.path.join(out,kind+'-textile.png'),check_existing=False);im.colorspace_settings.name='sRGB';im.pack()
 return im
def mat(name,color,rough,texture=None):
 m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
 p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=0
 if texture:
  t=m.node_tree.nodes.new('ShaderNodeTexImage');t.image=texture;t.extension='REPEAT'
  m.node_tree.links.new(t.outputs['Color'],p.inputs['Base Color'])
 return m

def bake(kind,do_preview=False):
 sweater=kind=='sweater'; title='Sweater' if sweater else 'Plaid'
 fixed=.006 if sweater else .0045
 V=[v.copy() for v in base]; W=list(bw);F=list(rfaces);M=[0]*len(F);U={}
 for lap in range(3 if sweater else 2):
  nv=[]
  for i,q in enumerate(V):
   av=sum((V[j] for j in sorted(gn[i])),Vector())/len(gn[i]);d=av-q
   if i in edgeI:d*=0.
   nv.append(q+d*.34)
  V=nv
 accum=[Vector() for _ in V]
 for a,b,c in F:
  n=(V[b]-V[a]).cross(V[c]-V[a])
  for i in (a,b,c):accum[i]+=n
 for i,q in enumerate(V):
  n=accum[i].normalized(); x,y,z=q
  # Soft knitted silhouette, subtle longer folds, with tapered chest shape.
  off=(fixed+.002*(.45+.55*math.sin(40*x+8*z))*math.cos(27*z+7*y))*ease((abs(x)+abs(y+.026)+abs(z-1.454)-.066)/.065)
  if z<1.23:
   off+=(.006 if sweater else .004)*ease((1.24-z)/.20)*(.75+.25*math.cos(35*x+12*z))
  if y<-.10 and abs(x)<.14 and 1.22<z<1.39:
   # No vacuum-fit bust or distracting mirrored sheen.
   off+=.004*math.exp(-((z-1.29)/.05)**2)*math.exp(-(x/.105)**2)
  if i not in loop_neck:V[i]=q+n*off
 # Mesh assembly generics; UV convention maps textile by physical size.
 def add(p,w,uv=None):
  i=len(V);V.append(Vector(p));W.append(w)
  if uv is not None:U[i]=uv
  return i
 def face(ids,m=0):
  if len(set(ids))!=len(ids):return
  F.append(tuple(ids));M.append(m)
 def join(a,b,m=0):
  for j in range(len(a)):
   k=(j+1)%len(a);face((a[k],a[j],b[j],b[k]),m)
 # A crew-neck rib/stand that hugs the existing neck and chest surface.
 prev=loop_neck
 for j,(spread,dz) in enumerate([(1.046,-.016),(1.041,-.012),(1.036,-.007),(1.028,.002),(.963,.001),(.968,-.005)]):
  row=[]
  for i in loop_neck:
   p=V[i].copy();o=Vector((p.x+.001,p.y+.032,0)).normalized();s=(spread-1)*.067
   # Narrow rounded band in the original neck seam envelope.
   r=p+o*s+Vector((0,0,dz*(1 if sweater else .77)));r.y-=.0015*(1 if sweater else .65)
   if j in [0,1,2]:
    near=refB.find_nearest(r)
    if near[0] is not None and near[3]<.017:r=near[0]+near[1]*(.0052+j*.0006)
   row.append(add(r,wt(p)))
  if j==0:
   collar_start=row
  else:join(prev,row,1)
  prev=row
 # Rounded bottom hem physically connects to cloth.
 prev=loop_hem
 for j,(dr,dz) in enumerate([(.002,-.004),(-.003,-.006),(-.006,-.003)]):
  row=[]
  for i in loop_hem:
   p=V[i];o=Vector((p.x,p.y+.018,0)).normalized()
   row.append(add(p+o*dr+Vector((0,0,dz)),W[i]))
  join(prev,row,1);prev=row
 # Travel existing sleeve boundary in its true orientation. Use garment weights at
 # attachment and barycentrically sample the avatar skin weights at the arm/elbow.
 seams=[]
 for ids in loop_arms:
  s=1 if V[ids[0]].x>0 else -1
  seam=min(range(len(ids)), key=lambda j:V[ids[j]].z)
  ids=ids[seam:]+ids[:seam]
  prev=ids
  seam_rows=[ids]
  cy=-.018;cz=1.385
  angles=[math.atan2(V[i].z-cz,V[i].y-cy) for i in ids]
  angles=np.unwrap(np.array(angles))
  for j,x in enumerate([.324,.344,.369,.398,.424,.443,.467,.500,.535,.568,.598,.623,.639,.648,.657,.664,.667,.666]):
   u=ease((x-.312)/.12);row=[]
   for i,ang in zip(ids,angles):
    p=V[i]
    ang=float(ang);oy=math.cos(ang);oz=math.sin(ang)
    armcenter=Vector((s*x,cy,cz))
    ray=Vector((0,oy,oz));q,nn,ti,di=skinB.ray_cast(armcenter+ray*.15,-ray,.14)
    base_r=math.hypot(p.y-cy,p.z-cz)
    if q is None:q=armcenter+ray*(.026+.014*(1-ease((x-.37)/.26)))
    skin_r=(q-armcenter).dot(ray)
    room=(.017 if sweater else .012)*(1-.55*ease((x-.49)/.19))+.005*math.sin(30*x+2.7*ang)**2
    if .435<x<.467:room+=.004
    if j>=12:room=(.009 if sweater else .006)+(.0024 if j in [13,14,15] else .0)
    if j in [16,17]:room=(.006 if j==16 else .0038)
    crease_release=ease((x-.315)/.065)
    shoulder_margin=min(room,.004+room*.44)
    rr=max(skin_r+shoulder_margin+(room-shoulder_margin)*crease_release,base_r*(1-u)+(skin_r+room)*u)
    xpos=s*(x+(abs(p.x)-.303 if s>0 else abs(p.x)-.313)*max(0,1-u)*.55)
    if j==0:xpos=s*max(abs(p.x)+.008,abs(xpos))
    if j==17:xpos-=s*.0027
    center=Vector((xpos,cy,cz));r=center+ray*rr
    w=muladd((1-u,W[i]),(u,wts(q)))
    # Sleeve textile panel uses actual angle; seam winding is corrected per face below.
    row.append(add(r,w,(x/.12,ang*.047/.12)))
   join(prev,row,1 if j>=12 else 0);prev=row
   if j<6:seam_rows.append(row)
  seams.extend(seam_rows)
 # Relax shoulder attachment rings only, preserving cuff, neckline and body silhouette.
 relax={k for row in seams for k in row}; around=defaultdict(set)
 for f in F:
  for a,b in zip(f,f[1:]+f[:1]):around[a].add(b);around[b].add(a)
 for _ in range(6):
  updates={}
  for i in sorted(relax):
   p=V[i];delta=sum((V[j] for j in sorted(around[i])),Vector())/len(around[i])-p
   q=p+delta*.35;nn=skinB.find_nearest(q)
   if nn[0] is not None and nn[3]<.019:
    signed=(q-nn[0]).dot(nn[1]);
    if signed<.009:q+=nn[1]*(.009-signed)
   updates[i]=q
  for i,q in updates.items():V[i]=q
 # Surface for natural shirt tailoring details.
 if not sweater:
  obBV=BVHTree.FromPolygons(V,F)
  def front(x,z):
   p,n,fi,d=obBV.ray_cast(Vector((x,-.32,z)),Vector((0,1,0)),.4)
   if p is None:return Vector((x,-.095,z))
   return p
  # Narrow doubled button placket with known alignment and a light turned edge.
  prev=None
  for z in np.linspace(.947,1.425,34):
   row=[]
   for x,depth in [(-.013,.002),(-.010,.0045),(.008,.0042),(.011,.002)]:
    p=front(x,z);q=p+Vector((0,-depth,0));row.append(add(q,wt(p)))
   if prev:
    for j in range(3):face((prev[j],prev[j+1],row[j+1],row[j]),1)
   prev=row
  # Set-in side chest patch, same woven repeat but cut on a slight bias.
  prev=None
  for z,half in [(1.224,.022),(1.241,.035),(1.264,.038),(1.293,.038),(1.314,.038),(1.321,.038)]:
   row=[]
   for x in np.linspace(.084-half,.084+half,8):
    p=front(x,z);row.append(add(p+Vector((0,-.0048 if z<1.319 else -.0068,0)),wt(p),(x/.12+.16+(z-1.26)*.5,z/.12+.20)))
   if prev:
    for j in range(7):face((prev[j],prev[j+1],row[j+1],row[j]),0)
   prev=row
  # Blunt tapered flannel collar leaves. Every point rides the original neckline weight field.
  for s in (-1,1):
   prev=None
   for zz,inner,outer in [(1.387,.064,.071),(1.397,.051,.081),(1.414,.038,.090),(1.431,.032,.087),(1.452,.048,.075),(1.468,.054,.064)]:
    row=[]
    for j,x in enumerate(np.linspace(inner,outer,6)*s):
     p=front(x,zz)
     # Collar floats a few mm over the shoulder and slopes back toward the neck.
     if zz>1.449 and p.y<-.062:p.y=-.062+(zz-1.449)*1.8
     r=p+Vector((0,-(.0045+.006*math.sin(pi*j/5)),.0016))
     row.append(add(r,wt(p),(x/.12+.39,zz/.12)))
    if prev:
     for j in range(5):face((prev[j],prev[j+1],row[j+1],row[j]),0)
    prev=row
  def button(x,z):
   p=front(x,z);w=wt(p);rings=[];r=.00465
   for rr,dy in [(r,.0048),(r,.0063),(.0038,.0075),(.0011,.0076)]:
    rings.append([add(p+Vector((rr*math.cos(a),-dy,rr*math.sin(a))),w) for a in np.linspace(0,2*pi,12,endpoint=False)])
   for a,b in zip(rings,rings[1:]):join(a,b,2)
   center=add(p+Vector((0,-.0073,0)),w)
   for i in range(12):face((rings[-1][i],rings[-1][(i+1)%12],center),2)
   # Two lifted fine-thread dashes.
   for dx in [-.00075,.00075]:
    a=[]
    for u,v in [(-.00026,-.0010),(.00026,-.0010),(.00026,.0010),(-.00026,.0010)]:
     a.append(add(p+Vector((dx+u,-.00775,v)),w))
    face(a,3)
  for z in [1.40,1.344,1.286,1.228,1.170,1.111,1.053,.995]:button(0,z)
 mesh=bpy.data.meshes.new('Mira_'+title+'_Tailoring')
 mesh.from_pydata(V,[],F);mesh.update()
 ob=bpy.data.objects.new('Mira_Top_'+title,mesh);bpy.context.collection.objects.link(ob)
 mats=[mat('Mira_Sweater_Knit',(.18,.29,.23),.84,cloth_texture(kind)),mat('Mira_Sweater_Rib',(.062,.133,.097),.88)] if sweater else [mat('Mira_Plaid_Flannel',(.45,.36,.30),.81,cloth_texture(kind)),mat('Mira_Plaid_Trim',(.223,.265,.255),.83),mat('Mira_Plaid_Buttons',(.121,.083,.061),.63),mat('Mira_Plaid_Thread',(.505,.422,.319),.86)]
 for m in mats:mesh.materials.append(m)
 # Assign pattern per face (separate front/back at tailoring side seam).
 uv=mesh.uv_layers.new(name='Textile').data
 for po,m in zip(mesh.polygons,M):
  po.material_index=m;po.use_smooth=(m<=1)
  facing=sum(V[i].y+.017 for i in po.vertices)<0
  for li in po.loop_indices:
   i=mesh.loops[li].vertex_index; x,y,z=V[i]
   u,v=U.get(i,((x if facing else -x)/.12+(y+.035)*(.21 if facing else -.21),(z-.012)/.12))
   if i in U and abs(x)>.31 and any(j not in U for j in po.vertices):
    # One low-visibility seam where sleeve joins shoulder; avoid diagonal UV excursions.
    u,v=x/.12,z/.12
   uv[li].uv=(u,v)
 # Repair any collar/sleeve pieces' normal coherency; glTF scene keeps single-sided PBR.
 bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free();mesh.validate(clean_customdata=False);mesh.update()
 for b in arm.data.bones:ob.vertex_groups.new(name=b.name)
 for i,w in enumerate(W):
  assert w and abs(sum(w.values())-1)<.01,(i,w)
  for k,v in w.items():ob.vertex_groups[k].add([i],v,'REPLACE')
 ob.parent=arm;mod=ob.modifiers.new('Original Mira armature', 'ARMATURE');mod.object=arm
 bpy.ops.object.select_all(action='DESELECT');arm.select_set(True);ob.select_set(True);bpy.context.view_layer.objects.active=ob
 dest=os.path.join(out,'mira-top-'+kind+'.glb')
 bpy.ops.export_scene.gltf(filepath=dest,use_selection=True,export_animations=False,export_all_influences=False,export_image_format='AUTO',export_extras=False)
 print('MIRA_TOP',kind,'vertices',len(V),'faces',len(F),'bytes',os.path.getsize(dest))
 return ob
top1=bake('sweater');top2=bake('plaid')
if '--preview' in sys.argv:
 import runpy
 runpy.run_path(os.path.join(os.path.dirname(__file__),'preview_mira.py'),init_globals={'top1':top1,'top2':top2,'arm':arm,'ref':ref,'out':out})
