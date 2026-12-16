"""Blender 4.3: three original CC0 room palettes, no new room geometry required.

Run: blender -b -t 3 --python assets-src/build-room-styles-v16.py -- /tmp/styles-v16
The swatch carrier is metadata/material data; never render it inside the room.
Plants also ships one optional separately named greenery root. Original room
UV0, UV1 lightmap and all furniture/actor collision geometry stay unchanged.
"""
import math
import sys
import random
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from interaction_props import lathe,mesh

# Base colors are sRGB design swatches. Wood/light/dark values intentionally
# retain tonal separation after the shipped room's baked diffuse lighting.
PALETTES={
    'scandinavian':{
        'Wall':('F0E3CA','lime',.94),'Floor0':('CFA777','birch',.81),
        'Floor1':('D5B287','birch',.81),'Floor2':('D9B88F','birch',.81),'Floor3':('C6A379','birch',.81),
        'Sofa':('C9B89A','textile',.94),'Curtain':('F0E5D2','textile',.98),
        'Wood':('D8B88F','birch',.80),'Trim':('DCC8AA',None,.84),
        'Rug':('ECE1C5','textile',.98),'Accent':('84947D',None,.92),
        'Cabinet':('839288',None,.82),'Quartz':('F3E9D7','stone',.70),'Tile':('EEDFCA',None,.72),
        'Leaf':('6E8957',None,.86),'Pot':('BD8461',None,.77),
        'Cinema':('A4957B',None,.99),'CinemaWelt':('8E816D',None,.99),
        'TeaChair':('ADA992',None,.97),'Metal':('B39876',None,.67),
    },
    'modern':{
        'Wall':('484D59','stone',.95),'Floor0':('525256','ash',.80),
        'Floor1':('5D5859','ash',.80),'Floor2':('5B5452','ash',.80),'Floor3':('4A494F','ash',.80),
        'Sofa':('5B6275','textile',.93),'Curtain':('818591','textile',.99),
        'Wood':('645346','ash',.78),'Trim':('525765',None,.82),
        'Rug':('A8A4A7','textile',.98),'Accent':('596F81',None,.87),
        'Cabinet':('586174',None,.78),'Quartz':('BDBCC3','stone',.59),'Tile':('7A818C',None,.71),
        'Leaf':('5C6E67',None,.90),'Pot':('656371',None,.66),
        'Cinema':('454D65',None,.99),'CinemaWelt':('3A4157',None,.99),
        'TeaChair':('61667C',None,.97),'Metal':('ADB3C3',None,.48),
    },
    'plants':{
        'Wall':('C1C29A','lime',.95),'Floor0':('AE835C','oak',.81),
        'Floor1':('C09768','oak',.81),'Floor2':('BC9165','oak',.81),'Floor3':('A98059','oak',.81),
        'Sofa':('71835A','textile',.94),'Curtain':('DAC497','textile',.98),
        'Wood':('BC946A','oak',.79),'Trim':('C6AD81',None,.82),
        'Rug':('D1CAA6','textile',.97),'Accent':('B87555',None,.93),
        'Cabinet':('7A895E',None,.79),'Quartz':('E0C8A3','stone',.69),'Tile':('C7BB99',None,.73),
        'Leaf':('548346',None,.89),'Pot':('B5684C',None,.76),
        'Cinema':('667851',None,.99),'CinemaWelt':('576A44',None,.99),
        'TeaChair':('73815B',None,.97),'Metal':('B29459',None,.63),
    },
}
PATTERNS={}

def linear_rgb(h):
    x=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return [v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4 for v in x]

def pattern(which,n):
    y,x=np.mgrid[0:n,0:n]/n
    pi=2*np.pi
    w=lambda f:np.cos(pi*f)
    if which in ('birch','ash','oak'):
        variant={'birch':(.11,.050,15),'ash':(.175,.073,22),'oak':(.16,.091,14)}[which]
        broad,fine,count=variant
        warped=y+.032*np.sin(pi*x)+.016*np.sin(pi*(3*x+2*y))
        grain=1+broad*.48*w(warped*4)+fine*w(count*warped+.10*w(3*x))
        pores=np.maximum(0,(w(count*warped+.088*w(4*x))+.20)/1.20)**8
        detail=.023*w(y*42+.093*w(x*7))
        return grain-.13*pores+detail
    if which=='textile':
        warp=w(x*41+.21*w(y*9));weft=w(y*35+.18*w(x*8))
        return 1+.040*warp+.040*weft+.057*warp*weft+.022*w(3*x-5*y)
    if which=='lime':
        return 1+.026*w(x*3-y*2)+.028*w(5*x+3*y)+.017*w(14*x-17*y)+.013*w(x*31+y*19)
    return 1+.027*w(5*x-3*y)+.018*w(7*x+y)+.029*w(4*x+11*y)+.009*w(x*31+y*38)

def tile(name,hexcolor,which):
    # The wall/sofa palettes intentionally work on the original metres-based
    # repeat UV; colors and seam/grain frequencies remain stable at mip levels.
    n=112 if which in ('birch','ash','oak','textile') else 80
    key=(which,n)
    g=PATTERNS.get(key)
    if g is None:g=PATTERNS[key]=pattern(which,n)
    rgb=np.array(linear_rgb(hexcolor))[None,None,:]*g[:,:,None]
    rgba=np.dstack((rgb,np.ones((n,n)))).clip(0,1).astype('float32')
    rgba[:,:,:3]=np.where(rgba[:,:,:3]<.0031308,rgba[:,:,:3]*12.92,1.055*rgba[:,:,:3]**(1/2.4)-.055)
    im=bpy.data.images.new(name,width=n,height=n,alpha=False)
    im.pixels.foreach_set(rgba.ravel());im.pack()
    return im

def material(name,color,which,rough):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*linear_rgb(color),1.)
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=m.diffuse_color
    p.inputs['Roughness'].default_value=rough
    # Matte upholstery, distinct from screen reflections on animated skin.
    p.inputs['Specular IOR Level'].default_value=.19 if 'Metal' in name else .028 if 'Cinema' in name else .08
    if which:
        n=m.node_tree.nodes.new('ShaderNodeTexImage');n.image=tile(name+' texture',color,which)
        n.extension='REPEAT';n.interpolation='Linear'
        m.node_tree.links.new(n.outputs['Color'],p.inputs['Base Color'])
    return m

def palette(theme):
    return {role:material('Style_'+role,*definition) for role,definition in PALETTES[theme].items()}

def swatch(theme,materials):
    vertices=[];faces=[]
    for j in range(len(materials)):
        vertices.extend([(j*.03,0,0),(j*.03+.018,0,0),(j*.03,.018,0)])
        faces.append((j*3,j*3+1,j*3+2))
    carrier=mesh('StyleSwatches',vertices,faces,list(materials.values()),list(range(len(materials))))
    carrier['paletteID']=theme
    carrier['renderInRoom']=False
    uv=carrier.data.uv_layers.new(name='BaseUV')
    for f in carrier.data.polygons:
        for i,k in enumerate(f.loop_indices):uv.data[k].uv=((0,0),(1,0),(0,1))[i]
    return carrier

def pot_leaf(root,m):
    rng=random.Random(761)
    leaves=[];faces=[];slots=[]
    pots=[(.178,2.788,1.976),(2.927,2.792,1.976)]
    dark=material('Deep pilea foliage','#365E35'.strip('#'),None,.84)
    chart=material('New pale pothos foliage','80A75D',None,.86)
    earth=material('Pothos potting soil','483522',None,1.)
    for k,(x,y,z) in enumerate(pots):
        color=m['Pot'] if k==0 else m['Cabinet']
        pot=lathe('Wheeled shade planter',[(.042,0),(.051,.008),(.066,.110),(.068,.119),(.067,.126),
              (.058,.126),(.056,.118),(.042,.035),(.004,.033)],[color],center=(x,y,z),rings=22)
        dirt=lathe('Planter soil',[(.057,.111),(.056,.112),(.004,.112)],[earth],center=(x,y,z),rings=18)
        pot.parent=dirt.parent=root
        stem_verts=[];stem_faces=[]
        for stem in range(5):
            angle=(stem*.95+k*.83)+.1
            tips=[]
            for j in range(7):
                t=j/6
                xx=x+math.cos(angle)*(.021+t*.16)
                yy=y+math.sin(angle)*(.022+t*.11)-t*.088
                zz=z+.112+.139*math.sin(math.pi*t*.82) - max(0,t-.65)**2*(2.45 if stem in [1,3] else .80)
                tips.append(Vector((xx,yy,zz)))
            for side,p in enumerate(tips):
                a=(tips[min(side+1,6)]-tips[max(side-1,0)]).normalized()
                u=a.cross(Vector((0,0,1))).normalized()*.002
                v=u.cross(a).normalized()*.002
                off=len(stem_verts)
                stem_verts.extend([tuple(p+u),tuple(p+v),tuple(p-u),tuple(p-v)])
                if side:
                    for side_index in range(4):
                        s=(side_index+1)%4;stem_faces.append((off-4+side_index,off-4+s,off+s,off+side_index))
                if side<2:continue
                tip=p+Vector((.075*math.cos(angle+side*2.15),.066*math.sin(angle+side*2.15),rng.uniform(-.041,.039)))
                wide=(tip-p).cross(Vector((0,0,1))).normalized()*rng.uniform(.021,.036)
                mid=p.lerp(tip,.53)
                i=len(leaves)
                leaves.extend([tuple(p),tuple(p.lerp(tip,.30)+wide*.86),tuple(mid+wide),tuple(p.lerp(tip,.78)+wide*.56),
                    tuple(tip),tuple(p.lerp(tip,.78)-wide*.56),tuple(mid-wide),tuple(p.lerp(tip,.30)-wide*.86),
                    tuple(mid+Vector((0,0,.008)))])
                idx=rng.choices([0,1,2],(6,4,2))[0]
                for a in range(8):faces.append((i+a,i+(a+1)%8,i+8));slots.append(idx)
        ss=mesh('Botanical stems',stem_verts,stem_faces,[dark]);ss.parent=root
    vv=mesh('Botanical houseplant leaves',leaves,faces,[m['Leaf'],dark,chart],slots);vv.parent=root

def main():
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve();out.mkdir(parents=True,exist_ok=True)
    for theme in PALETTES:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        materials=palette(theme)
        swatch(theme,materials)
        if theme=='plants':
            root=bpy.data.objects.new('StylePlantDecor',None);bpy.context.collection.objects.link(root)
            pot_leaf(root,materials)
        bpy.ops.export_scene.gltf(filepath=str(out/f'{theme}.glb'),export_format='GLB',export_animations=False,
            export_yup=True,export_extras=True)
        print(theme,(out/f'{theme}.glb').stat().st_size,flush=True)

if __name__=='__main__':main()
