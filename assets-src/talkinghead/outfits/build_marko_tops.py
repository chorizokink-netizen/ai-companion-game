"""Blender-only fitted Marko tops from the approved rest-body and tee weights."""
from collections import defaultdict, Counter
from pathlib import Path
import math, json, sys
import bpy, bmesh, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from math import sin,cos,pi,atan2,exp

RAW,OUT=map(Path,sys.argv[sys.argv.index('--')+1:][:2]);OUT.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(RAW))
arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
skin=bpy.data.objects['Skin_M_sport']; tee=bpy.data.objects['Outfit_M_sport']
skin.data.calc_loop_triangles()
positions=[v.co.copy() for v in skin.data.vertices]
triangles=[tuple(t.vertices) for t in skin.data.loop_triangles]
bodyTree=BVHTree.FromPolygons(positions,triangles,all_triangles=True)
bones=set(arm.data.bones.keys())

def bp(v,a,b,c):
 e1=b-a;e2=c-a;q=v-a
 dot00=e1.dot(e1);dot01=e1.dot(e2);dot11=e2.dot(e2)
 d=dot00*dot11-dot01*dot01
 if d<1e-14:return [1.,0.,0.]
 j=(dot11*q.dot(e1)-dot01*q.dot(e2))/d;k=(dot00*q.dot(e2)-dot01*q.dot(e1))/d
 w=np.maximum([1-j-k,j,k],0);return w/w.sum()
def weights(obj,i):
 return {obj.vertex_groups[g.group].name:g.weight for g in obj.data.vertices[i].groups if obj.vertex_groups[g.group].name in bones}
def mix(a,b,t):
 return {k:(1-t)*a.get(k,0)+t*b.get(k,0) for k in set(a)|set(b)}
def weight_at(p):
 cp,_,i,_=bodyTree.find_nearest(Vector(p))
 if cp is None:return {'Spine2':1}
 ix=triangles[i]; w=bp(cp,*(positions[n] for n in ix)); r=defaultdict(float)
 for n,t in zip(ix,w):
  for k,g in weights(skin,n).items():r[k]+=t*g
 return r
def clean(w):
 w=sorted(((k,float(x)) for k,x in w.items() if x>.001),key=lambda p:-p[1])[:4]
 if not w:return {'Spine2':1}
 s=sum(x for _,x in w)
 return {k:x/s for k,x in w}

def teeSource():
 m=tee.data; merge={};source=[];wd=[];top=[]
 for f in m.polygons:
  if m.materials[f.material_index].name != 'Clothing_Sport_Tee':continue
  p=[]
  for i in f.vertices:
   v=m.vertices[i].co;k=tuple(round(x,5) for x in v)
   if k not in merge:merge[k]=len(source);source.append(v.copy());wd.append(weights(tee,i))
   p.append(merge[k])
  if len(set(p))==len(p):top.append(p)
 edges=Counter(tuple(sorted((f[i],f[(i+1)%len(f)]))) for f in top for i in range(len(f)))
 N=defaultdict(set)
 for (a,b),c in edges.items():
  if c==1:N[a].add(b);N[b].add(a)
 loops=[];seen=set()
 for v in sorted(N):
  if v in seen:continue
  L=[v];prev=v;next_=min(N[v])
  while next_!=v:
   L.append(next_);prev,next_=next_,next(i for i in N[next_] if i!=prev)
  seen.update(L);loops.append(L)
 return source,wd,top,loops

class Surface:
 def __init__(self): self.ps=[];self.ws=[];self.fs=[];self.ms=[]
 def vertex(self,p,w=None):
  i=len(self.ps); self.ps.append(Vector(p));self.ws.append(clean(w or weight_at(p)));return i
 def face(self,ix,m=0):
  if len(set(ix))>=3:self.fs.append(tuple(ix));self.ms.append(m)
 def bridge(self,a,b,m=0,wrap=True):
  for j in range(len(a)-(not wrap)):
   k=(j+1)%len(a);self.face([a[j],a[k],b[k],b[j]],m if isinstance(m,int) else m(j))
 def curve(self,pts,radius,m,n=8):
  rr=[]
  for j,p in enumerate(map(Vector,pts)):
   tangent=Vector(pts[min(j+1,len(pts)-1)])-Vector(pts[max(0,j-1)])
   if tangent.length<1e-5:continue
   tangent.normalize(); U=tangent.cross(Vector((0,1,0)))
   if U.length<.05:U=tangent.cross(Vector((0,0,1)))
   U.normalize();V=tangent.cross(U)
   w=weight_at(p);rr.append([self.vertex(p+radius*(U*cos(2*pi*k/n)+V*sin(2*pi*k/n)),w) for k in range(n)])
  for a,b in zip(rr,rr[1:]):self.bridge(a,b,m)
  self.face(rr[0][::-1],m);self.face(rr[-1],m)
 def output(self,name,mats):
  mesh=bpy.data.meshes.new(name);mesh.from_pydata(self.ps,[],self.fs);mesh.update()
  bm=bmesh.new();bm.from_mesh(mesh)
  bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free()
  ob=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(ob)
  for m in mats:mesh.materials.append(m)
  for f,m in zip(mesh.polygons,self.ms):f.material_index=m;f.use_smooth=True
  # The course-and-wale fibers vary subtly, with no external texture.
  col=mesh.color_attributes.new(name='ClothFiber', type='BYTE_COLOR', domain='POINT')
  for i,(x,y,z) in enumerate(self.ps):
   j=1.0-.032*sin(790*z+10*x)**4-.025*sin(1050*x+175*y)**6+.035*sin(47*z+20*y)
   col.data[i].color=(j*.97,j*.98,min(1,j),1.)
  for name in sorted({k for w in self.ws for k in w}):
   g=ob.vertex_groups.new(name=name)
   for i,w in enumerate(self.ws):
    if name in w:g.add([i],w[name],'REPLACE')
  ob.parent=arm
  mod=ob.modifiers.new('TalkingHead bind rig','ARMATURE');mod.object=arm
  return ob

def paint(name,hexcolor,r=.85):
 x=tuple(int(hexcolor[i:i+2],16)/255 for i in (0,2,4));rgb=tuple(c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4 for c in x)
 m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*rgb,1)
 bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*rgb,1)
 bs.inputs['Roughness'].default_value=r;bs.inputs['Metallic'].default_value=0
 # Keep the exported PBR base color explicit for runtime Lambert. Blender
 # exports the authored ClothFiber point attribute alongside the material.
 return m

def build(style):
 ho=style=='hoodie'
 colors=['395F63','31565B','29474D','A6B7AD','91887A'] if ho else ['B9A58B','A58F73','997F61','C5AF92','AA9274']
 mats=[paint('MarkoTop_'+('Hoodie_' if ho else 'Turtleneck_')+n,c) for n,c in zip(['Body','Rib','Facing','Cord','Tip'],colors)]
 M=Surface();P,W,F,L=teeSource()
 for v,w in zip(P,W):
  x,y,z=v
  dist=abs(x); dr=.011 if ho else .0074
  y0=-.010  # natural chest / shoulder plane
  fy=(y-y0)/(.11 if abs(x)<.24 else .054)
  yy=y+dr*max(-1,min(1,fy))
  xx=x+dr*.58*max(-1,min(1,x/.16))*(max(0,min(1,(1.458-z)/.08)) if dist<.24 else .62)
  zz=z+(.000 if z<1.38 else dr*.49*max(-1,min(1,(z-1.397)/.062)))
  if dist<.15:
   yy+=.0052*sin(39*z+9*x)*exp(-((z-1.02)/.14)**2)*(min(abs(fy),1))
   yy+=.0035*sin(25*x+6*z)*exp(-((z-1.33)/.20)**2)*min(abs(fy),1)
  M.vertex((xx,yy,zz),w)
 for f in F:M.face(f)
 sleeveR=max(L,key=lambda l:sum(P[i].x for i in l)/len(l))
 sleeveL=min(L,key=lambda l:sum(P[i].x for i in l)/len(l))
 neck=max(L,key=lambda l:sum(P[i].z for i in l)/len(l))
 hem=min(L,key=lambda l:sum(P[i].z for i in l)/len(l))
 for l,sign in [(sleeveR,1),(sleeveL,-1)]:
  av=sum((M.ps[i] for i in l),Vector())/len(l)
  angles=[atan2(M.ps[i].z-av.z,M.ps[i].y-av.y) for i in l]
  stations=[.357,.378,.405,.422,.434,.446,.461,.483,.507,.532,.557,.581,.605,.621,.633,.642,.652,.663,.669]
  prev=l
  for x in stations:
   if x<abs(av.x)+.008:continue
   k=min(1.,max(0.,(x-.35)/.31));cy=-.012- .006*k;cz=1.395+.001*sin(k*pi)
   ring=[]
   for j,a in enumerate(angles):
    n=Vector((0.,cos(a),sin(a)))
    center=Vector((sign*x,cy,cz))
    hit,_,_,rad=bodyTree.ray_cast(center,n,.106)
    if hit is None:rad=.037
    tight=max(0.,min(1.,(x-.608)/.045))
    ease=(1-tight)*(.0122 if ho else .0098)+tight*.0048
    fold=.0038*sin(118*x+1.6*cos(a))*exp(-((x-.441)/.043)**2)+.0023*sin(97*x-3*sin(a))*exp(-((x-.603)/.075)**2)
    fold*=1-tight
    if x>=.633: fold+=.00095*cos(j*2*pi/5)* (1 if ho else .75)
    r=rad+ease+fold
    if x in (.633,.663):r+=.0014
    p=center+n*r
    skinPt=center+n*rad
    sw=weight_at(skinPt)
    if x<.396:sw=mix(M.ws[l[j]],sw,min(1.,(x-abs(av.x))/.072))
    ring.append(M.vertex(p,sw))
   M.bridge(prev,ring,1 if x>=.633 else 0);prev=ring
  inward=[]
  for i,a in zip(prev,angles):
   p=M.ps[i]-Vector((sign*.0017,.0025*cos(a),.0025*sin(a)))
   inward.append(M.vertex(p,M.ws[i]))
  M.bridge(prev,inward,2)
 # Both garments have a solid rib hem, not a single-sided shell edge.
 for dz,offset in [(.005,.0015),(-.009,.002),(-.015,.0016),(-.016,-.001)]:
  row=[]
  for i in hem:
   x,y,z=M.ps[i];row.append(M.vertex((x+1.8*x*offset,y+4.0*(y+.013)*offset,z+dz),M.ws[i]))
  M.bridge(hem,row,1);hem=row
 # Retain exact shared boundary indices. Relax the one neckline ring
 # before addition so the garment and collar are a continuous skin surface.
 ca=Vector((-.0015,-.016,1.457))
 orig_neck=neck[:]
 for _ in range(2):
  relaxed=[.62*M.ps[i]+.19*M.ps[neck[j-1]]+.19*M.ps[neck[(j+1)%len(neck)]] for j,i in enumerate(neck)]
  for i,q in zip(neck,relaxed):M.ps[i]=q
 neckA=[atan2(M.ps[i].y-ca.y,M.ps[i].x-ca.x) for i in neck]
 if not ho:
  # Lower transition is continuous stockinette, not a second applique.
  # Each course advances upward; the top four rise close to vertically.
  prev=neck
  source=[M.ps[i].copy() for i in orig_neck]
  for step,(t,z0,rx,ry,c) in enumerate([
     (.23,1.484,.101,.072,.0000),(.54,1.493,.090,.067,.0000),
     (.80,1.500,.082,.064,.0000),(1.,1.505,.076,.062,.0006),
     (1.,1.510,.071,.061,.0008),(1.,1.516,.066,.060,.0010),
     (1.,1.522,.064,.061,.0008),(1.,1.524,.064,.060,.0004),
     (1.,1.524,.059,.055,.0000),(1.,1.516,.059,.055,.0000)]):
   row=[]
   for j,a in enumerate(neckA):
    direction=Vector((cos(a),sin(a),0))
    z=z0+.0024*sin(a)
    center=Vector((0,-.029,z))
    r=1./math.sqrt((cos(a)/rx)**2+(sin(a)/ry)**2)
    if step<=7:
     hit,_,_,rad=bodyTree.ray_cast(center,direction,.128)
     if hit is not None and rad<.116:r=max(r,rad+(.009 if step<4 else .0055))
    r+=c*(.5+.5*cos(j*pi))
    target=center+r*direction
    base=source[j]
    # Interpolate radial approach but not vertical increments: do not
    # fold the transition over its own neckline at the higher shoulders.
    on=base.lerp(target,t)
    if step==0:on.z=base.z+.012
    elif step==1:on.z=max(M.ps[prev[j]].z+.0025,on.z)
    elif step==2:on.z=max(M.ps[prev[j]].z+.0023,on.z)
    elif step==3:on.z=max(M.ps[prev[j]].z+.0018,on.z)
    w=mix(M.ws[orig_neck[j]],weight_at(target),min(.91,.34+.091*step))
    row.append(M.vertex(on,w))
   material=(0 if step<3 else 1 if step<8 else 2)
   M.bridge(prev,row,material);prev=row
  neck=prev
 else:
  # Short inner hood facing rises from the welded round neck. It covers
  # the former exposed side wedge while staying open in front.
  source=[M.ps[i].copy() for i in orig_neck]
  old=neck
  for t,rise in [(.22,.005),(.43,.012),(.57,.019),(.62,.020)]:
   row=[]
   for j,a in enumerate(neckA):
    orig=source[j]
    # The rear collar cups the skin under the lowered hood.
    rear=max(0.,sin(a));side=abs(cos(a))
    lift=rise*(.42+.59*side+.49*rear)
    target=Vector((ca.x+.092*cos(a),-.021+.065*sin(a),orig.z+lift))
    p=orig.lerp(target,t);p.z=orig.z+lift
    row.append(M.vertex(p,mix(M.ws[orig_neck[j]],weight_at(p),t*.72)))
   M.bridge(old,row,1);old=row
  neck=old

 if ho:
  # Lowered hood: a U-shaped double-faced cowl around upper back/shoulders.
  # Seam and opening rim are independent geometry, joined by cross rows.
  hrows=[]
  for u in (0,.12,.32,.55,.72,.88,.96,1.):
   row=[]
   for j in range(49):
    opening=.52+.12*sin(u*pi)
    a=opening+(2*pi-2*opening)*j/48
    rear=max(0.,(-cos(a)+.11)/1.11);side=abs(sin(a))
    x=sin(a)*(.115+.018*sin(u*pi)-.038*u)
    y=-.018+(-cos(a))*(.089+.063*sin(u*pi)-.017*u)
    zz=1.435+.008*cos(a)-.069*rear*(1-u)+.083*rear*u+.056*side*u
    zz+=.004*sin(a*2.7+u*5)*sin(u*pi)
    # Seat the front tips on the shoulders instead of extending above the
    # collar into the exposed neck during head movement.
    tip=max(0.,1.-min(j,48-j)/9.)**2
    x+=math.copysign(.038*tip*u,x)
    zz-=.040*tip*u
    p=Vector((x,y,zz))
    near,normal,_,_=bodyTree.find_nearest(p)
    if near is not None and zz>1.448 and abs(x)<.126:
     d=(p-near).dot(normal)
     if d<.0048:p+=normal*min(.012,.0048-d)
    w=mix(weight_at(p),{'Spine2':.69,'Neck':.31},.44+.4*u)
    row.append(M.vertex(p,w))
   if hrows:M.bridge(hrows[-1],row,1 if u>=.96 else 0,False)
   hrows.append(row)
  inner=[M.vertex(M.ps[i]+Vector((0,0,-.0023)),M.ws[i]) for i in hrows[-1]]
  M.bridge(hrows[-1],inner,2,False)
  for j in (0,48):
   l=[r[j] for r in hrows]
   inward=[M.vertex(M.ps[i]+Vector((0,.003,0)),M.ws[i]) for i in l]
   M.bridge(l,inward,2,False)
  # Eyelets & twisted cotton drawcords lie down the front of the fabric.
  frontTree=BVHTree.FromPolygons(M.ps[:len(P)],F,all_triangles=True)
  def front_fit(x,z,offset=.003):
   hit,_,fi,_=frontTree.ray_cast(Vector((x,-.32,z)),Vector((0,1,0)),.34)
   if hit is None:
    p=(x,-.11-offset,z);return p,weight_at(p)
   ix=F[fi]; w=bp(hit,*(M.ps[i] for i in ix)); r=defaultdict(float)
   for i,g in zip(ix,w):
    for key,v in M.ws[i].items():r[key]+=g*v
   return (x,hit.y-offset,z),r
  def front(x,z,offset=.003):
   return front_fit(x,z,offset)[0]
  for s in (-1,1):
   pts=[]
   for j in range(16):
    t=j/15;x=s*(.052+.014*t+.005*sin(6*t+s));z=1.442-(.112 if s<0 else .094)*t
    pts.append(front(x,z,.005+.004*sin(pi*t)))
   M.curve(pts,.0024,3);q=Vector(pts[-1]);M.curve([q,q+Vector((s*.001,.0008,-.012))],.0027,4)
  # Kangaroo pocket weights interpolate on the shirt they overlay so
  # all edges remain attached across hip/chest poses.
  rows=[]
  for j in range(10):
   t=j/9;z=.989+.094*t;width=.113-.045*t
   row=[]
   for i in range(23):
    uu=i/11-1.;x=uu*width
    offset=.0061+.0068*sin(pi*t)*cos(uu*pi/2)
    p,w=front_fit(x,z,offset)
    row.append(M.vertex(p,w))
   if rows:M.bridge(rows[-1],row,lambda j:1 if j in (0,21) else 0,False)
   rows.append(row)
  for edge in (rows[0],rows[-1]):
   attach=[M.vertex(M.ps[i]+Vector((0,.0055,0)),M.ws[i]) for i in edge]
   M.bridge(edge,attach,1,False)

 ob=M.output('Marko_Top_'+('Hoodie' if ho else 'Turtleneck'),mats)
 bpy.ops.object.select_all(action='DESELECT')
 arm.select_set(True);ob.select_set(True);bpy.context.view_layer.objects.active=arm
 path=OUT/f'marko-top-{style}.raw.glb'
 bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_animations=False,
   export_morph=False,export_all_vertex_colors=True,export_yup=True)
 print(json.dumps({'garment':style,'vertices':len(M.ps),'faces':len(M.fs),'bakedRigGroups':len(ob.vertex_groups)}))
 bpy.data.objects.remove(ob,do_unlink=True)
for style in ('hoodie','turtleneck'):build(style)
