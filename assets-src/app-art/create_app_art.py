"""Blender-only artwork for Тихо вдома.

  blender -b -t 10 --python assets-src/app-art/create_app_art.py -- --root .
  blender -b -t 10 --python assets-src/app-art/create_app_art.py -- --root . --draft /tmp/quiet-draft

All visible objects, shaders, sky, grain, line art and type are authored here.
No downloads, generative image inputs, or reference image dependencies.
"""
from pathlib import Path
import argparse
import math
import struct
import sys

import bpy
from mathutils import Vector

def rgb(code):
    vals=[int(code.lstrip('#')[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4 for c in vals)

def rgba(c): return (*rgb(c),1)

def setup(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.name=name
    s.render.image_settings.file_format='PNG'
    s.render.image_settings.color_mode='RGB'
    s.render.image_settings.color_depth='8'
    s.render.film_transparent=False
    s.render.dither_intensity=0.0
    s.view_settings.view_transform='AgX'
    return s

def matte(name,color,roughness=.60,metallic=0):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=rgba(color)
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=m.diffuse_color
    p.inputs['Metallic'].default_value=metallic
    p.inputs['Roughness'].default_value=roughness
    return m

def tex_noise(material, colors, scale, distortion=0, bump=.0, stretch=(1.,1.,1.)):
    t=material.node_tree;n=t.nodes;l=t.links
    pos=n.new('ShaderNodeTexCoord'); mapv=n.new('ShaderNodeVectorMath');mapv.operation='MULTIPLY'
    mapv.inputs[1].default_value=stretch;l.new(pos.outputs['Object'],mapv.inputs[0])
    noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=scale
    noise.inputs['Detail'].default_value=2.2;noise.inputs['Roughness'].default_value=.67
    noise.inputs['Distortion'].default_value=distortion;l.new(mapv.outputs[0],noise.inputs['Vector'])
    ramp=n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position=.16; ramp.color_ramp.elements[0].color=rgba(colors[0])
    ramp.color_ramp.elements[1].position=.84; ramp.color_ramp.elements[1].color=rgba(colors[1])
    l.new(noise.outputs['Fac'],ramp.inputs[0]);l.new(ramp.outputs[0],n.get('Principled BSDF').inputs['Base Color'])
    if bump:
        p=n.new('ShaderNodeBump');p.inputs['Strength'].default_value=bump;p.inputs['Distance'].default_value=.015
        l.new(noise.outputs['Fac'],p.inputs['Height']);l.new(p.outputs['Normal'],n.get('Principled BSDF').inputs['Normal'])

def emit(name,color,strength=1):
    m=bpy.data.materials.new(name);m.use_nodes=True
    t=m.node_tree;t.nodes.clear()
    e=t.nodes.new('ShaderNodeEmission');e.inputs['Color'].default_value=rgba(color);e.inputs['Strength'].default_value=strength
    o=t.nodes.new('ShaderNodeOutputMaterial');t.links.new(e.outputs[0],o.inputs['Surface'])
    return m

def mesh(name,verts,faces,mat=None):
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
    o=bpy.data.objects.new(name,data);bpy.context.scene.collection.objects.link(o)
    if mat:o.data.materials.append(mat)
    return o

def box(name,location,size,m,bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location);o=bpy.context.object;o.name=name;o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.data.materials.append(m)
    if bevel:
        b=o.modifiers.new('Softened crafted edge','BEVEL');b.width=bevel;b.segments=4
        o.modifiers.new('Clean planar normals','WEIGHTED_NORMAL')
    return o

def lathe(name,location,profile,materials,segments=100):
    verts=[];faces=[]
    for r,z,_ in profile:
        for i in range(segments):
            a=2*math.pi*i/segments
            verts.append((r*math.cos(a),r*math.sin(a),z))
    for j in range(len(profile)-1):
        for i in range(segments):
            k=(i+1)%segments
            faces.append((j*segments+i,j*segments+k,(j+1)*segments+k,(j+1)*segments+i))
    o=mesh(name,verts,faces);o.location=location
    for m in materials:o.data.materials.append(m)
    for i,f in enumerate(o.data.polygons):f.use_smooth=True;f.material_index=profile[i//segments][2]
    return o

def curve3(name,points,radius,mat,radii=None,line=False):
    data=bpy.data.curves.new(name,'CURVE');data.dimensions='3D';data.resolution_u=18;data.bevel_depth=radius;data.bevel_resolution=5;data.use_fill_caps=True
    kind='POLY' if line else 'BEZIER';spline=data.splines.new(kind)
    if line:
        spline.points.add(len(points)-1)
        for i,(p,c) in enumerate(zip(spline.points,points)):p.co=(*c,1);p.radius=radii[i] if radii else 1
    else:
        spline.bezier_points.add(len(points)-1)
        for i,(p,c) in enumerate(zip(spline.bezier_points,points)):
            p.co=c;p.handle_left_type=p.handle_right_type='AUTO';p.radius=radii[i] if radii else 1
    o=bpy.data.objects.new(name,data);bpy.context.scene.collection.objects.link(o);o.data.materials.append(mat)
    return o

def camera(s,location,target,width,name='Camera'):
    d=bpy.data.cameras.new(name);c=bpy.data.objects.new(name,d);s.collection.objects.link(c)
    c.location=location;c.rotation_euler=(Vector(target)-c.location).to_track_quat('-Z','Y').to_euler()
    d.type='ORTHO';d.ortho_scale=width;d.sensor_fit='HORIZONTAL';d.clip_start=.01;d.clip_end=120
    s.camera=c;return c

def area(name,location,target,power,color,size):
    d=bpy.data.lights.new(name,'AREA');d.energy=power;d.color=rgb(color);d.shape='DISK';d.size=size
    o=bpy.data.objects.new(name,d);bpy.context.scene.collection.objects.link(o)
    o.location=location;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()

def verify_rgb_png(path,width,height):
    with Path(path).open('rb') as f:header=f.read(29)
    assert header[:16]==b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR',path
    w,h,bits,color=struct.unpack('>IIBB',header[16:26])
    assert (w,h,bits,color)==(width,height,8,2),(path,w,h,bits,color)

def render(s,path,width,height,fmt='PNG'):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    s.render.resolution_x=width;s.render.resolution_y=height;s.render.resolution_percentage=100
    s.render.image_settings.file_format=fmt
    s.render.image_settings.color_mode='RGB'
    if fmt=='WEBP':s.render.image_settings.quality=95
    s.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)
    if fmt=='PNG':verify_rgb_png(path,width,height)

def window_light_mat():
    m=emit('Glowing dusk behind the glass','edac54',2.30);t=m.node_tree;n=t.nodes;l=t.links
    tex=n.new('ShaderNodeTexCoord');s=n.new('ShaderNodeSeparateXYZ');l.new(tex.outputs['Generated'],s.inputs[0])
    a=n.new('ShaderNodeValToRGB');a.color_ramp.interpolation='EASE'
    for k,c in enumerate(['893a33','83505f']):
        a.color_ramp.elements[k].color=rgba(c)
    for pos,c in [(.14,'c85d32'),(.28,'ffc96e'),(.48,'ffb858'),(.73,'ca783d'),(.89,'a45b40')]:a.color_ramp.elements.new(pos).color=rgba(c)
    l.new(s.outputs['Z'],a.inputs[0])
    noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=2.8;noise.inputs['Detail'].default_value=2.1;noise.inputs['Roughness'].default_value=.48
    l.new(tex.outputs['Generated'],noise.inputs['Vector'])
    tint=n.new('ShaderNodeMixRGB');tint.blend_type='MULTIPLY';tint.inputs[0].default_value=.32
    l.new(a.outputs['Color'],tint.inputs[1]);l.new(noise.outputs['Fac'],tint.inputs[2])
    l.new(tint.outputs[0],n.get('Emission').inputs['Color'])
    return m

def wallpaper_grain():
    return matte('Midnight blue plaster','202932',.87)

def steam(name,coordinates,width,base_y):
    m=bpy.data.materials.new(name+' • golden haze');m.use_nodes=True
    t=m.node_tree;n=t.nodes;l=t.links;n.clear()
    transparent=n.new('ShaderNodeBsdfTransparent')
    e=n.new('ShaderNodeEmission');e.inputs['Color'].default_value=rgba('ffe4b2');e.inputs['Strength'].default_value=.56
    att=n.new('ShaderNodeVertexColor');att.layer_name='Density'
    blend=n.new('ShaderNodeMixShader')
    l.new(att.outputs['Color'],blend.inputs[0]);l.new(transparent.outputs[0],blend.inputs[1]);l.new(e.outputs[0],blend.inputs[2])
    o=n.new('ShaderNodeOutputMaterial');l.new(blend.outputs[0],o.inputs['Surface'])
    verts=[];faces=[];alphas=[]
    for i,(x,z) in enumerate(coordinates):
        t=i/(len(coordinates)-1);swell=width*(.23+.77*math.sin(math.pi*t)**.77)
        for j in range(7):
            a=j/3-1;verts.append((x+swell*a,base_y+.04*t,z+.007*a*math.sin(9*t)))
            alphas.append(.38*max(0.,1-a*a)**2*(math.sin(math.pi*t)**1.17))
    for i in range(len(coordinates)-1):
        for j in range(6):
            k=i*7+j;faces.append((k,k+1,k+8,k+7))
    o=mesh(name,verts,faces,m)
    attr=o.data.color_attributes.new(name='Density',type='FLOAT_COLOR',domain='POINT')
    for item,a in zip(attr.data,alphas):item.color=(a,a,a,1)

def room_renders(root,draft,samples,selection):
    s=setup('Тихо вдома / Evening window')
    s.render.engine='CYCLES';s.cycles.samples=samples;s.cycles.use_denoising=False
    s.cycles.max_bounces=6;s.cycles.diffuse_bounces=4;s.cycles.glossy_bounces=3;s.cycles.transparent_max_bounces=6
    s.render.image_settings.compression=70
    s.world=bpy.data.worlds.new('A quiet blue evening');s.world.use_nodes=True
    g=s.world.node_tree.nodes.get('Background');g.inputs[0].default_value=rgba('607994');g.inputs[1].default_value=.34
    wall=wallpaper_grain();tex_noise(wall,('252d32','323942'),7,bump=.06,stretch=(1,1,1))
    w_dark=matte('Inset oak shadow','4b352a',.58);tex_noise(w_dark,('3b2621','684236'),5,bump=.06,stretch=(.18,7,10))
    w_mid=matte('Honey walnut molding','9b5b39',.49);tex_noise(w_mid,('704426','ae6a45'),5,bump=.04,stretch=(.18,6,6))
    w_top=matte('Cinnamon thin bevel','b88557',.50)
    div=matte('Caramel cross profile','764729',.52)
    box('Hand-plastered blue wall',(0,.36,1.55),(18,.27,20),wall,.0)
    # The window is inset as a stack of carved sashes with a sheltered glow.
    center=1.67
    box('Outer shadow reveal',(0,.186,center),(1.60,.14,1.73),w_dark,.070)
    box('Walnut outer sash',(0,.085,center),(1.48,.20,1.60),w_mid,.057)
    box('Same dusk sky, four panes',(0,-.089,center),(1.249,.032,1.357),window_light_mat(),.028)
    def frame(name,y,w,h,t,height,wood,bev):
        box(name+' / Left',(-w/2+t/2,y,center),(t,height,h),wood,bev)
        box(name+' / Right',(w/2-t/2,y,center),(t,height,h),wood,bev)
        box(name+' / Head',(0,y,center+h/2-t/2),(w-2*t+.025,height,t),wood,bev)
        box(name+' / Sill',(0,y,center-h/2+t/2),(w-2*t+.025,height,t),wood,bev)
    frame('Dark inner recess',-.091,1.374,1.468,.067,.144,w_dark,.016)
    frame('Chamfered honey trim',-.154,1.422,1.525,.067,.116,w_mid,.019)
    frame('Inset light-catching ridge',-.208,1.367,1.470,.024,.022,w_top,.007)
    # A true four-pane read survives visual blur and icon downsampling.
    box('Vertical mullion',(0,-.155,center),(.071,.110,1.413),div,.017)
    box('Horizontal mullion',(0,-.164,center-.026),(1.283,.115,.072),div,.017)
    box('Mullion edge glint',(0,-.214,center-.028),(1.254,.014,.017),w_top,.0048)
    box('Vertical edge glint',(-.018,-.217,center),(.015,.014,1.365),w_top,.0046)
    # Broad soft evening hills: geometric silhouettes behind the mullions.
    hill=emit('Distant dusk silhouette','af632f',1.14);hill2=emit('Distant closer ridge','97532e',1.03)
    for index,(points,mat) in enumerate([
     ([(-.622,1.025),(-.49,1.095),(-.33,1.147),(-.21,1.126),(-.061,1.158),(.08,1.147),(.21,1.106),(.35,1.168),(.49,1.198),(.622,1.176)],hill),
     ([(-.622,1.038),(-.44,1.098),(-.28,1.091),(-.08,1.044),(.07,1.037),(.19,1.058),(.30,1.071),(.43,1.092),(.622,1.083)],hill2)
    ]):
        pts=[(-.622,-.107-index*.006,.999),(.622,-.107-index*.006,.999)]
        pts.extend([(x,-.107-index*.006,z) for x,z in reversed(points)])
        mesh('Dusk land layers '+str(index),pts,[tuple(range(len(pts)))],mat)
    room_wood=matte('Oiled walnut sill top','7d4930',.41);tex_noise(room_wood,('63412e','92613f'),3.4,.15,.035,(.23,9.5,13))
    panel=matte('Blue charcoal table apron','283335',.72);tex_noise(panel,('1b2728','324041'),4,.12,.04,(.4,8,7))
    veneer=matte('Coppery wood edge','76442d',.56)
    box('Floating window sill',(0,-.139,.912),(1.63,.37,.075),w_mid,.026)
    box('Oiled walnut tea ledge',(0,-.67,.506),(7.7,1.37,.13),room_wood,.053)
    box('Warm wood roundover',(0,-1.353,.494),(7.8,.095,.113),veneer,.025)
    box('Quiet foreground below the ledge',(0,-1.284,-.63),(8.2,.19,2.18),panel,.042)
    ceramic=matte('Ivory hand-glazed porcelain','f6dab1',.33)
    rim_mat=matte('Warm ivory lip','ffedcd',.285)
    teal=matte('Petrol green drip glaze','376e66',.35);tex_noise(teal,('2a514d','497c6d'),3.4,.22,0,(1,1,2))
    terra=matte('Warm clay foot','927260',.48)
    tea=matte('Amber black tea','4e2411',.18)
    saucer=matte('Warm brass saucer glaze','b78d56',.40)
    saucer2=matte('Stoneware dish glazing','e6c997',.34)
    x,y,z=.277,-.755,.579
    lathe('Low stoneware saucer',(x,y,z),[
      (.0,.001,0),(.159,.001,0),(.232,.003,0),(.300,.010,0),(.345,.023,0),(.352,.036,0),(.343,.047,1),
      (.325,.046,1),(.29,.033,1),(.213,.024,1),(.153,.015,1),(.019,.011,1),(.0001,.011,1)], [saucer,saucer2])
    z+=.013
    lathe('Ivory and petrol tea cup',(x,y,z),[
      (0,.001,2),(.102,.001,2),(.137,.004,2),(.154,.015,1),(.166,.031,1),(.177,.058,1),(.188,.111,1),
      (.194,.145,0),(.197,.181,0),(.199,.243,0),(.202,.282,0),(.201,.296,0),(.198,.302,3),(.191,.305,3),
      (.184,.299,0),(.183,.290,0),(.181,.267,0),(.180,.220,0),(.174,.150,0),(.160,.089,0),(.142,.044,0),(.105,.032,0),(.0001,.031,0)],[ceramic,teal,terra,rim_mat])
    handle=[(x+.173,y+.014,z+.254),(x+.245,y+.016,z+.256),(x+.289,y+.020,z+.214),
           (x+.288,y+.019,z+.169),(x+.259,y+.017,z+.124),(x+.210,y+.012,z+.102),(x+.174,y+.009,z+.097)]
    curve3('Open ivoried handle',handle,.024,ceramic,[.82,1.,1.,.96,.89,.82,.8])
    lathe('Glossy hot tea surface',(x,y,z),[(0,.260,0),(.152,.260,0),(.172,.260,0),(.179,.263,0)], [tea])
    steam('Slow tea vapor',[ (x-.019+.056*math.sin(2.45*math.pi*t)*(.3+.70*t)-.040*t,z+.288+t*.67) for t in (i/39 for i in range(40)) ],.027,y-.020)
    steam('Small rising wisp',[ (x+.039+.031*math.sin(2.2*math.pi*t+.43)-.056*t,z+.295+t*.49) for t in (i/31 for i in range(32)) ],.016,y-.006)
    # Warm light from the window and a cool trace of evening on the outside.
    area('Soft amber window bounce',(0,-.105,1.54),(.24,-.80,.70),37,'f7b76c',1.20)
    area('Broad indoor key',(-2.2,-2.7,4.2),(.15,-.47,1.20),113,'ffdeb0',3.2)
    area('Cool soft corners',(1.95,-1.05,3.8),(0,.22,1.69),87,'a5b9ef',3.3)
    area('Dim warm bounce',(-.75,-1.30,1.15),(.20,-.41,.63),9,'ffd696',1.49)
    s.use_nodes=True;t=s.node_tree;t.nodes.clear()
    rl=t.nodes.new('CompositorNodeRLayers');gl=t.nodes.new('CompositorNodeGlare');gl.glare_type='FOG_GLOW';gl.quality='HIGH';gl.threshold=1.1;gl.size=8
    # Remove subpixel Cycles noise without any outside retouching or stock
    # filters; gently protect the bright frame, mug rim and steam edges.
    yf=t.nodes.new('CompositorNodeBilateralblur');yf.iterations=2;yf.sigma_space=2.8;yf.sigma_color=.095
    out=t.nodes.new('CompositorNodeComposite')
    t.links.new(rl.outputs['Image'],yf.inputs['Image']);t.links.new(rl.outputs['Image'],yf.inputs['Determinator'])
    t.links.new(yf.outputs['Image'],gl.inputs['Image']);t.links.new(gl.outputs['Image'],out.inputs['Image'])
    c=camera(s,(.38,-7.42,3.0),(0,-.27,1.48),2.71,'Icon / 60 pt safe silhouette')
    icon=root/'public/icon-1024.png'
    if draft:icon=draft/'icon-draft.png'
    if selection in ('all','icon'):
        render(s,icon,512 if draft else 1024,512 if draft else 1024)
    if selection in ('all','launch'):
        yf.iterations=3;yf.sigma_space=3.4;yf.sigma_color=.115
        s.camera=camera(s,(.39,-7.77,3.08),(0,-.30,1.46),3.12,'Launch / quiet full bleed')
        if draft:
            render(s,draft/'launch-draft.png',390,844)
        else:
            render(s,root/'public/splash/iphone-13.png',1170,2532)
            render(s,root/'public/splash/iphone-se.png',750,1334)
            render(s,root/'public/splash/iphone-se-1.png',640,1136)
    return icon

def resize_icons(root):
    s=bpy.context.scene
    s.view_settings.view_transform='Standard'
    s.use_nodes=False
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGB';s.render.image_settings.color_depth='8'
    for size,path in [(512,'icon-512.png'),(192,'icon-192.png'),(180,'apple-touch-icon.png')]:
        im=bpy.data.images.load(str(root/'public/icon-1024.png'),check_existing=False)
        im.scale(size,size)
        target=root/'public'/path
        im.save_render(str(target),scene=s)
        verify_rgb_png(target,size,size)
        bpy.data.images.remove(im)

def rounded(name,x,y,w,h,r,z,material):
    pts=[];corners=[(w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)]
    for dx,dy,k in corners:
        for i in range(17):
            a=math.radians(k+90*i/16)
            pts.append((dx+r*math.cos(a),dy+r*math.sin(a),0))
    o=mesh(name,pts,[tuple(range(len(pts)))],material);o.location=(x,y,z)
    return o

def disc(name,x,y,r,z,m):
    points=[(x+r*math.cos(math.tau*i/64),y+r*math.sin(math.tau*i/64),z) for i in range(64)]
    return mesh(name,points,[tuple(range(64))],m)

def stroke(name,xy,z,m,width=.055,poly=False):
    return curve3(name,[(x,y,z) for x,y in xy],width,m,line=poly)

def simple_polygon(name,xy,z,m):
    return mesh(name,[(x,y,z) for x,y in xy],[tuple(range(len(xy)))],m)

def font_text(name,body,x,y,depth,size,m,font,align='CENTER'):
    d=bpy.data.curves.new(name,'FONT');d.body=body;d.font=font;d.align_x=align;d.align_y='CENTER'
    d.size=size;d.space_character=1.02;d.resolution_u=6
    o=bpy.data.objects.new(name,d);o.location=(x,y,depth);bpy.context.scene.collection.objects.link(o);o.data.materials.append(m)
    return o

def mesh_gradient(name,bottom,top):
    m=emit(name,bottom);t=m.node_tree;n=t.nodes;l=t.links
    tex=n.new('ShaderNodeTexCoord');s=n.new('ShaderNodeSeparateXYZ');l.new(tex.outputs['Generated'],s.inputs[0])
    cmap=n.new('ShaderNodeValToRGB');cmap.color_ramp.interpolation='EASE'
    cmap.color_ramp.elements[0].color=rgba(bottom);cmap.color_ramp.elements[1].color=rgba(top)
    l.new(s.outputs['Y'],cmap.inputs[0]);l.new(cmap.outputs['Color'],n.get('Emission').inputs['Color'])
    return m

def paper_mat():
    m=mesh_gradient('Evening home-screen wallpaper','102935','302738');t=m.node_tree;n=t.nodes;l=t.links
    tex=n.new('ShaderNodeTexCoord');source=n.get('Emission')
    current=source.inputs['Color'].links[0].from_socket
    for at,c,reach in [((.16,.75,0),'946950',.68),((.69,.2,0),'12445a',.84),((.86,.52,0),'8d5366',.50)]:
        dis=n.new('ShaderNodeVectorMath');dis.operation='DISTANCE';dis.inputs[1].default_value=at;l.new(tex.outputs['Generated'],dis.inputs[0])
        ease=n.new('ShaderNodeMapRange');ease.clamp=True;ease.interpolation_type='SMOOTHERSTEP'
        l.new(dis.outputs['Value'],ease.inputs['Value'])
        ease.inputs['From Min'].default_value=.06;ease.inputs['From Max'].default_value=reach
        ease.inputs['To Min'].default_value=.68;ease.inputs['To Max'].default_value=0.
        mx=n.new('ShaderNodeMixRGB');l.new(ease.outputs[0],mx.inputs[0]);l.new(current,mx.inputs[1]);mx.inputs[2].default_value=rgba(c)
        current=mx.outputs[0]
    l.new(current,source.inputs['Color'])
    return m

def icon_image(path):
    m=emit('Released Тихо вдома icon','ffffff');t=m.node_tree;n=t.nodes;l=t.links
    coord=n.new('ShaderNodeTexCoord')
    im=n.new('ShaderNodeTexImage');im.image=bpy.data.images.load(str(path));im.interpolation='Cubic'
    l.new(coord.outputs['Generated'],im.inputs['Vector']);l.new(im.outputs['Color'],n.get('Emission').inputs['Color'])
    return m

def home_grid(root,icon,draft,samples):
    s=setup('Тихо вдома / Home-grid review')
    s.render.engine='CYCLES';s.cycles.samples=max(12,samples//2);s.cycles.use_denoising=False;s.cycles.max_bounces=2
    s.view_settings.view_transform='Standard'
    s.world=bpy.data.worlds.new('UI backdrop')
    camera(s,(0,0,20),(0,0,0),11.70)
    rounded('Original gradient wallpaper',0,0,11.73,25.35,0,0,paper_mat())
    white=emit('iOS white text','f9f8f6');softer=emit('Muted launcher glyph','efebdf')
    blue=emit('Ocean ink','345e89');gray=emit('Quiet graphite','3c454c')
    dark=emit('Dark lens','131b29')
    yellow=emit('Warm note hue','f4c252')
    red=emit('Calendar red','d75a56');mint=emit('Map mint','6ed29e')
    accent=emit('Skyline blue','62b8de')
    font_paths=[Path('/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'),Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')]
    regular=next((bpy.data.fonts.load(str(f)) for f in font_paths if f.exists()),None)
    if regular is None:raise FileNotFoundError('Install Noto Sans or DejaVu Sans for the Cyrillic review grid')
    shadow=emit('Small text grounding','252b35')
    font_text('System time','21:41',-4.11,11.96,.29,.446,white,regular)
    for i,ht in enumerate((.11,.16,.22,.28)):
        rounded('Cell signal',3.31+i*.107,11.96+(ht-.28)*.5,.075,ht,.025,.32,white)
    for r in (.19,.136,.080):
        stroke('Wi-Fi wave',[(3.91+r*math.sin(a),11.91+r*math.cos(a)) for a in ((-1.10+2.2*i/20) for i in range(21))],.32,white,.022,True)
    rounded('Battery white frame',4.49,11.96,.50,.268,.067,.32,white)
    rounded('Battery fill color',4.49,11.96,.431,.197,.038,.34,gray)
    rounded('Battery charge',4.46,11.96,.365,.155,.029,.35,white)
    rounded('Battery terminal',4.767,11.96,.039,.096,.014,.32,white)
    # Generic surrounding tiles, individually authored as vector geometry in Blender.
    # No Apple glyphs or app assets copied into the review.
    icons=[
      ('Камера','47566e','8b98a5','camera'),('Календар','f6edda','ffffff','calendar'),
      ('Погода','546d9f','62bbeb','weather'),('Фото','7f759d','c1b6d6','photo'),
      ('Нотатки','cf7536','edcd77','notes'),('Тихо вдома','000000','ffffff','app'),
      ('Музика','7b4268','d18ca0','music'),('Огляд','3b5f80','81a4bb','compass'),
      ('Книги','964d46','dc9b70','book'),('Час','2c2d3e','515475','clock'),
      ('Увага','385e68','7baaac','ring'),('Карти','4f846b','ace4ad','map'),
      ('Файли','426f96','82a9cc','folder'),('Подкасти','654d80','a98dc8','podcast'),
      ('Рахунок','3d495b','647185','calc'),('Нагадування','b88f83','e3bdb3','list'),
    ]
    art=icon_image(icon)
    def xy(x,y,pts):return [(x+a,y+b) for a,b in pts]
    def glyph(kind,x,y):
        z=.17
        if kind=='camera':
            rounded(kind+' body',x,y-.05,1.08,.738,.14,z,white);rounded(kind+' rise',x-.09,y+.35,.36,.15,.06,z,white)
            disc(kind+' lens surround',x+.019,y-.05,.278,z+.01,gray);disc(kind+' glass',x+.019,y-.05,.189,z+.02,blue)
            disc(kind+' catchlight',x+.102,y+.028,.056,z+.03,accent)
        elif kind=='calendar':
            rounded(kind+' leaf',x,y,1.24,1.20,.15,z,white);rounded(kind+' header',x,y+.471,1.24,.28,.13,z+.02,red)
            font_text('Date','16',x,y-.09,z+.02,.64,gray,regular)
        elif kind=='weather':
            disc(kind+' sun',x+.19,y+.161,.333,z,yellow)
            rounded(kind+' cloud',x-.087,y-.203,.99,.415,.205,z+.016,white)
            disc(kind+' cloud arc',x-.23,y-.055,.244,z+.023,white);disc(kind+' cloud lower',x+.086,y-.133,.208,z+.023,white)
        elif kind=='photo':
            rounded(kind+' card',x,y,1.23,.99,.11,z,white)
            disc(kind+' sun',x+.245,y+.199,.117,z+.01,yellow)
            simple_polygon(kind+' peaks',xy(x,y,[(-.56,-.39),(-.56,-.21),(-.26,.15),(.03,-.138),(.19,.012),(.57,-.27),(.57,-.39)]),z+.016,blue)
        elif kind in ('notes','list'):
            rounded(kind+' paper',x,y,1.04,1.23,.126,z,white)
            rounded(kind+' header',x,y+.502,1.04,.234,.09,z+.021,yellow if kind=='notes' else red)
            for i,span in enumerate((.63,.65,.51)):
                rounded(kind+' line',x+.06,y+.159-i*.219,span,.049,.022,z+.027,gray)
            if kind=='list':
                for i in range(3):disc(kind+' bullet',x-.336,y+.159-i*.219,.055,z+.031,accent)
        elif kind=='music':
            stroke('Eighth note stems',xy(x,y,[(-.289,-.226),(-.289,.35),(.364,.497),(.364,-.074)]),z,white,.071,True)
            disc('Left note',x-.427,y-.26,.147,z+.01,white);disc('Right note',x+.226,y-.11,.147,z+.01,white)
        elif kind in ('compass','clock','ring'):
            stroke('Dial',[(x+.53*math.cos(i*math.tau/72),y+.53*math.sin(i*math.tau/72)) for i in range(73)],z,white,.032,True)
            if kind=='compass':
                simple_polygon('Compass north point',xy(x,y,[(-.295,-.302),(.116,-.081),(.31,.36),(-.105,.075)]),z+.03,white)
                disc('Compass pin',x,y,.054,z+.041,red)
            elif kind=='ring':
                for i,col in enumerate((white,accent,yellow)):
                    rad=.43-i*.12
                    stroke('Focus orbit '+str(i),[(x+rad*math.cos(.335+i*.21+k*math.tau*.82/48),y+rad*math.sin(.335+i*.21+k*math.tau*.82/48)) for k in range(49)],z+.025+i*.004,col,.038,True)
            else:
                for i in range(12):
                    c=math.tau*i/12
                    disc('Tick',x+.456*math.cos(c),y+.456*math.sin(c),.027,z+.02,white)
                stroke('Hands',xy(x,y,[(-.233,.19),(0,0),(.106,.333)]),z+.025,white,.043,True)
                disc('Center',x,y,.062,z+.028,yellow)
        elif kind=='book':
            simple_polygon('Book left',xy(x,y,[(-.539,-.403),(-.539,.434),(-.272,.486),(-.031,.368),(-.031,-.369),(-.264,-.263)]),z,white)
            simple_polygon('Book right',xy(x,y,[(.539,-.403),(.539,.434),(.272,.486),(.031,.368),(.031,-.369),(.264,-.263)]),z,white)
        elif kind=='map':
            rounded('Foldout road chart',x,y,1.20,1.14,.135,z,white)
            stroke('Waterway',xy(x,y,[(-.303,-.443),(-.301,-.18),(-.03,.024),(.02,.191),(-.174,.428)]),z+.01,accent,.106)
            stroke('Route',xy(x,y,[(-.435,.29),(-.21,.097),(.057,.039),(.178,-.121),(.379,-.386)]),z+.035,mint,.055)
            disc('Pin',x+.124,y+.126,.118,z+.050,red)
        elif kind=='folder':
            rounded('Folder tab',x-.239,y+.224,.583,.295,.085,z+.00,white)
            rounded('Folder flap',x,y-.11,1.18,.73,.11,z+.03,softer)
            rounded('Folder lip accent',x,y+.05,1.12,.077,.03,z+.04,accent)
        elif kind=='podcast':
            for rad in (.49,.334):
                stroke('Broadcast wave',[(x+rad*math.sin(i*math.tau*.86/48-2.7),y+.078+rad*math.cos(i*math.tau*.86/48-2.7)) for i in range(49)],z,white,.036,True)
            disc('Mic level',x,y+.115,.111,z+.015,white)
            rounded('Listener mark',x,y-.181,.218,.476,.108,z+.02,white)
        elif kind=='calc':
            rounded('Calculator outline',x,y,.89,1.23,.123,z,white)
            rounded('Display',x,y+.356,.69,.269,.048,z+.01,gray)
            for col in range(3):
                for row in range(3):disc('Calculator button',x+(col-1)*.208,y+.081-row*.20,.065,z+.027,blue if col==2 else gray)
        elif kind=='chat':
            rounded('Bubble',x,y+.050,1.04,.773,.268,z,white)
            simple_polygon('Bubble corner',xy(x,y,[(-.33,-.26),(-.41,-.49),(-.07,-.287)]),z+.01,white)
        elif kind=='call':
            stroke('Handset',xy(x,y,[(-.378,.361),(-.376,.057),(-.175,-.213),(.107,-.374),(.361,-.382)]),z,white,.122)
        elif kind=='browser':
            disc('Web view',x,y,.595,z,white);disc('Web view inset',x,y,.497,z+.016,blue)
            simple_polygon('Web nav arrow',xy(x,y,[(-.323,-.310),(-.105,.082),(.348,.351),(.116,-.077)]),z+.031,white)
    for i,(name,low,high,kind) in enumerate(icons):
        x=[-4.14,-1.38,1.38,4.14][i%4];y=[8.99,5.84,2.69,-.46][i//4]
        m=art if kind=='app' else mesh_gradient(name+' color tile',low,high)
        rounded(name,x,y,1.80,1.80,.409,.10,m)
        if kind!='app':glyph(kind,x,y)
        font_text('Name shadow '+name,name,x,y-1.175,.17,.351,shadow,regular)
        font_text('Name '+name,name,x,y-1.145,.2,.351,white,regular)
    for i in range(3):disc('Home page mark',-.29+i*.29,-6.84,.069,.17,white if i==0 else gray)
    rounded('Frosted dock',0,-9.62,10.76,2.74,.79,.07,mesh_gradient('Translucent dock tint','5a7281','74838d'))
    for i,(n,lo,hi,kind) in enumerate([
      ('Телефон','3a9465','65b98c','call'),('Навігація','547186','7bacc9','browser'),
      ('Розмова','37a27c','75c5a1','chat'),('Камера','485c70','8091a6','camera')
    ]):
        x=[-3.99,-1.33,1.33,3.99][i];y=-9.61
        rounded(n,x,y,1.80,1.80,.409,.10,mesh_gradient(n+' dock tile',lo,hi));glyph(kind,x,y)
    rounded('Home indicator',0,-12.17,3.28,.092,.046,.13,white)
    target=draft/'ios-home-draft.webp' if draft else root/'status/review/app-art/ios-home-grid.webp'
    render(s,target,390 if draft else 1170,844 if draft else 2532,'WEBP')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',default='.')
    parser.add_argument('--draft')
    parser.add_argument('--samples',type=int)
    parser.add_argument('--only',choices=('all','icon','launch','grid'),default='all')
    argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    arg=parser.parse_args(argv)
    root=Path(arg.root).resolve()
    draft=Path(arg.draft).resolve() if arg.draft else None
    samples=arg.samples or (12 if draft else 48)
    if arg.only!='grid':
        icon=room_renders(root,draft,samples,arg.only)
    else:
        icon=draft/'icon-draft.png' if draft else root/'public/icon-1024.png'
    if arg.only in ('all','icon') and not draft:resize_icons(root)
    if arg.only in ('all','grid'):home_grid(root,icon,draft,samples)

if __name__=='__main__':main()
