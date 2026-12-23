"""Original Blender/Cycles kitchen for Mira's call.
blender -b -t 4 --python-exit-code 1 -P mira_kitchen.py -- OUTPUT_DIR [--preview] [--day | --evening]
No third-party geometry, images or fonts. The gate and face focus match Mira's
existing call; all defocus is traced through the f/1.8 aperture.
"""
import bpy
import math
import random
import sys
from pathlib import Path
from mathutils import Vector

# Optional low-budget real-time mesh export; the original Cycles workflow is unchanged.
if '--handheld' in sys.argv:
    sys.path.insert(0,str(Path(__file__).parent))
    from export_handheld_rooms import HandheldExporter

args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0]);out.mkdir(parents=True,exist_ok=True)
preview='--preview' in args
clear='--phone-clear' in args and '--handheld' not in args
bpy.ops.wm.read_factory_settings(use_empty=True)
rng=random.Random(44)
V=Vector

def rgb(hex):
    e=[int(hex[i:i+2],16)/255 for i in (0,2,4)]
    return [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in e]

def material(name,color,rough=.52,metal=0.,grain=0.):
    m=bpy.data.materials.new(name);m.use_nodes=True
    nd=m.node_tree.nodes;lk=m.node_tree.links;b=nd.get('Principled BSDF')
    b.inputs['Base Color'].default_value=(*rgb(color),1)
    b.inputs['Roughness'].default_value=rough;b.inputs['Metallic'].default_value=metal
    m.diffuse_color=(*rgb(color),1)
    if grain:
        n=nd.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=140
        f=nd.new('ShaderNodeBump');f.inputs['Strength'].default_value=grain;f.inputs['Distance'].default_value=.002
        lk.new(n.outputs['Fac'],f.inputs['Height']);lk.new(f.outputs['Normal'],b.inputs['Normal'])
    return m

def wood(name,colors):
    m=material(name,colors[0],.46)
    nd=m.node_tree.nodes;lk=m.node_tree.links
    uv=nd.new('ShaderNodeTexCoord');scale=nd.new('ShaderNodeVectorMath');scale.operation='MULTIPLY'
    scale.inputs[1].default_value=(1.1,14,22);lk.new(uv.outputs['Generated'],scale.inputs[0])
    noise=nd.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=4.2
    lk.new(scale.outputs[0],noise.inputs['Vector']);r=nd.new('ShaderNodeValToRGB')
    for s,col in zip(r.color_ramp.elements,colors):s.color=(*rgb(col),1)
    lk.new(noise.outputs['Fac'],r.inputs[0]);lk.new(r.outputs['Color'],nd.get('Principled BSDF').inputs['Base Color'])
    return m

def finish(o,n,m,bev=0,smooth=False):
    o.name=n;o.data.materials.append(m)
    if bev:
        b=o.modifiers.new('Soft production edge','BEVEL');b.width=bev;b.segments=3
        o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    if smooth:
        for p in o.data.polygons:p.use_smooth=True
    return o

def box(n,p,s,m,b=.009):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p);o=bpy.context.object;o.dimensions=s
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(o,n,m,b)

def ball(n,p,s,m):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16 if '--handheld' in args else 24,ring_count=8 if '--handheld' in args else 12,location=p)
    o=bpy.context.object;o.scale=s;return finish(o,n,m,smooth=True)

def lathe(n,p,profile,m,count=48):
    if '--handheld' in args:count=min(count,24)
    vs=[(r*math.cos(2*math.pi*i/count),r*math.sin(2*math.pi*i/count),z) for r,z in profile for i in range(count)]
    ts=[]
    for j in range(len(profile)-1):
        for i in range(count):
            a=j*count+i;b=j*count+(i+1)%count;ts.append((a,b,b+count,a+count))
    me=bpy.data.meshes.new(n);me.from_pydata(vs,[],ts);me.update()
    o=bpy.data.objects.new(n,me);bpy.context.collection.objects.link(o);o.location=p
    return finish(o,n,m,smooth=True)

def tube(n,coords,r,m):
    cu=bpy.data.curves.new(n,'CURVE');cu.dimensions='3D';cu.resolution_u=12;cu.bevel_depth=r;cu.bevel_resolution=3
    sp=cu.splines.new('BEZIER');sp.bezier_points.add(len(coords)-1)
    for bp,p in zip(sp.bezier_points,coords):
        bp.co=p;bp.handle_left_type='AUTO';bp.handle_right_type='AUTO'
    ob=bpy.data.objects.new(n,cu);bpy.context.collection.objects.link(ob);ob.data.materials.append(m);return ob

plaster=material('Chalk limewash', 'ddd2bf',.82,grain=.07)
reveals=material('Warm cream enamel','d8d1bd',.46)
stone=material('Oat quartz','c5b7a0',.38,grain=.08)
oak=wood('Oiled honey oak',('9f7148','c89861'))
ash=wood('Smoked oak trim',('65462f','9f7753'))
floor=wood('Parchment oak flooring',('aa8e71','c0a789'))
cabinet=material('Muted olive cabinet paint', '65715e', .55,grain=.06)
tiles=[material('Hand-made glazed tile '+c,c,.25) for c in ('a6b0a1','9eab9a','adb7a7','a9b5a2','b4b8aa')]
grout=material('Warm chamois grout','a6a18a',.84)
brass=material('Aged brass','ac7846',.33,.68)
iron=material('Soft graphite iron','302b26',.49,.18)
ivory=material('Oat hand-thrown ceramics','e7d6bc',.32,grain=.12)
clay=material('Terracotta with iron flecks','ae5e42',.58,grain=.18)
blue=material('Desaturated blue speckle-glaze','5f8995',.29,grain=.10)
pink=material('Old rose satin glaze','ad7670',.35)
soil=material('Dark potting soil','483e2c',.97)
leafm=[material('Garden foliage '+c,c,.54) for c in ('425638','527241','68864c','3f654d','72894d')]

# A true framed opening in the back wall. Bare center avoids tangency with the face.
wall_y=5.56;win_l=-1.52;win_r=-.27;win_low=1.36;win_high=2.92;mid=(win_l+win_r)/2
for n,x,z,w,h in (
    ('Left wall',(-3+win_l)/2,1.66,win_l+3,3.32),
    ('Right plaster wall',(win_r+3)/2,1.66,3-win_r,3.32),
    ('Plaster below window',mid,win_low/2,win_r-win_l,win_low),
    ('Plaster above window',mid,(win_high+3.32)/2,win_r-win_l,3.32-win_high)):
    box(n,(x,wall_y,z),(w,.18,h),plaster,.003)
for x in (-2.8,2.8):box('Perimeter side wall',(x,3.48,1.66),(.14,4.2,3.32),plaster,.003)
box('Limewash ceiling',(0,3.45,3.34),(5.6,4.20,.12),plaster,.003)
for i in range(32):
    x=-2.77+i*.175
    box('Oak plank',(x,4.32,-.027),(.173,5.45,.055),floor,.001)
box('Window sill',(mid,5.235,win_low),(win_r-win_l+.18,.48,.088),oak,.017)
for z in (win_low+.102,win_high-.012,2.125):
    box('Window painted cross rail',(mid,5.49,z),(win_r-win_l+.03,.17,.061 if z==2.125 else .085),reveals)
for x in (win_l,win_r,mid):
    box('Window jamb or mullion',(x,5.49,2.179),(.061,.18,1.48),reveals)
for x in (win_l-.064,win_r+.064):
    box('Window moulded casing',(x,5.34,2.15),(.067,.10,1.66),reveals,.01)

# Camera-visible outdoor gradient, not a second source of fill light.
sky=bpy.data.materials.new('Exterior sky, time-driven');sky.use_nodes=True
nd=sky.node_tree.nodes;lk=sky.node_tree.links
nd.clear()
o=nd.new('ShaderNodeOutputMaterial');e=nd.new('ShaderNodeEmission')
tex=nd.new('ShaderNodeTexCoord');sep=nd.new('ShaderNodeSeparateXYZ')
ramp=nd.new('ShaderNodeValToRGB');lp,hp=ramp.color_ramp.elements
lp.position=.14;hp.position=.90
lk.new(tex.outputs['Generated'],sep.inputs[0]);lk.new(sep.outputs['Z'],ramp.inputs[0])
lk.new(ramp.outputs['Color'],e.inputs[0]);lk.new(e.outputs[0],o.inputs[0])
back=box('Far sky outside kitchen',(0,8.0,3.3),(14,.1,8.0),sky,0)
for k in ('visible_diffuse','visible_glossy','visible_transmission','visible_shadow','visible_volume_scatter'):
    setattr(back,k,False)
hedge=material('Outdoor leaf silhouettes','3e5048',.8)
for i in range(16):
    x=-4+i*.29
    o=ball('Far garden canopy',(x,7.97,1.29+rng.uniform(-.45,.38)),
           (rng.uniform(.24,.56),.23,rng.uniform(.25,.65)),hedge)

# Continuous kitchen cabinetry, counters and softly irregular tiled splash.
box('Cabinetry plinth and niche',(0,5.185,.08),(4.9,.55,.16),iron)
for i in range(7):
    x=-2.2+i*.72
    box('Sage inset cabinet',(x,5.154,.572),(.706,.71,1.02),cabinet,.018)
    box('Raised door panel',(x,4.782,.55),(.565,.048,.654),cabinet,.02)
    tube('Cast brass door pull',[(x-.065,4.731,.875),(x-.048,4.691,.875),(x+.048,4.691,.875),(x+.065,4.731,.875)],.011,brass)
box('Oat quartz worktop',(0,5.16,1.100),(5.15,.88,.084),stone,.025)
box('Grout substrate',(0,5.442,1.328),(5.3,.08,.42),grout,.004)
for row in range(3):
    for col in range(31):
        x=-2.63+col*.177+.087*(row%2)
        box('Ceramic backsplash',(x,5.391,1.164+row*.126),(.172,.019,.119),rng.choice(tiles),.007)

# Potted culinary plants and trailing heart-shaped foliage.
def plant(x,y,z,sz,pot,habit):
    lathe('Wheel-thrown herb pot',(x,y,z),((.001,0),(.066*sz,0),(.086*sz,.106*sz),(.094*sz,.118*sz),
         (.094*sz,.133*sz),(.083*sz,.141*sz),(.073*sz,.130*sz),(.066*sz,.095*sz),(.001,.09*sz)),pot)
    ball('Soil in planted pot',(x,y,z+.124*sz),(.079*sz,.079*sz,.015*sz),soil)
    for j in range(12):
        a=j*2.399963;reach=sz*(.085+.075*rng.random());h=sz*(.095+.185*rng.random())
        if habit=='trail' and j%4==0:reach*=1.24;h*=.27
        root=V((x,y,z+.132*sz));d=V((math.cos(a),math.sin(a),0))
        tip=root+d*reach+V((0,0,h))
        tube('Arched herb stem',[root,root+d*reach*.52+V((0,0,h*.75)),tip],.0026*sz,leafm[j%5])
        for k in range(2):
            end=tip+d*(.020+.032*k)*sz+V((0,0,-.013*k*sz))
            leaf=ball('Kitchen herb leaf',end,(.032*sz,.065*sz,.007*sz),leafm[(j+k)%5])
            leaf.rotation_euler=(d+V((0,0,.42-.78*k))).to_track_quat('Y','Z').to_euler()
plant(-1.166,5.124,1.410,1.23,clay,'upright')
plant(-.860,5.128,1.410,.94,blue,'upright')
plant(-.566,5.11,1.410,1.03,ivory,'trail')

# Broad silhouette of the kettle stays legible when defocused.
kx,ky,kz=-.709,4.968,1.145
lathe('Enamel kettle body',(kx,ky,kz),((.001,0),(.157,0),(.186,.031),(.202,.090),(.183,.166),(.144,.224),
      (.102,.251),(.099,.263),(.001,.263)),ivory)
lathe('Kettle lid',(kx,ky,kz+.229),((.001,0),(.100,0),(.109,.015),(.105,.026),(.058,.034),(.001,.034)),brass)
ball('Walnut kettle lid knob',(kx,ky,kz+.293),(.045,.037,.021),ash)
tube('Black arch kettle handle',[(kx-.159,ky,kz+.116),(kx-.171,ky,kz+.257),(kx-.091,ky,kz+.350),
      (kx+.080,ky,kz+.346),(kx+.157,ky,kz+.265),(kx+.157,ky,kz+.116)],.021,iron)
tube('Gentle curved kettle spout',[(kx-.137,ky,kz+.088),(kx-.218,ky-.018,kz+.128),
      (kx-.266,ky-.032,kz+.214),(kx-.333,ky-.036,kz+.265)],.035,ivory)
ball('Kettle spout cuff',(kx-.333,ky-.036,kz+.265),(.045,.036,.022),brass)

# Mug shelf at screen right: individual hollow cups and visible handles.
def mug(x,y,z,s,m,side):
    lathe('Hollow glazed mug',(x,y,z),((.001,0),(.069*s,0),(.075*s,.015*s),(.083*s,.126*s),
          (.086*s,.140*s),(.080*s,.146*s),(.076*s,.142*s),(.071*s,.117*s),(.062*s,.022*s),(.001,.020*s)),m)
    pts=[(.071,.104),(.113,.115),(.132,.082),(.117,.044),(.075,.040)]
    tube('Glazed mug D-handle',[(x+side*a*s,y-.005,z+b*s) for a,b in pts],.010*s,m)
for z in (1.854,2.368):
    box('Rounded oak mug shelf',(1.025,5.315,z),(1.235,.41,.070),oak,.024)
    for x in (.574,1.432):
        tube('Soft-black shelf bracket',[(x,5.413,z-.215),(x,5.413,z-.04),(x,5.165,z-.04)],.017,iron)
for x,y,z,s,m,d in (
    (.62,5.21,1.894,.98,ivory,-1),(.89,5.23,1.894,1.08,blue,1),(1.16,5.21,1.894,.91,clay,1),
    (1.40,5.23,1.894,.99,pink,1),(.67,5.27,2.408,1.01,clay,-1),(.97,5.23,2.408,1.08,ivory,1),
    (1.28,5.23,2.408,.92,blue,1)):
    mug(x,y,z,s,m,d)

# Small table cuts in at lower right. Warm cone pendant above it.
tx,ty=.822,4.228
top=ball('Oval kitchen table edge',(tx,ty,.785),(.71,.55,.053),oak)
for sx in (-1,1):
    for sy in (-1,1):
        tube('Shaped kitchen table leg',[(tx+sx*.51,ty+sy*.39,.018),(tx+sx*.482,ty+sy*.37,.21),
            (tx+sx*.409,ty+sy*.303,.75)],.036,ash)
runner=material('Natural-toned linen table runner','c1a47f',.89,grain=.12)
box('Linen table runner',(tx+.037,ty,.836),(.35,.76,.008),runner,.003)
lathe('Shallow clay fruit bowl',(tx+.105,ty,.842),((.001,0),(.066,0),(.113,.028),(.137,.066),
       (.135,.074),(.128,.073),(.101,.044),(.060,.023),(.001,.020)),clay)
for dx,dy,z in ((0,.045,.926),(.053,-.005,.933),(-.040,-.016,.944)):
    ball('Golden pear',(tx+.105+dx,ty+dy,z),(.046,.037,.051),material('Golden pear skin '+str(dx),'d5a750',.59))
mug(tx-.240,ty-.17,.845,.92,ivory,-1)
lx,ly,shade_z=.547,4.243,2.603
tube('Pendant brass cord',[(lx,ly,shade_z+.075),(lx,ly,3.342)],.008,iron)
lathe('Folded brass pendant shade',(lx,ly,shade_z),(
      (.056,.101),(.094,.071),(.174,.019),(.251,-.064),(.250,-.078),(.232,-.075),
      (.150,.004),(.082,.065),(.055,.078)),brass)
lampglass=material('Milk-glass warm diffuser','fff2d7',.47)
lampbulb=ball('Recessed glowing milk-glass disk',(lx,ly,shade_z-.065),(.209,.209,.017),lampglass)
bulb=lampglass.node_tree.nodes.get('Principled BSDF')
bulb.inputs['Emission Color'].default_value=(*rgb('ffbd77'),1)

def light(name,typ,loc,c,power,target=None,size=1.):
    l=bpy.data.lights.new(name,typ);l.color=rgb(c);l.energy=power
    if typ=='AREA':l.shape='DISK';l.size=size
    if typ=='POINT':l.shadow_soft_size=size
    o=bpy.data.objects.new(name,l);bpy.context.collection.objects.link(o);o.location=loc
    if target:o.rotation_euler=(V(target)-o.location).to_track_quat('-Z','Y').to_euler()
    return l

day=light('Cool soft window key','AREA',(-1.02,5.312,2.61),'bad7ff',174,(-.12,3.70,1.07),1.34)
day_bounce=light('Pale daylight bounce','AREA',(-.89,3.14,2.36),'deebff',50,(.24,5.25,1.65),2.35)
pendant=light('Warm pendant pool on table','AREA',(lx,ly,shade_z-.093),'ffc07f',96,(tx,ty,.75),.36)
shade_glow=light('Warm shade wall spill','POINT',(lx,ly,shade_z-.133),'ffc582',35,None,.20)
# This broad bounced color is deliberately below the lamp key at dusk.
bounce=light('Soft simulated table bounce','AREA',(.58,4.12,1.08),'ffd0a1',13,(-.14,5.41,1.69),1.62)
scene=bpy.context.scene
world=bpy.data.worlds.new('Faint ambient evening blue');scene.world=world;world.use_nodes=True
wb=world.node_tree.nodes.get('Background')
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
scene.render.engine='CYCLES';scene.cycles.use_denoising=False;scene.cycles.sample_clamp_indirect=3.0
scene.cycles.max_bounces=5;scene.cycles.diffuse_bounces=3;scene.cycles.adaptive_threshold=.03
scene.cycles.seed=440
scene.render.film_transparent=False;scene.render.image_settings.file_format='PNG'
scene.use_nodes=True
nodes=scene.node_tree.nodes; links=scene.node_tree.links
rl=next(n for n in nodes if n.type=='R_LAYERS')
comp=next(n for n in nodes if n.type=='COMPOSITE')
clean=nodes.new('CompositorNodeBilateralblur');clean.iterations=2
clean.sigma_color=.135;clean.sigma_space=3.
links.new(rl.outputs['Image'],clean.inputs['Image']);links.new(rl.outputs['Image'],clean.inputs['Determinator'])
# A sub-CSS-pixel sensor filter removes residual Cycles grain on builds
# without OpenImageDenoise. It does not create the lens blur.
sensor=nodes.new('CompositorNodeBlur');sensor.filter_type='GAUSS'
sensor.size_x=sensor.size_y=1 if preview else 3
links.new(clean.outputs['Image'],sensor.inputs['Image'])
links.new(sensor.outputs['Image'],comp.inputs['Image'])
camdat=bpy.data.cameras.new('Call portrait gate and face focus')
cam=bpy.data.objects.new('Mira call camera',camdat);bpy.context.collection.objects.link(cam);scene.camera=cam
cam.location=(0,0,1.585);cam.rotation_euler=(V((0,5.30,1.58))-cam.location).to_track_quat('-Z','Y').to_euler()
camdat.sensor_fit='VERTICAL';camdat.sensor_height=124.8;camdat.lens=156
camdat.dof.use_dof=True;camdat.dof.aperture_fstop=1.8
camdat.dof.focus_distance=2.42;camdat.dof.aperture_blades=8

def lighting(theme):
    d=theme=='day'
    day.energy=174 if d else 0
    day_bounce.energy=58 if d else 0
    pendant.energy=0 if d else 95
    shade_glow.energy=0 if d else 28
    bounce.energy=0 if d else 19
    bulb.inputs['Emission Strength'].default_value=0 if d else .94
    wb.inputs['Color'].default_value=(*rgb('c5dbff' if d else '757894'),1)
    wb.inputs['Strength'].default_value=.17 if d else .023
    lp.color=(*rgb('d8e6e9' if d else '263a59'),1)
    hp.color=(*rgb('a5c4db' if d else '182740'),1)
    e.inputs['Strength'].default_value=1.05 if d else .36
    scene.view_settings.exposure=-.08 if d else -.15

if clear:
    camdat.lens=224.64
    cam.rotation_euler=(V((0,5.30,1.50))-cam.location).to_track_quat('-Z','Y').to_euler()
    camdat.dof.aperture_fstop=22
    for ob in scene.objects:
        if ob.type=='MESH' and ob.name.startswith(('Pendant brass cord','Folded brass pendant shade','Recessed glowing milk-glass disk')):
            ob.location.x+=2.0
    scene.cycles.use_denoising=False
    scene.render.threads_mode='FIXED';scene.render.threads=4
    scene.cycles.adaptive_threshold=.055
    clean.iterations=1;clean.sigma_color=.10;clean.sigma_space=1.5
    links.new(clean.outputs['Image'],comp.inputs['Image'])
themes=('day',) if '--day' in args else ('evening',) if '--evening' in args else ('day','evening')
handheld=HandheldExporter('kitchen',out) if '--handheld' in args else None
for kind in themes:
    lighting(kind)
    scene.render.resolution_y=844 if preview else 2532
    scene.render.resolution_x=390 if preview else 1170
    scene.cycles.samples=32 if clear else 24 if preview else 38
    scene.render.filepath=str(out/f'mira-kitchen-{kind}.png')
    if handheld:
        handheld.bake(kind)
    else:
        bpy.ops.render.render(write_still=True)

if handheld:handheld.write()
