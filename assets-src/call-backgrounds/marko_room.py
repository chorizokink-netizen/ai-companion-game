"""Original Marko call backdrop; furniture, details and textures authored in Blender."""
from pathlib import Path
from math import sin, cos, pi, radians
import math, random, sys
import bpy
from mathutils import Vector

args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
OUT=Path(args[0] if args else '/tmp/marko-room-v3')
MODES=[x for x in args[1:] if x in ('day','dusk')] or ['day','dusk']
PREVIEW='preview' in args
OUT.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.render.engine='CYCLES'
S.cycles.samples=18 if PREVIEW else 32
S.cycles.adaptive_threshold=.026
S.cycles.adaptive_min_samples=12
DAY_CLAMP_DIRECT=S.cycles.sample_clamp_direct
DAY_CLAMP_INDIRECT=S.cycles.sample_clamp_indirect
S.cycles.use_denoising=False
S.cycles.max_bounces=6
S.cycles.diffuse_bounces=3
S.cycles.glossy_bounces=3
S.cycles.transmission_bounces=1
S.render.resolution_x=390 if PREVIEW else 1170
S.render.resolution_y=844 if PREVIEW else 2532
S.render.resolution_percentage=100
S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGB'
S.view_settings.view_transform='AgX'
S.view_settings.look='AgX - Medium High Contrast'
S.render.film_transparent=False
# This Linux Blender build has no OIDN. A small guided compositor filter
# settles only Cycles path grain and preserves the physical optical DOF.
S.use_nodes=True
C=S.node_tree
nodes=C.nodes; links=C.links
raw=next(n for n in nodes if n.type=='R_LAYERS')
out_node=next(n for n in nodes if n.type=='COMPOSITE')
guide=nodes.new('CompositorNodeBlur');guide.filter_type='GAUSS'
guide.size_x=guide.size_y=2 if PREVIEW else 4
filter_=nodes.new('CompositorNodeBilateralblur');filter_.iterations=2
filter_.sigma_space=2.3 if PREVIEW else 4.3;filter_.sigma_color=.24
links.new(raw.outputs['Image'],guide.inputs[0]);links.new(raw.outputs['Image'],filter_.inputs['Image'])
links.new(guide.outputs[0],filter_.inputs['Determinator'])
smooth_=nodes.new('CompositorNodeBlur');smooth_.filter_type='GAUSS'
smooth_.size_x=smooth_.size_y=1 if PREVIEW else 4
links.new(filter_.outputs[0],smooth_.inputs['Image']);links.new(smooth_.outputs[0],out_node.inputs['Image'])

def mat(name,color,rough=.5,metal=0.,grain=0.,scale=60.,wood=False):
 m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
 nodes=m.node_tree.nodes;links=m.node_tree.links
 bs=nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1)
 bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
 if grain:
  t=nodes.new('ShaderNodeTexCoord');n=nodes.new('ShaderNodeTexNoise')
  n.inputs['Scale'].default_value=scale;n.inputs['Detail'].default_value=3.0
  if wood:
   v=nodes.new('ShaderNodeVectorMath');v.operation='MULTIPLY'
   v.inputs[1].default_value=(.85,9.,17.);links.new(t.outputs['Object'],v.inputs[0]);links.new(v.outputs['Vector'],n.inputs['Vector'])
  else:links.new(t.outputs['Object'],n.inputs['Vector'])
  mix=nodes.new('ShaderNodeMixRGB');mix.blend_type='MIX'
  mix.inputs[1].default_value=(*(c*(1-grain) for c in color),1)
  mix.inputs[2].default_value=(*(c*(1+grain) for c in color),1)
  links.new(n.outputs['Fac'],mix.inputs[0]);links.new(mix.outputs[0],bs.inputs['Base Color'])
  b=nodes.new('ShaderNodeBump');b.inputs['Strength'].default_value=.21;b.inputs['Distance'].default_value=.0017
  links.new(n.outputs['Fac'],b.inputs['Height']);links.new(b.outputs['Normal'],bs.inputs['Normal'])
 return m

def glow(name,color,power):
 m=bpy.data.materials.new(name);m.use_nodes=True
 bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1)
 bs.inputs['Emission Color'].default_value=(*color,1);bs.inputs['Emission Strength'].default_value=power
 bs.inputs['Roughness'].default_value=.62
 return m

def color_emit(m,color,intensity):
 bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1)
 bs.inputs['Emission Color'].default_value=(*color,1);bs.inputs['Emission Strength'].default_value=intensity

def finish(o,n,m,bevel=0):
 o.name=n
 if m:o.data.materials.append(m)
 if bevel:
  b=o.modifiers.new('Soft manufactured edges','BEVEL');b.width=bevel;b.segments=3
  try:o.modifiers.new('Weighted corner shading','WEIGHTED_NORMAL')
  except RuntimeError:pass
 return o

def box(name,loc,dimensions,m,bevel=0.):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
 o=bpy.context.object;o.dimensions=dimensions
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 return finish(o,name,m,bevel)

def cylinder(name,loc,r,depth,m,rot=None,bevel=.003,v=32):
 bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=depth,location=loc)
 o=bpy.context.object
 if rot:o.rotation_euler=rot
 for f in o.data.polygons:f.use_smooth=True
 return finish(o,name,m,bevel)

def sphere(name,loc,dims,m):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,radius=1,location=loc)
 o=bpy.context.object;o.scale=dims
 for f in o.data.polygons:f.use_smooth=True
 return finish(o,name,m)

def line(name,points,r,m,closed=False):
 c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=1
 c.bevel_depth=r;c.bevel_resolution=2
 s=c.splines.new('POLY');s.points.add(len(points)-1)
 for e,p in zip(s.points,points):e.co=(*p,1)
 s.use_cyclic_u=closed
 o=bpy.data.objects.new(name,c);S.collection.objects.link(o);o.data.materials.append(m)
 return o

def mesh(name,verts,faces,m,smooth=False):
 data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
 o=bpy.data.objects.new(name,data);S.collection.objects.link(o)
 for f in data.polygons:f.use_smooth=smooth
 if m:o.data.materials.append(m)
 return o

plaster=mat('Hand-trowelled warm clay paint',(.43,.405,.357),.88,grain=.075,scale=65)
plasterdark=mat('Shaded clay side wall',(.26,.253,.225),.88,grain=.09)
white=mat('Cotton-white ceiling',(.59,.555,.488),.87,grain=.03)
trim=mat('Mineral trim paint',(.55,.53,.465),.71,grain=.04)
walnut=mat('Oiled walnut',(.116,.059,.030),.5,grain=.38,scale=5,wood=True)
oak=mat('Desk smoked oak',(.247,.137,.071),.47,grain=.28,scale=6,wood=True)
ochre=mat('Quarter-sawn spruce soundboard',(.478,.249,.088),.43,grain=.18,scale=14,wood=True)
ebony=mat('Ebony bridge and fretboard',(.034,.024,.016),.48,grain=.2,scale=7,wood=True)
string=mat('Nickel strings and frets',(.45,.394,.315),.33,.68)
cream=mat('Bone inlay',(.69,.593,.406),.53)
steel=mat('Dark bronze hardware',(.093,.069,.042),.38,.68)
nearblack=mat('Dark interior cavity',(.018,.012,.008),.83)
brass=mat('Antique bronze lamp',(.34,.21,.091),.32,.56,grain=.09)
linen=mat('Natural woven lampshade',(.67,.52,.33),.78,grain=.14,scale=440)
linenglow=glow('Lampshade diffusion',(.72,.49,.25),.8)
lightcore=glow('Lamp filament',(.98,.58,.21),2.2)
bookdark=mat('Book dark russet linen',(.235,.083,.045),.76,grain=.12,scale=340)
bookolive=mat('Book olive bookcloth',(.160,.178,.117),.8,grain=.12,scale=360)
bookblue=mat('Book muted blue',(.092,.166,.183),.8,grain=.18,scale=340)
paper=mat('Ivory paper',(.72,.652,.51),.83,grain=.085,scale=200)
frameblack=mat('Blackened ash picture frame',(.060,.052,.044),.69,grain=.18,scale=17,wood=True)
slate=mat('Ink slate',(.115,.19,.207),.8)
sage=mat('Ink dusty sage',(.239,.298,.205),.87)
burnt=mat('Ink oxide red',(.36,.138,.077),.85)
creamprint=mat('Warm cotton art paper',(.60,.54,.42),.9,grain=.08)
blueframe=mat('Painted graphite window metal',(.066,.088,.091),.5,.36)
sky=glow('Window sky, manually tinted',(.19,.28,.45),.60)
citynear=glow('Exterior roof forms',(.046,.070,.104),.23)
cityfar=glow('Exterior apartment forms',(.083,.108,.150),.27)
citytree=glow('Outside bare tree silhouette',(.036,.054,.072),.18)
lightoutside=glow('Occupied windows beyond',(.88,.52,.25),.8)
ceilingwall=5.43
# Camera looks into the wall; build a real aperture around the window.
wall_y=4.78
window_l=.255;window_r=.790;window_lo=1.585;window_hi=2.52
wall_xl=-3.0;wall_xr=3.0;floor=0;ceiling=2.75
def wallpart(l,r,b,t):
 return box('Plaster partition',((l+r)*.5,wall_y,(b+t)*.5),(r-l,.17,t-b),plaster)
for p in [(wall_xl,window_l,0,ceiling),(window_r,wall_xr,0,ceiling),(window_l,window_r,0,window_lo),(window_l,window_r,window_hi,ceiling)]:
 wallpart(*p)
box('Left perpendicular return',(-.61,3.98,1.4),(.08,1.50,2.8),plasterdark,.006)
box('Right hidden bounce wall',(1.83,1.9,1.42),(.18,5.75,2.82),plaster,.006)
box('Plaster ceiling',(0,1.98,ceiling+.05),(4.5,6.6,.18),white)
box('Warm floorboards',(0,2.15,-.065),(4.8,6.4,.15),oak,.009)
box('Wall baseboard',(0,wall_y-.095,.067),(5.9,.035,.134),trim,.005)
box('Picture rail cap',(.0,wall_y-.097,2.686),(6.,.025,.032),trim,.002)
box('Window horizon backing',(.51,7.85,2.0),(2.8,.1,3.8),sky)
for x in [window_l+.023,window_r-.023]:
 box('Full-height sash outer side',(x,wall_y-.127,(window_lo+window_hi)/2),(.045,.065,window_hi-window_lo),blueframe,.003)
for z in [window_lo+.02,window_hi-.022]:
 box('Sash header/foot',((window_l+window_r)/2,wall_y-.127,z),(window_r-window_l,.065,.044),blueframe,.003)
box('Window thin interior mullion',(window_l+.262,wall_y-.151,(window_lo+window_hi)/2),(.021,.040,window_hi-window_lo),blueframe,.002)
box('Window horizontal bar',((window_l+window_r)*.5,wall_y-.150,1.984),(window_r-window_l,.045,.022),blueframe,.002)
box('Stone sill afternoon glint',((window_l+window_r)*.5,wall_y-.149,window_lo-.012),(.610,.141,.032),trim,.006)
# Slight exterior haze with silhouettes and irregular hand-laid window rhythm.
rng=random.Random(3017)
for i in range(10):
 x=.29+i*.128;yy=6.9+(i%3)*.17; zz=1.25+rng.uniform(.09,.31); ww=rng.uniform(.09,.15)
 box('Distant block silhouette',(x,yy,zz),(ww,.16,2*(zz-.95)),citynear if i%2 else cityfar,.002)
 for j in range(3):
  for k in range(3):
   if rng.random()<.30:
    box('Far lit room',(x+(j-1)*ww*.24,yy-.082,zz-.025+k*.041),(ww*.12,.008,.013),lightoutside,.001)
edges=[
 [(.32,6.49,1.45),(.327,6.50,1.70),(.35,6.53,1.94),(.39,6.57,2.12)],
 [(.331,6.515,1.79),(.255,6.54,1.91),(.184,6.58,2.08)],
 [(.349,6.525,1.94),(.424,6.55,2.04),(.472,6.58,2.20)],
 [(.424,6.550,2.04),(.485,6.57,2.15),(.55,6.59,2.16)]]
for i,p in enumerate(edges):line('Slender deciduous branch',p,.005 if i==0 else .0027,citytree)

# Wall-hung acoustic with layered sides, neck, inlay, soundhole, each string.
GX=-.34;GY=wall_y-.14;GZ=1.873
theta=radians(-12)
def gp(x,y,z):
 return (GX+x*cos(theta)-z*sin(theta),GY+y,GZ+x*sin(theta)+z*cos(theta))
profile=[(0,-.209),(.095,-.204),(.157,-.178),(.184,-.118),(.181,-.060),(.155,-.020),(.117,.023),(.117,.066),(.135,.115),(.127,.158),(.087,.190),(.050,.202),(0,.207)]
def cat(points):
 out=[]
 for i,p in enumerate(points):
  a=points[(i-1)%len(points)];b=p;c=points[(i+1)%len(points)];d=points[(i+2)%len(points)]
  for j in range(3):
   t=j/3
   out.append(tuple(.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(-a[k]+3*b[k]-3*c[k]+d[k])*t*t*t) for k in range(2)))
 return out
outline=cat(profile+[(-x,z) for x,z in reversed(profile[1:-1])])
length=len(outline)
def shell():
 V=[];F=[]
 for y,m in [(.044,.956),(.032,1.),(-.050,1.),(-.066,.965)]:
  V += [gp(x*m,y,z*m) for x,z in outline]
 for j in range(3):
  for i in range(length):F.append((j*length+i,j*length+(i+1)%length,(j+1)*length+(i+1)%length,(j+1)*length+i))
 F.append(tuple(range(length-1,-1,-1)))
 mesh('Acoustic dark hardwood rim',V,F,walnut,True)
def soundboard():
 # Open hole, not a circle decal: angle-pair the closed outside and circular inside.
 cx,cz=0,.075; radius=.045
 V=[gp(x,-.067,z) for x,z in outline]
 for x,z in outline:
  ax=x-cx;az=z-cz;l=math.hypot(ax,az);V.append(gp(cx+radius*ax/l,-.067,cz+radius*az/l))
 F=[(i,(i+1)%length,length+(i+1)%length,length+i) for i in range(length)]
 mesh('Spruce top cut around a true soundhole',V,F,ochre)
 line('Maple edge binding',[gp(x*.98,-.068,z*.98) for x,z in outline],.0032,cream,True)
 for r,th,m in [(.049,.0022,walnut),(.057,.0012,cream),(.061,.0008,ebony)]:
  line('Soundhole fixed rosette',[gp(r*cos(j*pi/30),-.0687,.075+r*sin(j*pi/30)) for j in range(60)],th,m,True)
 cylinder('Dark soundhole interior',gp(0,-.045,.075),.044,.006,nearblack,(pi/2,0,0),.0005)
shell();soundboard()
def guitarbox(name,x,y,z,sz,m,r=.002):
 o=box(name,gp(x,y,z),sz,m,r);o.rotation_euler[1]=theta;return o
guitarbox('Mahogany neck',0,.003,.312,(.057,.029,.34),walnut,.008)
guitarbox('Tapered ebony fingerboard',0,-.069,.318,(.052,.014,.338),ebony,.003)
guitarbox('Headstock',0,-.002,.538,(.093,.040,.126),walnut,.007)
guitarbox('Bridge',0,-.074,-.105,(.120,.020,.030),ebony,.004)
guitarbox('Bridge bone saddle',0,-.087,-.099,(.086,.008,.009),cream)
guitarbox('Nut',0,-.080,.487,(.053,.009,.009),cream)
for j in range(13):
 z=.478-.018*j
 line('Fret',[gp(-.025,-.079,z),gp(.025,-.079,z)],.0010,string)
 if j in (3,5,7,9,12):
  sphere('Fretboard position pearl',gp(0,-.080,z-.007),(.0032,.00065,.0032),cream)
for i in range(6):
 x=(i-2.5)*.0063
 line('Individual acoustic string',[gp(x,-.091,-.100),gp(x*.97,-.088,.487),gp((i%3-1)*.025,-.040,.528+(i//3-.5)*.033)],.00055-.000037*i,string)
for i in [-1,1]:
 for j in range(3):
  line('Tuner stem',[gp(.035*i,-.003,.522+.031*j),gp(.064*i,-.003,.522+.031*j)],.0034,string)
  sphere('Tuning paddle',gp(.070*i,-.002,.522+.031*j),(.011,.005,.009),steel)
line('Leather hanger strap',[gp(-.018,.032,.581),gp(-.04,.061,.621),gp(.034,.060,.621),gp(.021,.032,.571)],.0046,walnut)
box('Negligible guitar hook shadow',gp(0,.070,.628),(.028,.014,.032),frameblack,.002)

# Quiet off-axis frames using cotton-paper geometric plates instead of image generation.
def picture(name,x,z,w,h,variant,rot=0):
 yy=wall_y-.102
 inset=.016
 elements=[]
 elements.append(box(name+' backing',(x,yy,z),(w,.024,h),walnut if variant==0 else frameblack,.004))
 elements.append(box(name+' signed cotton mat',(x,yy-.014,z),(w-2*inset,.009,h-2*inset),paper,.001))
 elements.append(box(name+' art plate',(x,yy-.019,z),(w*.66,.003,h*.63),creamprint,.001))
 def oval(xx,zz,ww,hh,mm):
  return sphere('Hand-drawn ink plate form',(x+w*xx,yy-.023,z+h*zz),(w*ww,.001,h*hh),mm)
 def shape(seq,m):
  mesh('Hand-cut reduction print',[(x+u*w,yy-.0235,z+v*h) for u,v in seq],[(0,1,2,3)],m)
 if variant==0:
  oval(-.07,.086,.092,.087,burnt)
  shape([(-.32,-.32),(.32,-.32),(.32,-.060),(-.32,-.195)],slate)
  shape([(-.32,-.30),(.32,-.30),(.32,-.150),(-.32,.040)],sage)
 elif variant==1:
  oval(.05,.022,.17,.19,slate);oval(.075,.040,.109,.13,creamprint)
  line('Printed contour',[(x+w*u,yy-.025,z+h*v) for u,v in [(-.24,-.15),(-.09,-.10),(.01,.033),(.13,.15),(.25,.135)]],.0018,burnt)
 else:
  oval(-.08,-.08,.18,.11,sage)
  for i in range(5):line('Printed hatch',[(x+w*(-.26+i*.12),yy-.025,z+h*(-.16+i*.044)),(x+w*(-.11+i*.09),yy-.025,z+h*(.12+i*.02))],.0015,slate)
picture('Large landscape lino print',.055,2.243,.265,.321,0)
picture('Small circular graphic',.138,1.933,.151,.194,1)
picture('Study plate on far side',-.105,1.909,.157,.200,2)

# Smoked oak desk, turned brass lamp, nested book and a stoneware cup.
box('Desk solid eased-edge top',(-.13,3.89,.925),(.91,.48,.043),oak,.014)
box('Desk slim drawer',(-.13,3.89,.856),(.85,.43,.091),walnut,.012)
box('Flush shallow drawer front',(-.13,3.671,.855),(.81,.021,.074),oak,.009)
line('Rounded drawer pull',[(-.21,3.652,.862),(-.19,3.636,.861),(-.074,3.636,.861),(-.050,3.652,.861)],.0052,brass)
for i in [-.53,.27]:
 for j in [3.69,4.07]:box('Slim desk leg',(i,j,.442),(.037,.037,.81),walnut,.008)
lx,ly=-.345,3.743
cylinder('Lamp base', (lx,ly,.969),.082,.031,brass,None,.008,48)
cylinder('Lamp upright', (lx,ly,1.105),.015,.264,brass,None,.003,32)
cylinder('Lamp turned collar', (lx,ly,1.207),.027,.049,walnut,None,.003)
cylinder('Lamp top pin', (lx,ly,1.421),.007,.056,brass,None,.002)
RINGS=[(.127,1.195),(.124,1.205),(.080,1.401),(.079,1.408)]
def shade():
 v=[];f=[];n=64
 for r,z in RINGS:
  for i in range(n):
   a=2*pi*i/n; rr=r+.0015*cos(24*a)
   v.append((lx+rr*cos(a),ly+rr*sin(a),z))
 for k in range(len(RINGS)-1):
  for i in range(n):f.append((k*n+i,k*n+(i+1)%n,(k+1)*n+(i+1)%n,(k+1)*n+i))
 o=mesh('Tapered pleated natural linen shade',v,f,linenglow,True)
 o.modifiers.new('Thin shade cloth','SOLIDIFY').thickness=.0024
 for r,z in (RINGS[0],RINGS[-1]):
  line('Shade matching linen edge',[ (lx+r*cos(i*2*pi/64),ly+r*sin(i*2*pi/64),z) for i in range(64)],.0024,linen,True)
shade()
sphere('Frosted small bulb',(lx,ly,1.261),(.026,.026,.043),lightcore)
for i,(xx,yy,zz,rot,mm) in enumerate([(-.045,3.768,.960,-.08,bookolive),(-.048,3.759,.986,.045,bookdark),(.037,3.791,.959,-.09,bookblue)]):
 for k,(z,sz,m) in enumerate([(zz,(.151,.101,.023),paper),(zz-.012,(.159,.107,.005),mm),(zz+.012,(.159,.107,.005),mm)]):
  a=box('Closed clothbound book' if k else 'Inset cream page block',(xx,yy,z),sz,m,.0025);a.rotation_euler[2]=rot
ceramic=mat('Glazed stoneware in moss-gray',(.19,.211,.152),.32,grain=.06,scale=250)
cupx,cupy=.155,3.747
cylinder('Turned ceramic cup bottom',(cupx,cupy,.955),.042,.016,ceramic,None,.004)
vv=[];ff=[];N=40
for rr,z in [(.035,.955),(.042,.962),(.047,1.028),(.045,1.032),(.040,1.030),(.038,.970)]:
 for i in range(N):
  a=2*pi*i/N;vv.append((cupx+rr*cos(a),cupy+rr*sin(a),z))
for j in range(5):
 for i in range(N):ff.append((j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i))
mesh('Hollow glazed drink mug',vv,ff,ceramic,True)
line('Mug handle',[(cupx+.045+.023*sin(j*pi/18),cupy,.995+.024*cos(j*pi/18)) for j in range(19)],.005,ceramic)

# A narrow phone-like view into the room. Foreground focus proxy lies on
# the avatar plane, with genuine Cycles depth-of-field rather than a blur filter.
bpy.ops.object.camera_add(location=(0,-1.62,1.602))
camera=bpy.context.object;camera.name='Phone portrait 17 degree vertical'
camera.rotation_euler=(Vector((0,3.7,1.604))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.sensor_fit='VERTICAL';camera.data.sensor_height=15.6;camera.data.lens=52.195
camera.data.dof.use_dof=True
bpy.ops.object.empty_add(type='PLAIN_AXES',location=(0,.34,1.602))
focus=bpy.context.object;focus.name='Invisible avatar focus distance';camera.data.dof.focus_object=focus
camera.data.dof.aperture_fstop=1.8;camera.data.dof.aperture_blades=9
S.camera=camera

def area(name,loc,aim,power,color,size):
 data=bpy.data.lights.new(name,'AREA');data.energy=power;data.color=color;data.shape='DISK';data.size=size
 o=bpy.data.objects.new(name,data);S.collection.objects.link(o);o.location=loc
 o.rotation_euler=(Vector(aim)-o.location).to_track_quat('-Z','Y').to_euler()
 return data
win=area('Cool day window / blue-hour sky',(.51,4.64,2.24),(-1.18,2.30,1.2),120,(.62,.75,1.),.78)
windowwash=area('Broad cool bounce on window reveal',(1.08,3.49,2.58),(.38,4.65,2.0),100,(.70,.82,1.),1.10)
day=area('Soft room front bounced daylight',(.75,1.45,2.55),(-.22,4.63,1.58),120,(.78,.85,1.),2.20)
warm=area('Warm broad screen-left interior lift',(-.65,2.39,2.41),(-.03,4.64,1.72),100,(1.,.72,.47),1.27)
rim=area('Warm reflected desk light',(-.36,3.68,1.364),(-.14,4.71,1.36),55,(1.,.63,.32),.58)
roomfill=area('Soft front call-side fill',(-.01,1.1,1.83),(0,4.72,1.68),42,(1.,.85,.72),2.00)
S.world=bpy.data.worlds.new('Indirect room ambiance');S.world.use_nodes=True
worldbg=S.world.node_tree.nodes.get('Background')
def route_emission(material, shadow_transmission=None):
 # Window glow is visible to the camera, with no energy entering the room.
 # Night shade is visibly warm linen; its shadow rays transmit the bulb's light.
 t=material.node_tree
 o=next(n for n in t.nodes if n.type=='OUTPUT_MATERIAL')
 emission=t.nodes.get('Principled BSDF')
 lightpath=t.nodes.new('ShaderNodeLightPath')
 mix=t.nodes.new('ShaderNodeMixShader')
 transparent=t.nodes.new('ShaderNodeBsdfTransparent')
 if shadow_transmission:
  transparent.inputs[0].default_value=(*shadow_transmission,1.)
  t.links.new(lightpath.outputs['Is Shadow Ray'],mix.inputs[0])
  t.links.new(emission.outputs[0],mix.inputs[1])
  t.links.new(transparent.outputs[0],mix.inputs[2])
 else:
  t.links.new(lightpath.outputs['Is Camera Ray'],mix.inputs[0])
  t.links.new(transparent.outputs[0],mix.inputs[1])
  t.links.new(emission.outputs[0],mix.inputs[2])
 t.links.new(mix.outputs[0],o.inputs['Surface'])
 return (o,emission,mix)

lamp_data=bpy.data.lights.new('Night practical • housed frosted bulb','POINT')
lamp_data.energy=0
lamp_data.shadow_soft_size=.058
lamp_data.color=(1.,.74,.47)
lamp=bpy.data.objects.new(lamp_data.name,lamp_data);S.collection.objects.link(lamp)
lamp.location=(lx,ly,1.319)
night_routes=[route_emission(m) for m in (sky,citynear,cityfar,citytree,lightoutside)]
night_routes.append(route_emission(linenglow,(.72,.66,.54)))
def setlook(m):
 dusk=m=='dusk'
 S.cycles.sample_clamp_direct=2.8 if dusk else DAY_CLAMP_DIRECT
 S.cycles.sample_clamp_indirect=1.5 if dusk else DAY_CLAMP_INDIRECT
 S.cycles.samples=(26 if PREVIEW else 48) if dusk else (18 if PREVIEW else 32)
 S.cycles.adaptive_min_samples=22 if dusk else 12
 # Every non-practical source is completely off at night.
 win.energy=0 if dusk else 235
 win.color=(.29,.43,1.) if dusk else (.55,.72,1.)
 windowwash.energy=0 if dusk else 94
 windowwash.color=(.29,.45,1.) if dusk else (.57,.74,1.)
 day.energy=0 if dusk else 91
 day.color=(.65,.71,.88) if dusk else (.71,.84,1.)
 warm.energy=0 if dusk else 37
 warm.color=(1.,.67,.37) if dusk else (1.,.86,.70)
 rim.energy=0 if dusk else 3
 roomfill.energy=0 if dusk else 56
 roomfill.color=(1.,.78,.57) if dusk else (.83,.91,1.)
 lamp_data.energy=31.0 if dusk else 0
 lamp.hide_render=not dusk
 worldbg.inputs['Color'].default_value=(.42,.51,.73,1.) if dusk else (.64,.77,.96,1.)
 worldbg.inputs['Strength'].default_value=0 if dusk else .41
 for o,emission,mix in night_routes:
  o.id_data.links.new((mix if dusk else emission).outputs[0],o.inputs['Surface'])
 color_emit(sky,(.026,.061,.163) if dusk else (.39,.60,.88),.40 if dusk else .94)
 color_emit(citynear,(.018,.034,.076) if dusk else (.16,.24,.34),.29 if dusk else .35)
 color_emit(cityfar,(.037,.063,.133) if dusk else (.23,.34,.45),.28 if dusk else .34)
 color_emit(citytree,(.019,.025,.048) if dusk else (.106,.15,.152),.23 if dusk else .27)
 color_emit(lightoutside,(.97,.59,.19) if dusk else (.51,.56,.58),.65 if dusk else .06)
 color_emit(linenglow,(.81,.49,.21) if dusk else (.69,.57,.42),.55 if dusk else .025)
 color_emit(lightcore,(.99,.63,.24),2.3 if dusk else .025)
 S.view_settings.exposure=-.73 if dusk else -.21

if not PREVIEW:
 for m in MODES:
  S['Marko lighting preset']=m
  setlook(m)
  S.render.filepath=f'//marko-{m}.png'
  bpy.ops.wm.save_as_mainfile(filepath=str((OUT/f'marko-room-{m}.blend').resolve()),compress=True)
for m in MODES:
 setlook(m)
 S.render.filepath=str(OUT/(f'marko-{m}'+('-preview' if PREVIEW else '')+'.png'))
 bpy.ops.render.render(write_still=True)
