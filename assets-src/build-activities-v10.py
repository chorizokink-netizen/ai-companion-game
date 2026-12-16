"""Original Blender-authored, texture-light props, CC0-1.0.
blender -b -t 3 --python assets-src/build-activities-v10.py -- public/models/activities
X right, -Y avatar forward, Z up here; exported glTF is X right, +Z forward, Y up.
Movable assets have their geometric grip at the named root's local origin.
"""
import math
import random
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from interaction_props import mat, mesh, lathe, lengthwise, combine

rng=random.Random(310)

def pivot(name,parent=None,loc=(0,0,0)):
    o=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(o)
    o.parent=parent
    o.location=loc
    return o

def attach(parent,*objects):
    for o in objects:o.parent=parent
    return parent

def box(name,dimensions,location,material,bevel=.004):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location)
    o=bpy.context.object;o.name=name;o.dimensions=dimensions
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.data.materials.append(material)
    if bevel:
        m=o.modifiers.new('Rounded manufacture edges','BEVEL');m.width=bevel;m.segments=2
        bpy.ops.object.modifier_apply(modifier=m.name)
        for f in o.data.polygons:f.use_smooth=True
        m=o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
        bpy.ops.object.modifier_apply(modifier=m.name)
    return o

def lump(name,location,radius,material,subdiv=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1, location=location)
    o=bpy.context.object;o.name=name;o.scale=radius
    o.data.materials.append(material)
    for f in o.data.polygons:f.use_smooth=True
    return o

def rolled_handle(name,sx,material):
    v=[];f=[];U=16;S=8
    for i in range(U):
        a=math.tau*i/U
        for j in range(S):
            b=math.tau*j/S
            v.append((sx*(.117+(.035+.006*math.cos(b))*math.cos(a)),(.032+.006*math.cos(b))*math.sin(a),.093+.007*math.sin(b)))
    for i in range(U):
        for j in range(S):
            a=i*S+j;b=i*S+(j+1)%S;c=((i+1)%U)*S
            f.append((a,b,c+(j+1)%S,c+j) if sx>0 else (b,a,c+j,c+(j+1)%S))
    return mesh(name,v,f,[material])

def steam_layer():
    image=bpy.data.images.new('Activity cook steam dissolve',48,48,alpha=True)
    pix=[]
    for y in range(48):
        h=y/47
        for x in range(48):
            u=x/47
            d=(u-.5-.11*math.sin(5.8*h+1.6))/(.17+.12*h)
            a=.21*(math.sin(math.pi*h)**1.35)*math.exp(-3.1*d*d)
            a*=.75+.25*math.sin(x*.71+y*.82)**2
            pix+= (1,1,1,a)
    image.pixels= pix; image.pack()
    sm=mat('Soft cooking steam',(.90,.94,1),.98)
    sm.diffuse_color=(1,1,1,.20);sm.surface_render_method='DITHERED'
    ns=sm.node_tree.nodes;pr=ns.get('Principled BSDF')
    tex=ns.new('ShaderNodeTexImage');tex.image=image
    sm.node_tree.links.new(tex.outputs['Color'],pr.inputs['Base Color'])
    sm.node_tree.links.new(tex.outputs['Alpha'],pr.inputs['Alpha'])
    pr.inputs['Emission Color'].default_value=(.82,.88,.92,1)
    pr.inputs['Emission Strength'].default_value=.38
    return sm

def steam(pot):
    center=pivot('SteamRoot',pot,(0,0,.115))
    haze=steam_layer()
    for i in range(4):
        layer=pivot('SteamCurl'+str(i+1),center)
        for j in range(2):
            a=(j*math.pi/2)+i*.55
            v=[(x*math.cos(a),x*math.sin(a),z) for x,z in [(-.066,0),(.066,0),(.066,.196),(-.066,.196)]]
            p=mesh('Steam card',v,[(0,1,2,3)],[haze]);p.parent=layer
            uv=p.data.uv_layers.new()
            for k,xy in enumerate([(0,0),(1,0),(1,1),(0,1)]):uv.data[k].uv=xy
        for frame in range(1,73,3):
            t=((frame-1)/72+i*.25)%1
            q=max(.002,math.sin(math.pi*t)**.65)
            layer.location=(.024*math.sin(t*5+i*2)+.048*math.cos(i*1.98),.04*math.sin(i*1.98)-.028*t,.24*t)
            layer.scale=(q*(.53+.67*t),q*(.53+.67*t),q)
            for p in ['location','scale']:layer.keyframe_insert(p,frame=frame,group='CookSteam')
        # Duplicate the exact opening keys at the end for a seamless loop.
        layer.location=(.024*math.sin(i*.25*5+i*2)+.048*math.cos(i*1.98),.04*math.sin(i*1.98)-.028*i*.25,.24*i*.25)
        q=max(.002,math.sin(math.pi*i*.25)**.65)
        layer.scale=(q*(.53+.67*i*.25),q*(.53+.67*i*.25),q)
        for p in ['location','scale']:layer.keyframe_insert(p,frame=73,group='CookSteam')
        a=layer.animation_data.action;a.name='SteamCurl_motion_'+str(i+1)
        tr=layer.animation_data.nla_tracks.new();tr.name='CookSteam';tr.strips.new(a.name,1,a)
        layer.animation_data.action=None
    return center

def cooking():
    oak=mat('End-grain maple',(.49,.285,.128),.81)
    edge=mat('Maple growth rings',(.31,.177,.079),.86)
    steel=mat('Brushed kitchen steel',(.57,.60,.63),.28,.78)
    rim=mat('Steel cutting bevel',(.74,.77,.79),.23,.88)
    dark=mat('Smoked walnut',(.052,.031,.023),.60)
    potMat=mat('Deep green enamel',(.042,.23,.175),.35)
    inside=mat('Enamel interior cream',(.63,.655,.53),.36)
    soup=mat('Tomato broth',(.56,.155,.040),.43)
    carrot=mat('Carrot peel',(.76,.24,.046),.79)
    flesh=mat('Carrot heart',(1,.41,.074),.74)
    leaf=mat('Fresh tops',(.11,.34,.058),.88)
    bell=mat('Bell pepper red',(.51,.053,.020),.51)
    board=pivot('CookBoard')
    attach(board,box('Maple chopping board',(.306,.272,.017),(0,0,.0085),oak,.009))
    grain=[]
    for i,(x,w) in enumerate([(-.114,.0022),(-.072,.0011),(-.013,.0022),(.045,.0011),(.104,.002)]):
        grain.append(box('Maple join', (w,.245,.0002),(x,0,.01704),edge,0))
    attach(board,combine('Maple edge-grain lines',grain))
    raw=pivot('CookCarrotWhole',board,(.002,.015,.037))
    chopped=pivot('CookCarrotSlices',board,(.002,.015,.037))
    c=lengthwise('Whole carrot',[(-.086,.003,.003,0,0),(-.065,.008,.008,0,0),(-.025,.011,.011,0,0),(.032,.016,.016,0,0),(.062,.020,.020,0,0),(.073,.018,.018,0,0),(.076,.015,.015,0,0)],[carrot],14)
    c.rotation_euler.z=math.pi/2
    attach(raw,c)
    attach(raw,lump('Carrot stalk',(-.080,0,.003),(.019,.007,.006),leaf))
    coins=[]
    for i in range(7):
        radius=.010+.0014*i
        o=lathe('Carrot coin',[(radius*.86,0),(radius,.0013),(radius,.008),(radius*.94,.0094),(radius*.20,.0099)],[carrot,flesh],[0,0,0,1],rings=12)
        o.rotation_euler=(math.pi/2+i*.041,-.10,.82+i*.08)
        o.location=((i-3)*.016,-.024+(.012 if i%2 else 0),-.004)
        coins.append(o)
    attach(chopped,combine('Carrot roundels',coins))
    garnish=[lump('Pepper flank',(.084+math.cos(a)*.016,-.080+math.sin(a)*.016,.040),(.022,.025,.023),bell)
      for a in [0,math.tau/3,math.tau*2/3]]
    garnish.append(lump('Pepper stalk',(.084,-.080,.064),(.008,.010,.008),leaf))
    attach(board,combine('Bell pepper',garnish))
    pot=pivot('CookPot')
    attach(pot,lathe('Open enamel cooking pot',[(.085,0),(.10,.003),(.109,.015),(.110,.101),
        (.110,.111),(.112,.114),(.110,.117),(.106,.117),(.104,.109),(.104,.020),(.098,.014),(.003,.014)],
        [potMat,inside,steel],[0,0,0,0,2,2,2,2,1,1,1],rings=42))
    attach(pot,lathe('Simmering tomato broth',[(.103,.079),(.102,.083),(.009,.083)],[soup],rings=34))
    attach(pot,combine('Twin stainless loop handles',[rolled_handle('Loop',s,steel) for s in [-1,1]]))
    steam(pot)
    knife=pivot('CookKnife')
    attach(knife,lengthwise('Riveted, oiled walnut knife grip',[(-.060,.003,.003,0,0),(-.057,.011,.011,0,0),
        (-.045,.012,.013,0,0),(.031,.011,.011,0,0),(.046,.009,.011,0,0)],[dark],14))
    # A thin, beveled metal silhouette. Blender +Y points from grip to tip.
    contour=[(.040,.012),(.131,.012),(.207,.006),(.226,-.005),(.197,-.020),(.141,-.031),(.047,-.034)]
    bladeVerts=[(side*dx,y,z) for side in (-1,1) for y,z in contour for dx in [.00042 if z<-.01 else .00135]]
    n=len(contour);bladeFaces=[tuple(reversed(range(n))),tuple(range(n,n*2))]
    bladeFaces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    bpy.context.view_layer.update()
    blade=mesh('Rounded vegetable knife blade',bladeVerts,bladeFaces,[steel,rim],[0,0,0,0,1,1,1,1,0])
    attach(knife,blade)
    rivets=[]
    for q in (-.036,.010,.031):
        rivets.extend(lump('Knife pin',(side*.0117,q,0),(.0011,.0026,.0026),steel,1) for side in [-1,1])
    attach(knife,combine('Steel knife handle rivets',rivets))
    spoon=pivot('CookSpoon')
    attach(spoon,lengthwise('Oiled beech stirring spoon',[(-.059,.002,.003,0,0),(-.055,.007,.005,0,0),
        (-.018,.007,.005,0,0),(.025,.006,.005,0,0),(.085,.006,.004,-.003,0),(.140,.007,.006,-.007,0),
        (.164,.017,.007,-.009,0),(.196,.025,.009,-.010,0),(.22,.020,.007,-.006,0),(.235,.001,.002,.001,0)],[oak],20))

def movie():
    red=mat('Bowl ash glaze – oxblood',(.28,.044,.035),.33)
    rim=mat('Satin iron-red glaze',(.50,.152,.108),.34)
    white=mat('Pale mottle glaze',(.70,.589,.441),.35)
    bark=mat('Stoneware foot ring',(.28,.161,.116),.83)
    popcorn=[mat(n,c,.86) for n,c in [
       ('White popped corn',(.98,.853,.625)),('Toasted popcorn',(.83,.590,.291)),
       ('Butter yellow',(.99,.702,.258)),('Roasted popcorn heart',(.53,.273,.075))]]
    bowl=pivot('MovieBowl')
    attach(bowl,lathe('Hand-thrown popcorn bowl',[(.052,0),(.068,.003),(.071,.007),(.071,.011),
        (.080,.018),(.097,.032),(.111,.051),(.120,.072),(.122,.084),(.121,.087),(.116,.088),
        (.113,.086),(.113,.078),(.106,.054),(.086,.033),(.061,.022),(.006,.021)],
        [red,rim,white,bark],[3,3,3,0,0,0,0,0,1,1,2,2,2,2,2,2],center=(.126,0,-.083), rings=48))
    # Batch small irregular expanded kernels into one object per material.
    batches=[[] for _ in popcorn]
    for i in range(63):
        rad=.108*math.sqrt((i+.5)/63)
        theta=i*2.399963+rng.uniform(-.24,.24)
        x,y=.126+rad*math.cos(theta),rad*math.sin(theta)
        z=-.009+.027*(1-(rad/.111)**1.3)+rng.uniform(-.005,.014)
        r=rng.uniform(.0045,.0085)
        primary=rng.choices(range(len(batches)),[60,19,17,4],k=1)[0]
        tri=2 if i%7 else 3
        for k in range(tri):
            a=theta+k*2.28
            batches[primary].append(lump('Popped lobe',(x+r*math.cos(a),y+r*math.sin(a),z+r*k*.45),
                (r*rng.uniform(.88,1.30),r*rng.uniform(.88,1.30),r*rng.uniform(.80,1.30)),popcorn[primary],1))
    attach(bowl,*[combine('Scattered popped kernels '+str(i),items) for i,items in enumerate(batches) if items])
    fabric=[mat(n,c,.97) for n,c in [
        ('Blanket main ochre wool',(.32,.147,.072)),('Rust warp checks',(.25,.095,.040)),
        ('Cream weft yarn',(.55,.348,.175)),('Pale check crosses',(.46,.228,.102)),
        ('Wool selvedge',(.205,.069,.032)),('Blanket fringe ecru',(.54,.329,.15))]]
    blanket=pivot('MovieBlanket')
    verts=[];faces=[];slots=[]
    nu,nv=31,33
    # Actor-local fitted drape with knee crowns, gravity folds, and hanging hem.
    for j in range(nv):
        v=j/(nv-1)
        for i in range(nu):
            u=i/(nu-1);s=u*2-1
            x=s*(.231+.038*math.sin(math.pi*v)+.014*v)+.009*math.sin(5.2*v+u*5)
            y=-.147-v*.400-.012*v*v*math.cos(3.2*s)
            knee=.029*math.exp(-((v-.47)/.48)**2)*math.exp(-((abs(x)-.104)/.082)**2)
            drop=.122*(max(0.,(v-.82)/.18)**1.30)
            z=.597-.064*v+knee-drop-.055*abs(s)**7+.005*math.cos(23*u+4*v)+(.007+.009*v)*math.sin(40*u+3.1*v)
            verts.append((x,y,z))
    for j in range(nv-1):
        for i in range(nu-1):
            k=j*nu+i;faces.append((k,k+nu,k+nu+1,k+1))
            idx=int(i%7 in (1,2))+2*int(j%9 in (3,4))
            if i in (0,nu-2) or j in (0,nv-2):idx=4
            slots.append(idx)
    drape=mesh('Woven checked wool lap blanket',verts,faces,fabric,slots)
    grain=drape.modifiers.new('Wool fabric thickness','SOLIDIFY');grain.thickness=.0035
    attach(blanket,drape)
    strands=[]
    for i in range(27):
        p=Vector(verts[(nv-1)*nu+int(i*(nu-1)/26)])
        for k in range(3):
            start=p+Vector((.0028*(k-1),0,0));end=start+Vector((rng.uniform(-.004,.004),-.006,-rng.uniform(.013,.029)))
            strands.extend([start+Vector((-.00085,0,0)),start+Vector((.00085,0,0)),
                            end+Vector((.00085,0,0)),end+Vector((-.00085,0,0))])
    f=[tuple(range(i,i+4)) for i in range(0,len(strands),4)]
    attach(blanket,mesh('Hand-knotted blanket selvedge fringe',strands,f,[fabric[5]]))

def game():
    oak=mat('Oiled walnut chess case',(.203,.095,.044),.47)
    edge=mat('Maple inlaid border',(.60,.417,.235),.52)
    light=mat('Maple squares',(.64,.458,.27),.53)
    dark=mat('Smoked oak squares',(.19,.084,.040),.51)
    honey=mat('Ivory maple chess men',(.75,.566,.354),.37)
    ebony=mat('Ebonized chess men',(.047,.088,.090),.43)
    brass=mat('Brass hinge',(.63,.39,.117),.30,.68)
    board=pivot('GameBoard')
    attach(board,box('Walnut folding board',(.416,.416,.017),(0,0,.0085),oak,.009))
    attach(board,box('Inlaid border',(.385,.385,.003),(0,0,.017),edge,.001))
    sq=.044
    for which,matl in enumerate((light,dark)):
        squares=[box('Chess square',(sq,sq,.002),((i-3.5)*sq,(j-3.5)*sq,.020),matl,0)
            for i in range(8) for j in range(8) if (i+j)%2==which]
        attach(board,combine('Timber squares '+str(which),squares))
    hardware=[box('Inset brass hinge',(.011,.026,.008),(x,0,.009),brass,.001) for x in (-.208,.208)]
    attach(board,combine('Brass chess case hinges',hardware))
    archetypes={
        'pawn':[(.014,0),(.015,.002),(.015,.008),(.012,.012),(.007,.021),(.005,.024),
                (.009,.027),(.006,.030),(.008,.032),(.008,.037),(.005,.042),(.001,.044)],
        'rook':[(.016,0),(.017,.002),(.016,.009),(.012,.013),(.010,.033),(.015,.036),(.015,.046),(.010,.046),(.010,.040)],
        'bishop':[(.014,0),(.016,.004),(.015,.010),(.009,.013),(.005,.029),(.009,.035),(.006,.039),(.009,.043),
                  (.008,.048),(.004,.056),(.001,.058)],
        'queen':[(.017,0),(.018,.004),(.017,.009),(.010,.014),(.006,.034),(.011,.040),(.013,.054),
                 (.008,.059),(.009,.062),(.006,.064),(.001,.065)]
    }
    placed=[
         (0,1,'rook'),(1,1,'pawn'),(2,1,'pawn'),(0,0,'bishop'),(4,1,'pawn'),(7,0,'rook'),
         (7,6,'rook'),(6,5,'pawn'),(5,6,'pawn'),(4,7,'queen'),(3,5,'pawn'),(0,7,'rook'),(1,6,'bishop'),
         (6,3,'pawn'),(2,3,'bishop')]
    # Rows 0 and 1 are near the seated avatar with the room-space root facing forward.
    for which,matl in enumerate((honey,ebony)):
        pieces=[]
        for n,(i,j,typ) in enumerate(placed):
            if (n<6)!=(which==0):continue
            ro=lathe('Turned '+typ,archetypes[typ],[matl],center=((i-3.5)*sq,(j-3.5)*sq,.021),rings=16)
            pieces.append(ro)
        attach(board,combine('Fixed '+('maple' if which==0 else 'ebony')+' chess men',pieces))
    pawn=pivot('GamePiece')
    attach(pawn,lathe('Movable hand-turned maple pawn',archetypes['pawn'],[honey],center=(0,0,-.024),rings=24))

def main():
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve();out.mkdir(parents=True,exist_ok=True)
    builders={'cook':cooking,'movie':movie,'game':game}
    for name in (sys.argv[sys.argv.index('--')+2:] or builders):
        build=builders[name]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        s=bpy.context.scene
        s.render.fps=24
        s.frame_start,s.frame_end=1,73
        build()
        s.frame_set(1)
        bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')),export_format='GLB',export_extras=True,
            export_animations=name=='cook',export_animation_mode='NLA_TRACKS',
            export_reset_pose_bones=True,export_anim_slide_to_zero=True,export_yup=True)
        print(name,(out/(name+'.glb')).stat().st_size)
if __name__=='__main__':main()
