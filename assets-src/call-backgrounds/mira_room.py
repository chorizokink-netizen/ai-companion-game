"""Blender-only, procedural geometry/materials for Mira's static call room."""
from pathlib import Path
import math,sys,random
import bpy
from mathutils import Vector

OUT=Path(sys.argv[sys.argv.index('--')+1]); PREVIEW='preview' in sys.argv
OUT.mkdir(exist_ok=True,parents=True)
CLEAR='--phone-clear' in sys.argv
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
def rgb(code):
    vals=[int(code[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in vals)
def mat(name,color,rough=.7,grain=0.,scale=34,stretch=None,metal=0.,emission=0.):
    m=bpy.data.materials.new(name);m.use_nodes=True
    nd=m.node_tree.nodes; lk=m.node_tree.links
    bs=nd.get('Principled BSDF'); co=rgb(color)
    bs.inputs['Base Color'].default_value=(*co,1)
    bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
    if emission:
        bs.inputs['Emission Color'].default_value=(*co,1);bs.inputs['Emission Strength'].default_value=emission
    if grain:
        tex=nd.new('ShaderNodeTexNoise');tex.inputs['Scale'].default_value=scale;tex.inputs['Detail'].default_value=2.;tex.inputs['Roughness'].default_value=.65
        tc=nd.new('ShaderNodeTexCoord')
        if stretch:
            vm=nd.new('ShaderNodeVectorMath');vm.operation='MULTIPLY';vm.inputs[1].default_value=stretch;lk.new(tc.outputs['Generated'],vm.inputs[0]);lk.new(vm.outputs[0],tex.inputs['Vector'])
        else:lk.new(tc.outputs['Generated'],tex.inputs['Vector'])
        ramp=nd.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position=.15;ramp.color_ramp.elements[0].color=(*[max(0.,q*(1-grain)) for q in co],1)
        ramp.color_ramp.elements[1].position=.85;ramp.color_ramp.elements[1].color=(*[min(1.,q*(1+grain)) for q in co],1)
        lk.new(tex.outputs['Fac'],ramp.inputs[0]);lk.new(ramp.outputs[0],bs.inputs['Base Color'])
        n=nd.new('ShaderNodeBump');n.inputs['Strength'].default_value=min(.25,grain*1.65);n.inputs['Distance'].default_value=.0017
        lk.new(tex.outputs['Fac'],n.inputs['Height']);lk.new(n.outputs['Normal'],bs.inputs['Normal'])
    return m
def paint(o,m):
    o.data.materials.append(m);return o
def round_(o,edge):
    if edge:
        mod=o.modifiers.new('Soft manufactured edges','BEVEL');mod.width=edge;mod.segments=4
        mod=o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL');mod.keep_sharp=True
    return o
def box(name,loc,dimensions,m,edge=.015,rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object;o.name=name;o.dimensions=dimensions
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.z=rot
    return round_(paint(o,m),edge)
def cylinder(name,loc,r1,r2,depth,m,edge=.004):
    bpy.ops.mesh.primitive_cone_add(vertices=64,radius1=r1,radius2=r2,depth=depth,location=loc)
    o=bpy.context.object;o.name=name
    for p in o.data.polygons:p.use_smooth=len(p.vertices)<5
    return round_(paint(o,m),edge)
def line(name,a,b,r,m):
    d=Vector(b)-Vector(a);o=cylinder(name,Vector(a)+d*.5,r,r,d.length,m,.0008)
    o.rotation_euler=d.to_track_quat('Z','Y').to_euler()
    return o
def ball(name,loc,dims,m,rot=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28,ring_count=14,location=loc)
    o=bpy.context.object;o.name=name;o.scale=dims;o.rotation_euler=rot
    for f in o.data.polygons:f.use_smooth=True
    return paint(o,m)
wall=mat('Hand trowelled mushroom plaster','b8aea0',.95,.09,63)
corner=mat('Limewashed olive wall','8a8872',.95,.13,54)
base=mat('Eggshell trim','c5b9a2',.72,.05,87)
oak=mat('Oiled European oak','9b7050',.52,.38,16,(1.2,15.,1.1))
edgewood=mat('Oak endgrain','76563e',.69,.2,21,(1,1,7))
floor=mat('Brushed ash planks','887762',.83,.21,13,(9.0,1.3,1.0))
iron=mat('Blackened brass','463c2a',.39,0.,metal=.55)
cloth=mat('Loden herringbone chair textile','69766a',.87,.17,220)
cushion=mat('Oat linen loose cushion','a59882',.92,.17,175)
cloth_dark=mat('Dark piping','4d5e51',.89,.09,190)
terracotta=mat('Thrown terracotta','a97159',.72,.13,21)
soil=mat('Dark soil','39291f',.99,.2,52)
shade=mat('Natural flax floor-lamp shade','dbbf94',.72,.07,168,emission=.1)
shade_ring=mat('Natural trim linen','ba9769',.85)
cream=mat('Porcelain glaze','d9c7aa',.43,.07,24)
paper=mat('Acid free paper','cfc4aa',.82,.07,153)
bookm=[mat('Book spine '+c,c,.83,.09,120) for c in ('7f795f','6b6654','aa8d68','b4a694','78655a','8a8172','837b6b','79908e','a37760','c1af88')]
# Room envelope and left corner line.
box('Back plaster wall',(0,5.60,1.56),(5.4,.15,3.35),wall,.006)
box('Left wall',(-1.47,3.23,1.56),(.14,4.90,3.35),corner,.007)
box('Right wall',(1.63,3.23,1.56),(.14,4.90,3.35),wall,.007)
box('Oak floor',(0,3.3,-.08),(4.5,6.6,.15),floor,.004)
box('Ceiling',(0,3.3,3.26),(4.5,6.6,.13),base,.003)
box('Back skirting',(0,5.506,.065),(3.1,.035,.126),base,.005)
box('Left skirting',(-1.382,3.23,.065),(.027,4.63,.126),base,.005)
for i in range(-10,11):
    box('Floorboard joint',(i*.22,3.3,-.003),(.004,6.4,.001),edgewood,0)
# Shelves, objects and deliberately quiet central plaster.
sx=.765;sy=5.28;sw=.68;h=2.40;sh=.042
for side in (-1,1):
    box('Bookshelf upright',(sx+side*(sw/2),sy,h*.5+.14),(sh,.32,h),oak,.009)
box('Bookcase dim back',(sx,sy+.15,h*.5+.14),(sw,.023,h),edgewood,.005)
shelves=(.18,.60,1.01,1.42,1.82,2.22,2.54)
for z in shelves:
    box('Floating shelf front',(sx,sy-.008,z),(sw+.041,.35,sh),oak,.007)
rng=random.Random(3107)
for row, z in enumerate(shelves[1:-1]):
    cur=sx-sw/2+.065 if row%2==0 else sx-sw/2+.10
    for i in range((8,6,9,7,5)[row]):
        wd=rng.uniform(.028,.052);ha=rng.uniform(.14,.269);d=rng.uniform(.12,.17)
        if cur+wd>sx+sw/2-.035:break
        x=cur+wd/2;y=sy-.122
        b=box('Linen bound book',(x,y,z+sh/2+ha/2),(wd,d,ha),rng.choice(bookm),.004)
        box('Paper face',(x,y+.012,z+sh/2+ha/2),(wd*.76,d*.79,ha*.91),paper,.001)
        if i%2==0:
            for t in (0.18,.24):
                box('Spine foil rule',(x,y-d/2-.0004,z+sh/2+ha*t),(wd*.63,.001,.005),paper,.001)
        cur+=wd+rng.uniform(.006,.013)
# Small handthrown ornaments add concrete detail at the camera margins.
for j,(x,z) in enumerate(((1.04,1.82),(.61,2.22),(1.01,2.54))):
    ball('Wedged cup body',(x,sy-.11,z+.071),(.064,.049,.051),terracotta if j==0 else cream)
    cylinder('Bottle neck',(x,sy-.11,z+.118),.025,.023,.042,terracotta if j==0 else cream,.005)
# Lean framed print high enough to leave the head alone.
fx=.09;fz=2.70
for dim,loc in [((.29,.032,.018),(fx,5.47,fz+.165)),((.29,.032,.018),(fx,5.47,fz-.165)),((.018,.032,.334),(fx-.14,5.47,fz)),((.018,.032,.334),(fx+.14,5.47,fz))]:box('Slim framed print',loc,dim,oak,.004)
box('Art handmade cotton paper',(fx,5.469,fz),(.272,.015,.309),paper,.001)
printm=mat('Ink on deckled paper','6d7565',.95)
ball('Abstract pressed leaf motif',(fx,5.459,fz),(.078,.002,.107),printm,(0,.40,0))
for i in range(5):line('Ink stem',(fx-.043,5.454,fz-.085),(fx+.055-i*.017,5.454,fz+.073),.0014,cream)
# Lamp at screen left, living-room-safe warm practical.
lx,ly=-.680,4.96
cylinder('Flat lamp foot',(lx,ly,.049),.184,.175,.064,iron,.018)
line('Brass lamp stem',(lx,ly,.07),(lx,ly,1.96),.016,iron)
cylinder('Flared linen shade',(lx,ly,1.921),.194,.127,.267,shade,.004)
cylinder('Shade hem',(lx,ly,1.790),.195,.191,.013,shade_ring,.004)
cylinder('Shade top trim',(lx,ly,2.048),.132,.128,.012,shade_ring,.004)
seat=Vector((.743,4.43,0))
rot=.15
def chair(x,y,z):
    return seat+Vector((math.cos(rot)*x-math.sin(rot)*y,math.sin(rot)*x+math.cos(rot)*y,z))
for i,x in enumerate((-.252,.252)):
    for y in (-.253,.250):line('Tapered round chair leg',chair(x*1.08,y*1.05,.03),chair(x,y,.385),.026,oak)
box('Chair oak underframe',chair(0,0,.365),(.644,.59,.096),oak,.032,rot)
box('Chair tuftless loose seat',chair(0,-.045,.464),(.565,.532,.136),cloth,.065,rot)
back=box('Loden armchair curved bolstered back',chair(0,.229,.845),(.626,.187,.736),cloth,.104,rot)
back.rotation_euler.x=-.13
for x in (-.315,.315):
    box('Soft wrap upholstered arm',chair(x,-.027,.61),(.149,.594,.302),cloth,.078,rot)
    box('Arm seam piping',chair(x,-.030,.745),(.018,.445,.012),cloth_dark,.005,rot)
p=box('Natural linen scatter cushion',chair(.09,.124,.827),(.246,.125,.284),cushion,.055,rot)
p.rotation_euler.y=-.14;p.rotation_euler.x=-.14
# Draped throw authored as a local-space hanging surface, with warp seams.
throw=mat('Moss and honey woven throw','ad9268',.91,.16,158);throw_band=mat('Throw border yarn','c5ac80',.91,.12,180)
verts=[];faces=[]
nx,ny=18,29
for j in range(ny):
    t=j/(ny-1)
    for i in range(nx):
        u=i/(nx-1);x=-.033+u*.36+.020*math.sin(3*t)
        y=.237-.316*t
        z=1.236-.674*t+.1*math.sin(math.pi*t)
        wave=.013*math.sin(u*math.pi*7.1+t*2.7)+.008*math.cos(u*math.pi*12+t)
        verts.append(chair(x,y-.04*math.sin(t*math.pi)-wave,z+wave*.63))
for j in range(ny-1):
    for i in range(nx-1):
        a=j*nx+i;faces.append((a,a+1,a+1+nx,a+nx))
me=bpy.data.meshes.new('Draped knit throw mesh');me.from_pydata(verts,[],faces);me.update()
ob=bpy.data.objects.new('Hand-arranged moss throw',me);bpy.context.collection.objects.link(ob)
ob.data.materials.append(throw);ob.data.materials.append(throw_band)
for f in me.polygons:
    f.use_smooth=True; f.material_index=int(f.index//(nx-1) in (23,25))
sol=ob.modifiers.new('Thick folded wool','SOLIDIFY');sol.thickness=.0038
for i in range(0,nx,2):
    a=verts[-nx+i];line('Throw fringe',a,a+Vector((.004,0,-.033)),.0013,throw_band)
# Plant up on low stand at the left margin, not over the face.
px,py=-.814,5.07
for x,y in ((-.086,-.072),(.086,-.072),(0,.093)):line('Oak stand foot',(px+x,py+y,.03),(px+x*.79,py+y*.79,.574),.022,oak)
cylinder('Plant stand table',(px,py,.570),.15,.151,.039,oak,.008)
cylinder('Clay planter',(px,py,.695),.084,.109,.213,terracotta,.01)
cylinder('Pot rim',(px,py,.801),.111,.108,.023,terracotta,.005)
cylinder('Soil disk',(px,py,.805),.098,.097,.012,soil)
leafm=[mat('Rubber-plant leaves '+s,s,.47,.13,67) for s in ('3e5437','496442','4f6744','5c744a')]
for i in range(23):
    theta=i*2.399963; t=i/22;ht=.47*(1-t*.67)
    tip=(px+math.cos(theta)*(.091+t*.145),py+math.sin(theta)*(.082+t*.138),.84+ht+rng.uniform(-.041,.047))
    line('Curved plant stem',(px,py,.804),tip,.0036,leafm[i%4])
    direction=Vector((math.cos(theta)*.14,math.sin(theta)*.16,.045+(.05 if i<9 else -.025)))
    p=Vector(tip)+direction*.55
    b=ball('Elliptic waxleaf',p,(.038+rng.random()*.013,.10+rng.random()*.029,.0055),leafm[i%4])
    b.rotation_euler=direction.to_track_quat('Y','Z').to_euler()
# 156 mm / 124.8 mm large-format virtual portrait optics keeps exactly the
# 1.25 focal-length-to-gate ratio of the original room camera. At f/1.8 the
# 86.7 mm entrance pupil gives a physically traced ~22 CSS-px disk on the wall
# (~5.4 m), matching the accepted Marko portrait while retaining the unchanged
# 2.42 m face-plane focus. No screen-space background blur is added at runtime.
scene=bpy.context.scene
bpy.ops.object.camera_add(location=(0,0.,1.585)); cam=bpy.context.object;cam.name='Call portrait • large-format f/1.8'
cam.rotation_euler=(Vector((0,5.30,1.58))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.sensor_fit='VERTICAL';cam.data.sensor_height=124.8;cam.data.lens=156;cam.data.dof.use_dof=True
cam.data.dof.focus_distance=2.42;cam.data.dof.aperture_fstop=1.8;cam.data.dof.aperture_blades=8
scene.camera=cam
def light(name,typ,loc,color,power,target=None,size=2):
    l=bpy.data.lights.new(name,typ); l.color=rgb(color);l.energy=power
    if typ=='AREA':l.shape='DISK';l.size=size
    if typ=='POINT':l.shadow_soft_size=size
    o=bpy.data.objects.new(name,l);bpy.context.collection.objects.link(o);o.location=loc
    if target:o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    return l
window=light('Cool daylight on screen left','AREA',(-1.22,3.25,2.62),'b9daff',194,(.10,5.11,1.41),2.40)
front=light('Pale daylight front fill','AREA',(.10,2.15,1.67),'e1eeff',55,(.08,5.45,1.61),2.50)
lamp=light('Luminous evening lamp top','POINT',(lx,ly,2.083),'ffbc79',23,None,.16)
low=light('Warm lamp practical lower pool','POINT',(lx,ly,1.727),'ffc48a',13,None,.14)
rear=light('Warm evening rear reflectance','AREA',(-.78,4.31,2.45),'ffc997',20,(-.29,5.45,1.41),1.16)
scene.world.use_nodes=True
world=scene.world.node_tree.nodes.get('Background')
scene.render.engine='CYCLES';scene.cycles.use_denoising=False;scene.cycles.sample_clamp_indirect=3.0;scene.cycles.max_bounces=5;scene.cycles.diffuse_bounces=3
scene.cycles.use_adaptive_sampling=True;scene.cycles.adaptive_threshold=.016
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False
scene.render.threads_mode='FIXED';scene.render.threads=8
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
scene.use_nodes=True
nd=scene.node_tree.nodes; lk=scene.node_tree.links
rl=next(n for n in nd if n.type=='R_LAYERS')
comp=next(n for n in nd if n.type=='COMPOSITE')
filt=nd.new('CompositorNodeBilateralblur')
filt.iterations=2;filt.sigma_color=.073;filt.sigma_space=3.
lk.new(rl.outputs['Image'],filt.inputs['Image']); lk.new(rl.outputs['Image'],filt.inputs['Determinator'])
lk.new(filt.outputs['Image'],comp.inputs['Image'])
ss=shade.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength']


def lighting(theme):
    if theme=='day':
        window.energy=194;front.energy=55;front.color=rgb('e1eeff');lamp.energy=0;low.energy=0;rear.energy=1.
        world.inputs['Color'].default_value=(*rgb('c5dbff'),1.);world.inputs['Strength'].default_value=.15
        scene.view_settings.exposure=-.08;ss.default_value=0.
    else:
        window.energy=1.5;front.energy=10;front.color=rgb('ffecda');lamp.energy=23;low.energy=13;rear.energy=20
        world.inputs['Color'].default_value=(*rgb('999bca'),1.);world.inputs['Strength'].default_value=.033
        scene.view_settings.exposure=-.32;ss.default_value=1.69


# New phone portrait: modest natural focus, no ceiling or lamp in frame.
# Preserve the original lighting functions and old render path for provenance.
if CLEAR:
    cam.data.lens=224.64 # same portrait sensor; narrower view avoids ceiling
    cam.rotation_euler=(Vector((0,5.30,1.50))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.dof.aperture_fstop=22
    for ob in scene.objects:
        if ob.type=='MESH' and ob.name.startswith(('Flat lamp foot','Brass lamp stem','Flared linen shade','Shade hem','Shade top trim')):
            ob.location.x-=2.0
    scene.cycles.use_denoising=False
    scene.render.threads_mode='FIXED';scene.render.threads=4
    scene.cycles.adaptive_threshold=.055
    filt.iterations=1;filt.sigma_color=.10;filt.sigma_space=1.5

# Run native mobile renders first for immediate game checks and render the full
# delivery separately, not by scaling the smaller image.
for suffix,w,h,samples in ((('@3x',1170,2532,32),) if CLEAR else (('',390,844,42),('@3x',1170,2532,40))):
    scene.render.resolution_x=w;scene.render.resolution_y=h;scene.cycles.samples=samples
    for theme in ('day','evening'):
        lighting(theme)
        name='mira-'+theme+suffix
        # The editable native file opens with a safe relative output path.
        if theme=='evening' and suffix=='@3x':
            scene.render.filepath='//'+name+'.png'
            bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'mira-evening-compressed.blend'),compress=True)
        scene.render.filepath=str(OUT/(name+'.png'))
        bpy.ops.render.render(write_still=True)
