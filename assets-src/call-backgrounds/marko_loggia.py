"""Original Marko call backdrop: glazed loggia, brush-woven sack, and city.

Blender 4.3+: blender -b -t 4 -P marko_loggia.py -- OUTPUT [day|evening] [preview]
Everything visible is modeled here. The optional preview is a 390x844 PNG;
master PNGs are 1170x2532 (encode_rooms2.py workflow).
"""
import math
import random
import sys
from pathlib import Path
import bpy
from mathutils import Vector

# Optional low-budget real-time mesh export; the original Cycles workflow is unchanged.
if '--handheld' in sys.argv:
    sys.path.insert(0,str(Path(__file__).parent))
    from export_handheld_rooms import HandheldExporter

args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
OUT=Path(args[0] if args else '/tmp/marko-loggia')
OUT.mkdir(parents=True,exist_ok=True)
modes=[x for x in args[1:] if x in ('day','evening')] or ['day','evening']
preview='preview' in args
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.render.engine='CYCLES'
S.cycles.samples=46 if preview else 56
S.cycles.use_denoising=False
S.cycles.adaptive_threshold=.033
S.cycles.adaptive_min_samples=12
S.cycles.max_bounces=5
S.cycles.diffuse_bounces=2
S.cycles.glossy_bounces=2
S.cycles.transparent_max_bounces=3
S.cycles.sample_clamp_indirect=1.5
S.render.resolution_x,S.render.resolution_y=(390,844) if preview else (1170,2532)
S.render.resolution_percentage=100
S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGB'
S.view_settings.view_transform='AgX'
S.view_settings.look='AgX - Medium High Contrast'
S.render.film_transparent=False

# A small guided compositor pass only settles path noise, not the lens DOF.
S.use_nodes=True
nodes,links=S.node_tree.nodes,S.node_tree.links
raw=next(n for n in nodes if n.type=='R_LAYERS')
end=next(n for n in nodes if n.type=='COMPOSITE')
guide=nodes.new('CompositorNodeBlur');guide.filter_type='GAUSS'
guide.size_x=guide.size_y=2 if preview else 4
clean=nodes.new('CompositorNodeBilateralblur');clean.iterations=2
clean.sigma_space=3.0 if preview else 6.3;clean.sigma_color=.36
links.new(raw.outputs['Image'],guide.inputs[0]);links.new(raw.outputs['Image'],clean.inputs['Image'])
links.new(guide.outputs[0],clean.inputs['Determinator'])
soft=nodes.new('CompositorNodeBlur');soft.filter_type='GAUSS'
soft.size_x=soft.size_y=3 if preview else 8
links.new(clean.outputs[0],soft.inputs[0]);links.new(soft.outputs[0],end.inputs['Image'])

def matte(name,color,rough=.7,grain=.0,scale=60):
    m=bpy.data.materials.new(name);m.use_nodes=True
    m.diffuse_color=(*color,1)
    n,l=m.node_tree.nodes,m.node_tree.links
    bs=n.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=rough
    if grain:
        tex=n.new('ShaderNodeTexNoise');tex.inputs['Scale'].default_value=scale
        mix=n.new('ShaderNodeMixRGB')
        mix.inputs[1].default_value=(*(x*(1-grain) for x in color),1)
        mix.inputs[2].default_value=(*(x*(1+grain) for x in color),1)
        l.new(tex.outputs['Fac'],mix.inputs[0]);l.new(mix.outputs[0],bs.inputs['Base Color'])
        bump=n.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.002
        bump.inputs['Strength'].default_value=.23
        l.new(tex.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs[0],bs.inputs['Normal'])
    return m

def emitted(name,color,energy,sky=False):
    m=bpy.data.materials.new(name);m.use_nodes=True
    t=m.node_tree;t.nodes.clear()
    out=t.nodes.new('ShaderNodeOutputMaterial')
    emit=t.nodes.new('ShaderNodeEmission')
    emit.inputs[0].default_value=(*color,1);emit.inputs[1].default_value=energy
    m.diffuse_color=(*color,1)
    if sky:
        coord=t.nodes.new('ShaderNodeTexCoord');parts=t.nodes.new('ShaderNodeSeparateXYZ')
        ramp=t.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position=.35
        ramp.color_ramp.elements[1].position=.74
        t.links.new(coord.outputs['Generated'],parts.inputs[0]);t.links.new(parts.outputs['Z'],ramp.inputs[0]);t.links.new(ramp.outputs[0],emit.inputs[0])
    t.links.new(emit.outputs[0],out.inputs[0]);m.cycles.emission_sampling='NONE'
    return m,emit

def pane():
    m=bpy.data.materials.new('Near-clear, lightly reflective glazing');m.use_nodes=True
    t=m.node_tree;t.nodes.clear()
    trans=t.nodes.new('ShaderNodeBsdfTransparent')
    trans.inputs[0].default_value=(.94,.97,.99,1)
    refl=t.nodes.new('ShaderNodeBsdfAnisotropic');refl.inputs['Roughness'].default_value=.18
    refl.inputs['Color'].default_value=(.79,.88,.95,1)
    mix=t.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.009
    out=t.nodes.new('ShaderNodeOutputMaterial')
    t.links.new(trans.outputs[0],mix.inputs[1]);t.links.new(refl.outputs[0],mix.inputs[2]);t.links.new(mix.outputs[0],out.inputs[0])
    return m

def attach(o,name,m):
    o.name=name
    if m:o.data.materials.append(m)
    return o

def box(name,loc,dimensions,m,bevel=0):
    x,y,z=(d*.5 for d in dimensions)
    points=[(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),
            (-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)]
    faces=((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
    o=mesh(name,points,faces,m);o.location=loc
    if bevel:
        b=o.modifiers.new('Soft milled edge','BEVEL');b.width=bevel;b.segments=2
        o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return o

def line(name,points,r,m,loop=False):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=1;c.bevel_depth=r;c.bevel_resolution=2
    p=c.splines.new('POLY');p.points.add(len(points)-1)
    for vertex,co in zip(p.points,points):vertex.co=(*co,1)
    p.use_cyclic_u=loop
    o=bpy.data.objects.new(name,c);S.collection.objects.link(o);o.data.materials.append(m)

def sphere(name,loc,scale,m):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12 if '--handheld' in args else 16,ring_count=8 if '--handheld' in args else 10,radius=1,location=loc)
    o=attach(bpy.context.object,name,m);o.scale=scale
    for p in o.data.polygons:p.use_smooth=True
    return o

def cyl(name,loc,r,h,m,axis='z'):
    bpy.ops.mesh.primitive_cylinder_add(vertices=16 if '--handheld' in args else 24,radius=r,depth=h,location=loc)
    o=attach(bpy.context.object,name,m)
    if axis=='x':o.rotation_euler.y=math.pi/2
    if axis=='y':o.rotation_euler.x=math.pi/2
    return o

def mesh(name,verts,faces,m,smooth=False):
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
    o=bpy.data.objects.new(name,data);S.collection.objects.link(o);o.data.materials.append(m)
    if smooth:
        for p in data.polygons:p.use_smooth=True
    return o

def lamp(name,kind,loc,power,color,size,aim=None):
    data=bpy.data.lights.new(name,kind)
    data.energy=power;data.color=color
    o=bpy.data.objects.new(name,data);S.collection.objects.link(o);o.location=loc
    if kind=='AREA':
        data.shape='DISK';data.size=size
        o.rotation_euler=(Vector(aim)-o.location).to_track_quat('-Z','Y').to_euler()
    else:data.shadow_soft_size=size
    return data

plaster=matte('Unbleached sand lime plaster',(.39,.335,.268),.9,.13)
brick=matte('Russet brown stripped brick',(.23,.115,.065),.86,.19)
grout=matte('Sandstone mortar',(.3,.240,.175),.95)
ceiling=matte('Warm plaster overhead',(.37,.33,.275),.9,.08)
steel=matte('Graphite powdercoat',(.048,.056,.055),.52,.08)
ash=matte('Oiled smoked ash',(.23,.127,.072),.53,.2,25)
terracotta=matte('Unglazed clay',(.32,.107,.049),.85,.13)
sack=matte('Deep petrol blue woven beanbag',(.065,.15,.166),.88,.18,350)
stitch=matte('Raised muted blue piping',(.12,.22,.23),.9,.11,290)
leafmat=[matte('Living bay leaf '+str(i),c,.57,.09,190) for i,c in enumerate(((.068,.15,.083),(.103,.187,.091),(.12,.211,.09)))]
wire=matte('Black fabric cord',(.018,.021,.017),.82)
copper=matte('Warm bulb holders',(.16,.10,.045),.52)
glass=pane()
# Physical loggia. A left brick return and a dark sill frame the lighter city.
box('Brick substrate',(-.57,5.08,1.48),(.27,2.1,2.94),grout,.012)
for row in range(24):
    z=.09+row*.118
    for col in range(9):
        y=4.03+col*.24+(row%2)*.12
        box('Hand-laid return brick',(-.426,y,z),(.031,.228,.106),brick,.006)
box('Right plaster return',(.641,5.09,1.47),(.19,2.7,2.94),plaster,.014)
box('Ceiling',(.04,4.78,2.59),(1.36,3.8,.12),ceiling,.008)
box('Floating floor',(.05,4.5,.02),(1.5,4.2,.08),ash,.009)
for j in range(10):
    box('Tight timber deck joint',(-.61+j*.144,4.55,.064),(.007,3.95,.003),steel)
reary=5.64
box('Low structural knee wall',(.095,reary,.376),(1.08,.186,.75),plaster,.017)
box('Deep dark oak sill',(.105,reary-.06,.757),(1.10,.29,.076),ash,.017)
for x in (-.429,-.04,.345,.574):
    box('Blackened vertical glazing stile',(x,reary,1.648),(.038,.095,1.78),steel,.008)
for z in (.805,1.22,2.505):
    box('Blackened horizontal glazing bar',(.075,reary,z),(1.03,.095,.044),steel,.007)
for l,r in zip((-.418,-.029,.355),(-.052,.332,.567)):
    # Single broad pane, not a transmissive solid: avoids doubled window blur on mobile renders.
    mesh('Floor-to-ceiling city glass',[(l,reary+.012,.82),(r,reary+.012,.82),(r,reary+.012,2.493),(l,reary+.012,2.493)],[(0,1,2,3)],glass)
box('Narrow copper window catch',(.32,reary-.061,1.42),(.017,.017,.089),copper,.005)

rng=random.Random(63289)
# Procedural mesh layout, no photographic background or external textures.
sky,sky_em=emitted('Gradient sky plate',(.2,.3,.6),1,True)
box('Sky beyond urban distance',(0,36,.7),(28,.01,13),sky)
city_palette=[]
for num in range(6):
    city_palette.append(emitted('Atmospheric city plaster '+str(num),(.22,.26,.36),.9))
window_palette=[]
for num in range(5):
    window_palette.append(emitted('Hand-built lit window '+str(num),(.9,.6,.28),1))
for tier,y in enumerate((16.2,12.4,9.7)):
    x=-2.3
    for j in range(12):
        w=rng.uniform(.24,.56)
        top=rng.uniform(.81,2.13)-(2-tier)*.09
        if tier==2 and j in (5,8):top+=.21
        x+=w*.51
        m,_=city_palette[(tier*2+j%2)%6]
        box('Layered high-rise facade',(x,y+rng.uniform(-.38,.38),top-1.6),(w,.40,3.2),m)
        if j%4==0:
            box('Windowless stair tower',(x-w*.1,y,top+.035),(w*.40,.36,.069),m)
        # Thin window panes, irregular occupancy keeps the skyline human.
        for ri in range(8):
            z=top-.145-ri*.19
            for ci in range(3):
                if rng.random()<.54:
                    xx=x+(ci-1)*w*.268
                    wm,_=window_palette[rng.randrange(len(window_palette))]
                    box('Occupied city room',(xx,y-.42,z),(w*.188,.006,rng.uniform(.050,.103)),wm)
        x+=w*.56+rng.uniform(.035,.081)

# Handmade conforming sack: broad, low, flat seat, lopsided pleated back and stitched seams.
def sackpoint(theta,a):
    # theta from gathered top to flat lower seam, a horizontal parameter
    sn=math.sin(theta);cs=math.cos(theta)
    pleat=.035*math.cos(6*a+theta*1.6)*sn + .014*math.cos(9*a-2*theta)*sn*sn
    x=.296+(.357+pleat)*sn*math.cos(a)+.082*max(0,cs)
    y=5.025+(.34+pleat)*sn*math.sin(a)+.285*max(0,cs)
    z=.45+.651*cs+.18*math.sin(a)*sn+.045*math.cos(6*a+theta)*sn**2
    z=max(.066,z)
    return (x,y,z)
sec,rings=(40,24) if '--handheld' in args else (64,32)
vertices=[sackpoint(math.pi*i/rings,math.tau*j/sec) for i in range(rings+1) for j in range(sec)]
faces=[(i*sec+j,i*sec+(j+1)%sec,(i+1)*sec+(j+1)%sec,(i+1)*sec+j) for i in range(rings) for j in range(sec)]
if '--handheld' in args:faces=[face[::-1] for face in faces]
mesh('Hand-profiled fabric sack with pleated shoulder',vertices,faces,sack,True)
line('Lower stitched beanbag seam',[sackpoint(2.12,math.tau*i/96) for i in range(96)],.006,stitch,True)
line('Upper outer beanbag welt',[sackpoint(math.pi*i/63,.38+.115*math.sin(math.pi*i/63)) for i in range(1,63)],.005,stitch)
# Compact occasional table and cut botanical foliage on the left.
cx,cy=-.297,4.83
cyl('Rounded dark ash side table',(cx,cy,.615),.177,.047,ash)
for a in (0,math.tau/3,math.tau*2/3):
    foot=(cx+.135*math.cos(a),cy+.135*math.sin(a),.067)
    top=(cx+.091*math.cos(a),cy+.091*math.sin(a),.603)
    line('Tapered round ash leg',[foot,top],.016,ash)
potx,poty=cx-.044,cy+.014
bpy.ops.mesh.primitive_cone_add(vertices=36,radius1=.050,radius2=.066,depth=.104,location=(potx,poty,.692))
attach(bpy.context.object,'Unglazed terracotta bay pot',terracotta)
cyl('Clay pot rim',(potx,poty,.744),.070,.017,terracotta)
cyl('Earth inside pot',(potx,poty,.751),.063,.008,wire)
for i in range(15):
    a=i*2.399
    height=.076+i*.014+rng.uniform(-.024,.025)
    px=potx+(.040+i*.007)*math.cos(a);py=poty+(.03+i*.004)*math.sin(a)
    cz=.75+height
    line('Bay twig',[(potx,poty,.753),(potx+(px-potx)*.44,poty+(py-poty)*.40,cz-.032),(px,py,cz)],.0026,ash)
    tip=Vector((px,py,cz));d=Vector((math.cos(a),math.sin(a),.35+rng.random()*.65)).normalized()
    wide=d.cross(Vector((.1,.7,.9))).normalized()*.022
    edge1=tip+d*.028+wide;edge2=tip+d*.028-wide;endp=tip+d*.082
    rib=tip+d*.036+Vector((0,.002,.009))
    mesh('Creased bay leaf',[tip,edge1,endp,edge2,rib],[(0,1,4),(1,2,4),(2,3,4),(3,0,4)],leafmat[i%3],True)
    line('Leaf midrib',[tip,rib,endp],.00065,leafmat[(i+1)%3])

# Visible curved chain: near corners, then the center of the far glazing.
bulb,bem=emitted('Warm clear festoon glass',(.98,.48,.12),7)
lights=[]
for s,(left,right,z,y,sag,num) in enumerate((
    (-.48,.65,2.47,5.25,.285,10),
    (-.435,-.309,2.37,4.96,.28,4),
)):
    def strand(u):
        return (left+(right-left)*u,y+.05*math.sin(u*math.pi),z-4*sag*u*(1-u))
    line('Draped festoon braided cord',[strand(i/90) for i in range(91)],.006,wire)
    for i in range(num):
        u=(i+.55)/(num+.1);x,y_,z_=strand(u)
        line('Festoon socket lead',[(x,y_,z_),(x,y_,z_-.043)],.004,wire)
        cyl('Brass festoon socket',(x,y_,z_-.049),.014,.028,copper)
        sphere('Glass festoon teardrop',(x,y_,z_-.083),(.028,.028,.039),bulb)
        lights.append(lamp('Enclosed warm festoon filament','POINT',(x,y_-.028,z_-.096),6.8,(1.,.61,.3),.053))

world=bpy.data.worlds.new('Sky and subdued skylight bounce');world.use_nodes=True;S.world=world
bg=world.node_tree.nodes.get('Background')
daykey=lamp('Day key from broad cool glazing','AREA',(.36,5.57,2.18),130,(.62,.76,1.),1.8,(-.03,4.67,.84))
front=lamp('Day reflected into the alcove','AREA',(-.26,3.78,2.17),60,(.79,.88,1.),1.45,(.14,5.43,1.49))
duskfill=lamp('Broad bounce of the practical strand','AREA',(-.26,4.85,2.06),11,(1.,.74,.51),.94,(.15,5.62,1.07))

# Match the existing call lens, entrance pupil, and avatar focus plane.
bpy.ops.object.camera_add(location=(0,-1.62,1.602))
cam=bpy.context.object;cam.name='17 degree portrait call camera'
cam.rotation_euler=(Vector((0,3.7,1.604))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.sensor_fit='VERTICAL';cam.data.sensor_height=15.6;cam.data.lens=52.195
cam.data.dof.use_dof=True
bpy.ops.object.empty_add(type='PLAIN_AXES',location=(0,.34,1.602))
cam.data.dof.focus_object=bpy.context.object;cam.data.dof.focus_object.name='Call avatar focus plane'
cam.data.dof.aperture_fstop=1.8;cam.data.dof.aperture_blades=9
S.camera=cam

handheld=HandheldExporter('loggia',OUT) if '--handheld' in args else None
for mode in modes:
    evening=mode=='evening'
    S.view_settings.exposure=-.56 if evening else -.24
    bg.inputs['Color'].default_value=(.40,.53,1.0,1.0) if evening else (.71,.82,1.,1.)
    bg.inputs['Strength'].default_value=.045 if evening else .38
    daykey.energy=0 if evening else 130
    front.energy=0 if evening else 72
    duskfill.energy=16 if evening else 0
    ramp=next(n.color_ramp for n in sky.node_tree.nodes if n.type=='VALTORGB')
    ramp.elements[0].color=(.055,.111,.275,1.) if evening else (.66,.76,.88,1.)
    ramp.elements[1].color=(.010,.041,.16,1.) if evening else (.37,.58,.86,1.)
    sky_em.inputs[1].default_value=.79 if evening else 1.10
    for j,(_,emit) in enumerate(city_palette):
        base=(.023+j*.005,.045+j*.009,.091+j*.013) if evening else (.15+j*.026,.22+j*.023,.32+j*.02)
        emit.inputs[0].default_value=(*base,1)
    for j,(_,emit) in enumerate(window_palette):
        c=((1.,.49,.16),(1.,.62,.32),(.69,.80,.99),(.91,.34,.12),(.85,.51,.21))[j]
        emit.inputs[0].default_value=(*c,1) if evening else (.57,.68,.76,1)
        emit.inputs[1].default_value=(.75,1.04,.59,.63,.89)[j] if evening else .19
    bem.inputs[0].default_value=(1.,.52,.16,1.) if evening else (.87,.81,.68,1.)
    bem.inputs[1].default_value=4.8 if evening else .47
    for f in lights:f.energy=6.9 if evening else 0
    S['Call room']='Marko loggia'
    S['Time preset']=mode
    S.render.filepath=str(OUT/(f'marko-loggia-{mode}'+('-preview' if preview else '')+'.png'))
    if handheld:
        handheld.bake(mode)
    else:
        bpy.ops.render.render(write_still=True)

if handheld:handheld.write()
