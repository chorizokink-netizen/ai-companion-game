"""Original manually parameterized Blender 4.x environment; no external assets."""
import bpy, math, mathutils, random, numpy as np, os, sys, json, glob
from pathlib import Path
from mathutils import Vector
from math import sin, cos, pi
home=Path(__file__).resolve().parents[1]
OUT=home/'public/models'
REVIEW=home/'status/review/assets'
ASSET=home/'assets-src'
for d in (OUT,REVIEW,ASSET): d.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
random.seed(26)
GROUP={}
UV_SCALE={}
def tolin(c): return [(p/12.92 if p<.04045 else ((p+.055)/1.055)**2.4) for p in c]
def pigment(h):
    if isinstance(h,str): return tolin(tuple(int(h[i:i+2],16)/255 for i in (0,2,4)))
    return h
def mat(n,c,r=.6,m=0,tex=None,emit=0):
    M=bpy.data.materials.new(n); M.use_nodes=True
    p=M.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*pigment(c),1)
    p.inputs['Roughness'].default_value=r; p.inputs['Metallic'].default_value=m
    if emit: p.inputs['Emission Color'].default_value=(*pigment(c),1);p.inputs['Emission Strength'].default_value=emit
    M.diffuse_color=(*pigment(c),1)
    if tex:
        i=M.node_tree.nodes.new('ShaderNodeTexImage');i.image=tex
        M.node_tree.links.new(i.outputs['Color'],p.inputs['Base Color'])
    return M
rng=np.random.default_rng(116)
def image(n,col,kind,size=384):
    Y,X=np.mgrid[0:size,0:size]/size
    f=rng.normal(0,1,(size,size))
    if kind=='wood':
        offset=.20*np.sin(2*pi*(X+0.14*np.sin(2*pi*Y)))+.18*np.sin(2*pi*(2*X+Y))
        stripe=2*pi*(10*Y+offset)
        narrow=np.maximum(0,(np.cos(stripe+.13*np.sin(2*pi*3*X))+.5)/1.5)**8
        pores=.022*np.cos(2*pi*154*Y+.32*np.cos(2*pi*20*X))+f*.007
        g=1+.09*np.cos(2*pi*Y)+.07*np.sin(stripe)-.11*narrow+pores
    elif kind=='fabric':
        w=2*pi*64
        g=1+.035*np.sin(X*w)+.035*np.cos(Y*w)+.04*np.sin(X*w)*np.cos(Y*w)+f*.023
    else:
        g=1+.014*np.sin(2*pi*(X+Y))+.021*np.cos(2*pi*(X*2-Y*4))+f*.016
    rgb=np.array(pigment(col))[None,None,:]*g[:,:,None]
    rgba=np.dstack((rgb,np.ones_like(X))).clip(0,1).astype('float32')
    im=bpy.data.images.new(n,width=size,height=size,alpha=False)
    # The byte buffer takes sRGB channel values; explicitly encode our linear design values.
    rgba[:,:,:3]=np.where(rgba[:,:,:3]<.0031308,rgba[:,:,:3]*12.92,1.055*rgba[:,:,:3]**(1/2.4)-.055)
    im.pixels.foreach_set(rgba.ravel());im.pack()
    return im
oak=mat('Oak • open grain','A4744F',.64,tex=image('Oak open grain','B38662','wood',512))
whiteoak=mat('Pale ash • open grain','C39B74',.53,tex=image('Pale ash open grain','CEA680','wood',512))
wall=mat('Travertine limewash','D4C0A2',.95,tex=image('Travertine limewash','DCCAAD','wall'))
linen=mat('Woven rust upholstery','AA6241',.84,tex=image('Woven rust upholstery','A96345','fabric'))
bone=mat('Oat bouclé','D8CAA9',.83,tex=image('Oat boucle','D8CAA9','fabric'))
cloth=mat('Natural cotton runner','DBCFB6',.9,tex=image('Natural cotton runner','DBCFB6','fabric'))
blue=mat('Indigo cotton','40597D',.86,tex=image('Indigo cotton','40597D','fabric'))
sage=mat('Cobalt slate cabinetry','344B55',.53)
navy=mat('Deep blue accent','2D3F57',.67)
slate=mat('Slate trim','343A38',.65)
cream=mat('Warm painted timber','DFD1B4',.55)
stone=mat('Honed ivory quartz','DECAB0',.47)
metal=mat('Satin bronze','A77A48',.42,.78)
steel=mat('Brushed stove steel','778382',.41,.7)
black=mat('Blackened steel','222628',.4,.51)
glassblack=mat('Off • television glass','17212A',.28,.25)
terra=mat('Iron oxide earthenware','9E5238',.52)
clay=mat('Matte sand ceramic','CCB18E',.51)
mugblue=mat('Glazed ceramic blue','386C80',.28)
coffee=mat('Tea','6B3824',.23)
oliveA=mat('Olive silk','6C7841',.57)
oliveB=mat('Olive leaf shade','3F5639',.61)
oliveC=mat('Leaf warm green','81914F',.65)
bookm=[mat('Book spine '+str(i),c,.82) for i,c in enumerate(('825B49','6A7E72','CE9D6C','BDAB84','B5BBB0','566C8C','E2D6B6'))]
paper=mat('Book paper','DED6BA',.93)
rust=mat('Madras lines','98674F',.85)
land=[mat('Landscape '+str(i),c,1) for i,c in enumerate(('B9C9C8','D1A777','81958C','4B6F69','6C8A7B','E3CAA3','C9AA73'))]
floor_m=[oak,mat('Oak · honey board','A87D59',.59,tex=image('Oak honey','AF8060','wood',384)),mat('Oak · toasted board','96714F',.62,tex=image('Oak toasted','A97755','wood',384)),mat('Oak · alder board','B28960',.62,tex=image('Oak alder','BD936F','wood',384))]
T=Vector((0,0,1))
def flag(o,g,m,smooth=False):
    GROUP.setdefault(g,[]).append(o); o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons:p.use_smooth=True
    return o
def cube(g,n,p,d,m,r=0,rz=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p);o=bpy.context.object;o.name=n;o.dimensions=d
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.z=rz
    if r:
        mod=o.modifiers.new('Soft manufactured edge','BEVEL');mod.width=r;mod.segments=1 if r<.004 else (2 if r<.015 else 3)
        mod=o.modifiers.new('Weighted normals','WEIGHTED_NORMAL');mod.keep_sharp=True
    return flag(o,g,m)
def uvobj(g,n,p,d,m,rz=0,seg=20,rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=rings,radius=1,location=p);o=bpy.context.object;o.name=n;o.scale=d;o.rotation_euler.z=rz
    return flag(o,g,m,True)
def rod(g,n,a,b,r,m,seg=12,r2=None):
    a=Vector(a);b=Vector(b);v=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=seg,radius1=r,radius2=r if r2 is None else r2,depth=v.length,location=(a+b)/2)
    o=bpy.context.object;o.name=n;o.rotation_euler=v.to_track_quat('Z','Y').to_euler()
    return flag(o,g,m,True)
def lathe(g,n,p,prof,m,seg=32):
    v=[(a*cos(j*2*pi/seg),a*sin(j*2*pi/seg),z) for a,z in prof for j in range(seg)]
    f=[(s*seg+j,s*seg+(j+1)%seg,(s+1)*seg+(j+1)%seg,(s+1)*seg+j) for s in range(len(prof)-1) for j in range(seg)]
    f += [tuple(reversed(range(seg))),tuple(range((len(prof)-1)*seg,len(prof)*seg))]
    mesh=bpy.data.meshes.new(n);mesh.from_pydata(v,[],f);mesh.update()
    o=bpy.data.objects.new(n,mesh);S.collection.objects.link(o);o.location=p
    return flag(o,g,m,True)
def tube(g,n,points,r,m,sides=8):
    v=[]
    for j,p in enumerate(points):
        P=Vector(p);d=Vector(points[min(j+1,len(points)-1)])-Vector(points[max(j-1,0)])
        q=d.to_track_quat('Z','Y')
        v.extend(P+q@Vector((r*cos(k*2*pi/sides),r*sin(k*2*pi/sides),0)) for k in range(sides))
    f=[(j*sides+k,j*sides+(k+1)%sides,(j+1)*sides+(k+1)%sides,(j+1)*sides+k) for j in range(len(points)-1) for k in range(sides)]
    f.extend((tuple(reversed(range(sides))),tuple(range((len(points)-1)*sides,len(points)*sides))))
    me=bpy.data.meshes.new(n);me.from_pydata(v,[],f);me.update();o=bpy.data.objects.new(n,me);S.collection.objects.link(o)
    return flag(o,g,m,True)
def leaf(g,n,a,b,width,m):
    a,b=Vector(a),Vector(b); mid=a.lerp(b,.55); off=(b-a).cross(Vector((0,0,1)))
    if off.length<1e-4:off=Vector((1,0,0))
    off.normalize();off*=width
    coords=[a,a.lerp(b,.29)+off*.72,mid+off,a.lerp(b,.81)+off*.49,b,a.lerp(b,.81)-off*.49,mid-off,a.lerp(b,.29)-off*.72,mid+Vector((0,0,width*.26))]
    vs=[tuple(p) for p in coords];fs=[(i,(i+1)%8,8) for i in range(8)]
    me=bpy.data.meshes.new(n);me.from_pydata(vs,[],fs);me.update();o=bpy.data.objects.new(n,me);S.collection.objects.link(o)
    return flag(o,g,m,True)
# Architecture, front and left cut away deliberately for play cameras.
g='Architecture'
cube(g,'Diorama stone slab',(0,0,-.165),(7.16,6.12,.31),slate,.045)
for j in range(26):
    y=-2.95+j*.234
    offset=(j%3)*.51
    xs=[-3.49]+[x for x in [-3.34+offset+i*1.52 for i in range(5)] if -3.35<x<3.36]+[3.49]
    for k,(a,b) in enumerate(zip(xs[:-1],xs[1:])):
        o=cube(g,'Staggered white-oak plank',((a+b)/2,y,-.012),(b-a-.006,.228,.029),random.choice(floor_m))
        o['plank']=True
cube(g,'North limewash wall',(0,3.015,1.39),(7.10,.134,2.80),wall,.008)
for a,b in [(-3.,-.53),(1.60,3.04)]:
    cube(g,'Window side pier',(3.495,(a+b)/2,1.39),(.132,b-a,2.8),wall,.008)
for a,b in [(0,.86),(2.31,2.80)]:
    cube(g,'Window masonry return',(3.495,.535,(a+b)/2),(.132,2.13,b-a),wall,.008)
for y,L in [(0,6.98)]:
    cube(g,'Oak north skirting',(0,2.925,.067),(L,.075,.132),whiteoak,.006)
cube(g,'Oak east skirting',(3.406,0,.066),(.077,5.97,.132),whiteoak,.006)
cube(g,'Diorama front brass rebate',(0,-3.060,-.148),(7.02,.013,.012),metal)
cube(g,'Diorama left brass rebate',(-3.584,0,-.148),(.013,6.01,.012),metal)
# Window, curtains and sill.
g='Window'
for z in (.86,2.32): cube(g,'Cream casing head/sill',(3.46,.535,z),(.23,2.23,.083),cream,.009)
for y in (-.54,1.61,.535): cube(g,'Cream sash stile',(3.45,y,1.586),(.19,.064,1.46),cream,.009)
cube(g,'Horizontal meeting rail',(3.446,.535,1.59),(.166,2.10,.052),cream,.005)
cube(g,'Window ledge',(3.312,.535,.823),(.41,2.25,.072),whiteoak,.012)
rod(g,'Brass curtain rail',(3.275,-.70,2.48),(3.275,1.78,2.48),.019,metal,12)
for side,center in [(-1,-.595),(1,1.642)]:
    vs=[];fs=[];NX,NZ=18,15
    for j in range(NZ):
        t=j/(NZ-1)
        for i in range(NX):
            u=i/(NX-1);y=center+(u-.5)*(.21+.125*t)
            xx=3.275-.038*cos(u*8*pi+.48*t)-.020*sin(pi*t)
            z=2.449-t*1.69+.027*t*t*cos(u*8*pi)
            vs.append((xx,y,z))
    for j in range(NZ-1):
        for i in range(NX-1):
            k=j*NX+i;fs.append((k,k+NX,k+NX+1,k+1))
    me=bpy.data.meshes.new('Cotton curtain');me.from_pydata(vs,[],fs);me.update()
    o=bpy.data.objects.new('Pleated cotton curtain',me);S.collection.objects.link(o);flag(o,g,bone,True)
    sd=o.modifiers.new('Curtain thickness','SOLIDIFY');sd.thickness=.003
# Living room: sofa components use an authored local basis.
def sofa_loc(x,y,z):return (-2.60+y,-.84-x,z)
g='Sofa'
def sofa(n,pos,dim,m,r):return cube(g,n,sofa_loc(*pos),dim,m,r,-pi/2)
sofa('Upholstered plinth',(0,0,.205),(2.43,.93,.25),linen,.080)
sofa('Soft shell back',(0,-.36,.562),(2.40,.26,.68),linen,.105)
for x in (-1.13,1.13):
    sofa('Rolled rectangular arm',(x,-.01,.465),(.255,.87,.46),linen,.098)
for x in (-.694,0,.694):
    sofa('Box seat cushion',(x,.13,.380),(.682,.69,.122),linen,.052)
    ob=sofa('Loosely filled back cushion',(x,-.229,.635),(.682,.204,.405),linen,.069);ob.rotation_euler.y=-.12
for x in (-1.01,1.01):
    for y in (-.34,.34):
        a=sofa_loc(x,y,.032);b=sofa_loc(x,y,.135);rod(g,'Tapered ash foot',a,b,.038,whiteoak,12,.052)
def pillow(g,n,p,d,m,ang=0):
    # Sewn box pillow: a superellipsoid with an inset seam and a gentle asymmetry.
    U,V=20,14; verts=[]; faces=[]; R=mathutils.Matrix.Rotation(ang,3,'Z')
    def sg(a,z):return math.copysign(abs(a)**z,a)
    for j in range(V+1):
        t=-pi/2+j*pi/V
        for i in range(U):
            q=i*2*pi/U; v=Vector((d[0]*sg(cos(t),.66)*sg(cos(q),.58),d[1]*sg(cos(t),.52)*sg(sin(q),.72),d[2]*sg(sin(t),.72)))
            v.z+=.013*sin(q)*cos(t)
            verts.append(R@v+Vector(p))
    for j in range(V):
        for i in range(U):
            k=j*U+i;l=j*U+(i+1)%U
            faces.append((k,l,l+U,k+U))
    me=bpy.data.meshes.new(n);me.from_pydata(verts,[],faces);me.update();ob=bpy.data.objects.new(n,me);S.collection.objects.link(ob)
    flag(ob,g,m,True)
pillow(g,'Woven cobalt cushion',sofa_loc(.83,-.12,.603),(.115,.258,.221),blue,.13)
pillow(g,'Cream bouclé cushion',sofa_loc(-.76,-.07,.590),(.119,.255,.223),bone,-.29)
# Area rug, coffee table and media console.
g='LivingRug'
cube(g,'Woven runner',(-1.0,-.86,.014),(2.62,2.96,.024),cloth,.009)
for side in [-1,1]:
    for j in range(3):
        cube(g,'Rug dyed side stripe',(-1.0+side*(1.15+j*.034),-.86,.027),(.018,2.87,.002),rust)
    for x in np.linspace(-2.20,.20,22):
        cube(g,'Hand-knotted rug tassel',(float(x),-.86+side*1.495,.015),(.023,.107+(random.random()-.5)*.032,.006),cloth)
g='CoffeeTable'
lathe(g,'Soft-edged low travertine disc',(-.819,-.81,.374),[(.438,0),(.483,.011),(.494,.034),(.49,.062),(.471,.077)],stone,40)
for a in (pi/6,pi/6+2*pi/3,pi/6+4*pi/3):
    x,y=-.819+.304*cos(a),-.81+.304*sin(a)
    rod(g,'Tapered dark oak leg',(x,y,.028),(-.819+.263*cos(a),-.81+.263*sin(a),.38),.044,oak,12,.063)
def book(g,n,p,d,index,ang=0):
    cube(g,n,p,(d[0],d[1],d[2]),bookm[index],.007,ang)
    cube(g,'Bound signatures',(p[0],p[1],p[2]),(d[0]*.91,d[1]*1.009,d[2]*.74),paper,.002,ang)
book(g,'Coffee-table novel',(-.89,-.97,.468),(.218,.157,.028),3,.25)
book(g,'Coffee-table sketch album',(-.90,-.99,.496),(.194,.134,.021),5,-.13)
lathe(g,'Low table catchall',(-.65,-.69,.448),[(.082,0),(.114,.026),(.115,.031),(.107,.032),(.079,.012)],terra,28)
g='MediaConsole'
cube(g,'Floating ash cabinet',(3.020,-1.62,.286),(.46,2.20,.39),whiteoak,.028)
for i in range(3):
    y=-2.34+i*.72
    cube(g,'Oak tambour door',(2.787,y,.288),(.047,.69,.313),oak,.009)
    for k in range(10):
        cube(g,'Reeded face',(2.756,y-.287+k*.064,.281),(.016,.043,.285),whiteoak,.004)
    rod(g,'Console brass pull',(2.723,y-.062,.374),(2.723,y+.062,.374),.008,metal,8)
for y in (-2.49,-.76):
    for x in (2.846,3.18):rod(g,'Steel console riser',(x,y,.028),(x,y,.104),.021,black,8)
g='Television'
cube(g,'Slim television housing',(3.047,-1.62,1.017),(.054,1.711,.973),black,.025)
cube(g,'Matte display',(3.016,-1.62,1.018),(.010,1.639,.903),glassblack,.014)
for y in (-2.18,-1.06):
    rod(g,'Television stand',(2.936,y,.488),(3.04,y, .576),.014,black,10)
    rod(g,'Television stand',(3.152,y,.488),(3.04,y, .576),.014,black,10)
# Quiet blue kitchen, with walnut shelving and ceramics.
g='KitchenCabinetry'
X0,X1=-.10,3.23
cube(g,'Cabinet concealed toe kick',(1.57,2.677,.063),(3.31,.53,.126),slate,.006)
cube(g,'Cabinets carcass',(1.57,2.679,.452),(3.31,.59,.664),sage,.017)
for i,x in enumerate((.192,.735,1.28,1.83,2.38,2.93)):
    if i==4:
        cube(g,'Black oven face',(x,2.367,.451),(.508,.054,.609),black,.012)
        cube(g,'Oven glass',(x,2.334,.397),(.441,.014,.366),glassblack,.016)
        rod(g,'Oven handle',(x-.182,2.301,.628),(x+.182,2.301,.628),.016,steel,14)
        for xo in (-.157,.112,.166):rod(g,'Steel oven dial',(x+xo,2.352,.714),(x+xo,2.315,.714),.025,steel,16)
    else:
        cube(g,'Slate Shaker cabinet door',(x,2.374,.446),(.523,.046,.635),sage,.009)
        cube(g,'Inset recessed panel',(x,2.349,.449),(.436,.013,.547),navy,.006)
        cube(g,'Flat panel panel insert',(x,2.339,.449),(.415,.013,.526),sage,.004)
        rod(g,'Pull on brass posts',(x-.133,2.302,.684),(x+.133,2.302,.684),.010,metal,10)
        for xo in (-.108,.108):rod(g,'Pull standoff',(x+xo,2.337,.684),(x+xo,2.302,.684),.008,metal,8)
# The sink is a true cavity: surrounding counter subdivided around rectangular sink.
g='Counters'
for a,b in [(-.12,.40),(1.09,3.25)]:
    cube(g,'Polished quartz counter',((a+b)/2,2.651,.845),(b-a,.647,.070),stone,.009)
for y,d in ((2.375,.097),(2.914,.103)):cube(g,'Quartz undermount web',(.745,y,.845),(.69,d,.070),stone,.009)
cube(g,'Sink bottom',(.744,2.649,.738),(.665,.454,.022),steel,.019)
for x in (.413,1.076):cube(g,'Sink welded side',(x,2.65,.789),(.023,.455,.12),steel,.009)
for y in (2.425,2.878):cube(g,'Sink welded side',(.745,y,.789),(.665,.023,.12),steel,.009)
rod(g,'Sink drain',(.743,2.65,.748),(.743,2.65,.756),.042,black,18)
tube(g,'U-bend brass tap',[(.92,2.91,.880),(.92,2.91,1.074),(.916,2.885,1.14),(.905,2.825,1.175),(.889,2.760,1.17),(.882,2.711,1.115)],.014,metal,12)
rod(g,'Tap lever',(.919,2.899,.944),(.994,2.872,.980),.01,metal,8)
g='Cooktop'
cube(g,'Induction slab',(2.378,2.635,.886),(.525,.448,.025),glassblack,.014)
for (x,y) in ((2.267,2.547),(2.486,2.744)):
    tube(g,'Ceramic induction ring',[(x+.085*cos(i*2*pi/25),y+.085*sin(i*2*pi/25),.900) for i in range(26)],.0016,steel,4)
# Backsplash with thin grout lines.
g='Backsplash'
tile=[mat('Zellige sand '+str(i),c,.43) for i,c in enumerate(('D7BF9E','DBC5A6','CEB99D','E1CAAC','DCC7AB'))]
for j in range(5):
    for i in range(26):
        cube(g,'Hand-glazed backsplash tile',(-.053+i*.124,2.932,.928+j*.103),(.120,.024,.099),random.choice(tile),.0025)
g='KitchenShelves'
for z in (1.493,1.953):
    cube(g,'Floating ash plank shelf',(1.657,2.783,z),(2.93,.302,.044),oak,.014)
    for x in (.498,2.78):cube(g,'Concealed bronze shelf bracket',(x,2.914,z-.066),(.026,.029,.142),metal,.004)
def bowl(g,p,r,m):
    return lathe(g,'Wheel-thrown bowl',p,[(r*.45,0),(r*.65,r*.11),(r*.89,r*.31),(r,r*.52),(r*.91,r*.52),(r*.81,r*.32),(r*.60,r*.16),(r*.45,r*.12)],m,24)
for i in range(3): bowl(g,(2.75,2.77,1.517+i*.046),.124,clay)
for i in range(3): bowl(g,(.54,2.74,1.52+i*.037),.096,mugblue)
for i,(x,r,z,m) in enumerate(((1.04,.082,.206,terra),(1.35,.105,.171,clay),(1.59,.094,.142,cream),(2.04,.059,.215,oliveB),(2.255,.102,.136,cream))):
    lathe(g,'Ceramic pantry canister',(x,2.78,1.98),[(r*.87,0),(r,.02),(r*.99,z-.024),(r*.94,z-.011),(r*.99,z-.008),(r*.96,z)],m,24)
    rod(g,'Pantry lid knob',(x,2.78,1.98+z),(x,2.78,1.998+z),.023,whiteoak,10)
g='Kettle'
p=(1.68,2.789,.881)
lathe(g,'Enamel stovetop kettle',p,[(.098,0),(.132,.017),(.150,.049),(.147,.098),(.126,.172),(.087,.211),(.081,.215),(.060,.217)],slate,36)
lathe(g,'Kettle lid',(p[0],p[1],p[2]+.205),[(.075,0),(.086,.015),(.073,.035),(.028,.039)],steel,28)
rod(g,'Walnut lid button',(p[0],p[1],p[2]+.240),(p[0],p[1],p[2]+.264),.029,oak,16)
tube(g,'Kettle bent spout',[(p[0]+x,p[1],p[2]+z) for x,z in ((.114,.089),(.171,.106),(.219,.161),(.249,.204),(.256,.223))],.027,slate,14)
tube(g,'Kettle bent bail',[ (p[0]-.010,p[1]+.140*cos(k*pi/16),p[2]+.130+.192*sin(k*pi/16)) for k in range(17)],.019,black,10)
g='KitchenDetails'
for i in range(2):
    o=cube(g,'Leaning cutting board',(-.015+i*.198,2.835,1.03),(.172,.033,.297),whiteoak,.022,i*.09);o.rotation_euler.x=-.19+i*.04
    rod(g,'Cutting board handle',(-.015+i*.198,2.809,1.151),(-.015+i*.198,2.798,1.228),.035,whiteoak,16)
cube(g,'Working cutting board',(2.935,2.585,.891),(.288,.344,.022),oak,.020,.11)
lathe(g,'Sage utensil crock',(3.065,2.805,.881),[(.061,0),(.074,.017),(.077,.151),(.076,.163),(.065,.164),(.059,.014)],oliveB,24)
for i in range(4):
    a=(3.043+.013*i,2.793+.011*i,.927);b=(3.007+.041*i,2.756+.025*i,1.173+i*.022)
    rod(g,'Wooden utensil',a,b,.009,oak,8);uvobj(g,'Spoon bowl',b,(.026,.009,.038),whiteoak,seg=12,rings=8)
# Dining corner and a fully modeled board game.
g='GameTable'
cx,cy=-1.87,1.944
lathe(g,'Solid ash dining top',(cx,cy,.694),[(.641,0),(.711,.012),(.731,.031),(.725,.047),(.704,.055)],whiteoak,48)
for ang in [i*pi/2+pi/4 for i in range(4)]:
    rod(g,'Splayed ash dowel',(cx+.51*cos(ang),cy+.51*sin(ang),.015),(cx+.37*cos(ang),cy+.37*sin(ang),.703),.031,oak,12,.053)
for i,y in enumerate((cy-.879,cy+.835)):
    gg='GameChairA' if not i else 'GameChairB'
    sign=(-1 if not i else 1)
    cube(gg,'Steam bent ash seat',(cx,y,.384),(.435,.396,.075),whiteoak,.055)
    cube(gg,'Seat pad oatmeal',(cx,y,.425),(.379,.343,.049),bone,.039)
    for x in (cx-.153,cx+.153):
        for yy in (y-.142,y+.142):
            rod(gg,'Chair tapered leg',(cx+(x-cx)*1.25,y+(yy-y)*1.2,.027),(x,yy,.391),.023,oak,12,.036)
        rod(gg,'Chair backrest leg',(x,y+sign*.146,.386),(x,y+sign*.231,.823),.024,whiteoak,12)
    o=cube(gg,'Curved back splat',(cx,y+sign*.217,.801),(.407,.076,.141),whiteoak,.033);o.rotation_euler.x=-.13*sign
g='BoardGame'
cube(g,'Black-walnut folding board',(cx+.04,cy,.769),(.532,.532,.035),oak,.016)
for i in range(8):
    for j in range(8):
        cube(g,'Inset checker square',(cx-.160+i*.057,cy-.200+j*.057,.790),(.057,.057,.006),clay if (i+j)%2==0 else slate)
for i,j,h,m in [(0,0,.056,cream),(2,0,.058,cream),(4,1,.045,cream),(2,3,.057,cream),(4,5,.049,black),(6,6,.053,black),(1,7,.068,black),(5,7,.055,black)]:
    lathe(g,'Turned draughts piece',(cx-.160+i*.057,cy-.200+j*.057,.795),[(.018,0),(.019,.007),(.014,.012),(.010,h*.70),(.015,h*.8),(.007,h)],m,14)
cube(g,'Board game box',(cx-.455,cy+.254,.789),(.264,.342,.085),navy,.016,.217)
cube(g,'Board game box label',(cx-.455,cy+.254,.833),(.160,.241,.006),paper,.011,.217)
for i in range(3):cube(g,'Board game box graphic rule',(cx-.48+i*.025,cy+.256,.838),(.013,.130,.003),rust,.003,.217)
# Art station: easel with painted landscape, brush jar, open palette.
g='Easel'
ex,ey=1.22,-2.253
for x,b in ((ex-.372,ex-.127),(ex+.372,ex+.127)):
    rod(g,'Splayed oak easel post',(x,ey-.098,.020),(b,ey-.036,1.881),.038,oak,10,.027)
rod(g,'Easel third leg',(ex,ey-.68,.030),(ex,ey-.022,1.726),.035,oak,10,.025)
cube(g,'Canvas ledge',(ex,ey+.011,1.085),(.886,.175,.064),whiteoak,.018)
canvas=cube(g,'Primed stretched linen',(ex,ey-.028,1.407),(.758,.065,.624),paper,.008)
def art_shape(name,g,coords,y,material):
    me=bpy.data.meshes.new(name);me.from_pydata([(x,y,z) for x,z in coords],[],[tuple(range(len(coords)))]);me.update()
    o=bpy.data.objects.new(name,me);S.collection.objects.link(o)
    return flag(o,g,material)
def landscape(g, center,w,h,y,face=1):
    x,z=center;a,b=x-w/2,x+w/2;c,d=z-h/2,z+h/2
    art_shape('Painted lake sky',g,[(a,c),(b,c),(b,d),(a,d)],y,land[0])
    Y=lambda k:y+k*.0015*face
    sun=[(x+.23*w+.080*w*cos(i*2*pi/24),z+.234*h+.095*h*sin(i*2*pi/24)) for i in range(24)]
    art_shape('Late afternoon sun',g,sun,Y(1),land[1])
    curves=[(.19,.037,.23),(.08,.069,.48),(-.045,.066,1.9),(-.166,.052,3.2),(-.285,.035,.43)]
    for i,(drop,a1,ph) in enumerate(curves):
        points=[(a,c),(b,c)]+[(a+w*k/18,z+h*(drop+a1*(sin(k*.45+ph)+.37*sin(k*.93+ph)))) for k in reversed(range(19))]
        art_shape('Hand-shaped painted ridge',g,points,Y(i+2),land[i+2])
landscape(g,(ex,1.41),.717,.579,ey+.007,1)
pal=uvobj(g,'Oval thumb palette',(ex+.486,ey+.064,1.090),(.171,.102,.019),whiteoak,seg=20,rings=8)
for i,m in enumerate([blue,oliveB,terra,navy,cream,rust]):
    a=.25+i*.55
    uvobj(g,'Oil paint dab',(ex+.486+.121*cos(a),ey+.064+.069*sin(a),1.108),(.028,.015,.008),m,seg=12,rings=7)
g='ArtistStool'
ax,ay=.292,-2.262
lathe(g,'Ash stool seat',(ax,ay,.490),[(.148,0),(.181,.008),(.193,.028),(.190,.046),(.174,.057)],oak,28)
for a in [0,2*pi/3,4*pi/3]:
    rod(g,'Painter stool leg',(ax+.15*cos(a),ay+.15*sin(a),.018),(ax+.108*cos(a),ay+.108*sin(a),.51),.019,oak,10,.028)
lathe(g,'Painter brush jar',(ax,ay,.547),[(.052,0),(.058,.021),(.051,.109),(.055,.122),(.047,.126),(.044,.018)],terra,24)
for i in range(5):
    a=(ax-.022+i*.01,ay-.003,.57);b=(ax-.051+i*.024,ay+.013*(i%3-1),.769-.014*(i%3))
    rod(g,'Paintbrush handle',a,b,.005,whiteoak,8);tube(g,'Brush ferrule and bristles',[b,(b[0]+.001,b[1],b[2]+.015),(b[0]+.002,b[1],b[2]+.028)],.008,slate,8)
# Window tea zone.
g='TeaTable'
tx,ty=2.762,.590
lathe(g,'Tea side table',(tx,ty,.684),[(.282,0),(.327,.013),(.341,.032),(.336,.049),(.324,.058)],whiteoak,40)
for a in [pi/5,pi/5+2*pi/3,pi/5+4*pi/3]:
    rod(g,'Tea table dowel',(tx+.255*cos(a),ty+.255*sin(a),.023),(tx+.19*cos(a),ty+.19*sin(a),.695),.026,oak,12,.039)
def cup(g,p,m,drink=True):
    lathe(g,'Glazed ceramic cup',p,[(.041,0),(.055,.01),(.057,.073),(.055,.082),(.050,.081),(.047,.068),(.040,.012)],m,28)
    tube(g,'Cup loop handle',[(p[0]+.049+.039*sin(i*pi/16),p[1],p[2]+.077-i*.0038) for i in range(17)],.0083,m,10)
    if drink:rod(g,'Still tea surface',(p[0],p[1],p[2]+.061),(p[0],p[1],p[2]+.062),.048,coffee,28)
lathe(g,'Tea saucer',(tx+.013,ty-.053,.741),[(.070,0),(.097,.006),(.108,.017),(.102,.023),(.068,.010)],clay,28)
cup('TeaCup',(tx+.010,ty-.053,.752),mugblue)
bowl(g,(tx-.163,ty+.130,.742),.095,clay)
# Plants with individually formed leaves.
def plant(g,p,h,R,count=20):
    x,y,z=p
    lathe(g,'Terracotta planter',p,[(R*.73,0),(R*.8,.012),(R*.98,R*.86),(R,R*.95),(R*.92,R*.95),(R*.88,R*.80)],terra,28)
    rod(g,'Potting soil',(x,y,z+R*.80),(x,y,z+R*.807),R*.91,oak,26)
    for j in range(count):
        q=j*2.399963;level=j/max(count-1,1);rad=h*(.12+.32*(1-level))*random.uniform(.64,1.05)
        end=(x+rad*cos(q),y+rad*sin(q),z+R*.77+h*(.29+level*.66))
        start=(x+.12*rad*cos(q),y+.12*rad*sin(q),z+R*.75+h*level*.61)
        mid=Vector(start).lerp(Vector(end),.50)+Vector((0,0,h*.07))
        rod(g,'Slender stem',start,mid,.004,oliveB,6,.0023)
        leaf(g,'Naturally curved leaf',mid,end,h*random.uniform(.044,.082),[oliveA,oliveB,oliveC][j%3])
plant('WindowPlant',(3.256,1.353,.864),.42,.109,18)
plant('SofaPlant',(-3.052,.842,.020),.85,.200,27)
plant('KitchenHerbs',(2.998,2.731,1.515),.23,.075,15)
# Framed artwork and a floor lamp.
g='WallDecor'
px,pz=-1.73,1.972
cube(g,'Ash frame',(px,2.916,pz),(1.15,.053,.822),oak,.015)
cube(g,'Museum mat',(px,2.879,pz),(1.08,.015,.748),paper,.010)
landscape(g,(px,pz),.891,.592,2.865,-1)
for x,z,idx in ((-2.85,1.93,2),(-2.85,1.46,3)):
    cube(g,'Small frame',(x,2.922,z),(.42,.047,.346),black,.012)
    cube(g,'Matboard',(x,2.889,z),(.390,.012,.318),paper,.004)
    art_shape('Modern framed composition',g,[(x-.13,z-.10),(x-.10,z+.111),(x+.096,z+.07),(x+.124,z-.12)],2.879,land[idx])
g='FloorLamp'
lx,ly=-3.019,-2.457
lathe(g,'Bronze lamp weighted base',(lx,ly,.010),[(.132,0),(.168,.008),(.173,.025),(.156,.046)],metal,28)
rod(g,'Thin lamp stem',(lx,ly,.040),(lx,ly,1.537),.018,metal,14)
lathe(g,'Spun cotton shade',(lx,ly,1.337),[(.261,0),(.265,.008),(.211,.377),(.199,.378),(.248,.010)],bone,36)
warm=mat('Warm frosted bulb','FFD6A0',.35,emit=1.15)
uvobj(g,'Bulb diffuser',(lx,ly,1.498),(.057,.057,.089),warm,seg=14,rings=10)
g='Pendant'
for z in (2.736,):
    rod(g,'Pendant canopy',(-1.87,1.94,z),(-1.87,1.94,z+.027),.070,metal,18)
rod(g,'Pendant cord',(-1.87,1.94,2.24),(-1.87,1.94,2.751),.008,black,8)
lathe(g,'Dining linen pendant',(-1.87,1.94,2.124),[(.242,0),(.246,.009),(.194,.121),(.052,.198),(.041,.185),(.183,.112),(.234,.007)],bone,32)
uvobj(g,'Pendant warm bulb',(-1.87,1.94,2.15),(.057,.057,.061),warm,seg=16,rings=9)
def Empty(n,pos,rz,kind):
    o=bpy.data.objects.new(n,None);S.collection.objects.link(o);o.location=pos;o.rotation_euler.z=rz;o.empty_display_type='ARROWS';o.empty_display_size=.22;o['interaction']=kind;return o
anchors=[
 ('Anchor_SofaSeat',(-2.42,-.84,.008),pi/2,'sit_sofa'),
 ('Anchor_MovieSeat',(-2.42,-1.49,.008),pi/2,'watch_movie'),
 ('Anchor_Cook',(2.37,1.998,.008),pi,'cook'),
 ('Anchor_CookSurface',(2.37,2.635,.900),pi,'hand_target'),
 ('Anchor_Paint',(1.22,-1.59,.008),0,'paint'),
 ('Anchor_PaintSurface',(1.22,-2.245,1.422),pi,'hand_target'),
 ('Anchor_BoardGame',(cx,cy-.88,.008),pi,'play_board_game'),
 ('Anchor_BoardSurface',(cx+.04,cy,.795),pi,'hand_target'),
 ('Anchor_Tea',(2.26,.590,.008),pi/2,'drink_tea'),
 ('Anchor_TeaSurface',(tx+.010,ty-.053,.752),pi/2,'hand_target'),
 ('Anchor_Spawn',(-.16,-2.01,.008),0,'spawn'),
]
for n,p,r,k in anchors:Empty(n,p,r,k)
# Consolidate into logical runtime meshes, bake deterministic box-projection UVs.
def select(objects,active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:o.select_set(True)
    bpy.context.view_layer.objects.active=active or objects[0]
def assign_uv(o,axis_lock=False):
    uv=o.data.uv_layers.get('UVMap') or o.data.uv_layers.new(name='UVMap')
    o.data.uv_layers.active=uv
    for p in o.data.polygons:
        n=p.normal; axis=max(range(3),key=lambda j:abs(n[j]))
        for li in p.loop_indices:
            v=o.data.vertices[o.data.loops[li].vertex_index].co
            if axis_lock:
                vals=(v.x*.53,v.y*3.0) if axis==2 else (v.x*.53+v.y*.53,v.z*3.0)
            elif axis==2:vals=(v.x*.96,v.y*1.6)
            elif axis==1:vals=(v.x*.96,v.z*1.6)
            else:vals=(v.y*.96,v.z*1.6)
            uv.data[li].uv=vals
objs=[]
for label,objects in GROUP.items():
    for o in objects:
        select([o])
        try:
            bpy.ops.object.convert(target='MESH')
        except RuntimeError as err:
            print('convert',o.name,str(err))
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        assign_uv(o, bool(o.get('plank')))
    select(objects);bpy.ops.object.join()
    o=bpy.context.object;o.name=label;o.data.name=label
    objs.append(o)
# UV1 shared atlas. Copy the merged UVs back to each original logical object.
vv=[];ff=[];offset_ranges=[]
for o in objs:
    vo=len(vv);fo=len(ff)
    vv.extend(tuple(v.co) for v in o.data.vertices)
    ff.extend(tuple(vo+i for i in p.vertices) for p in o.data.polygons)
    offset_ranges.append(fo)
bmesh=bpy.data.meshes.new('_BakeMerged');bmesh.from_pydata(vv,[],ff);bmesh.update()
bake=bpy.data.objects.new('_BakeMerged',bmesh);S.collection.objects.link(bake)
select([bake]);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(65),island_margin=.0022,margin_method='FRACTION',area_weight=.35,correct_aspect=False,scale_to_bounds=True)
bpy.ops.object.mode_set(mode='OBJECT')
sourceUV=bmesh.uv_layers.active
for o,base in zip(objs,offset_ranges):
    u=o.data.uv_layers.new(name='Lightmap',do_init=False)
    for p in o.data.polygons:
        src=bmesh.polygons[base+p.index]
        for j,k in zip(p.loop_indices,src.loop_indices):u.data[j].uv=sourceUV.data[k].uv
    o.data.uv_layers.active=o.data.uv_layers['UVMap'];o.data.uv_layers['UVMap'].active_render=True
    o['lightmapUV']=1
def area(n,p,target,power,size,col,shape='DISK',size_y=None):
    d=bpy.data.lights.new(n,'AREA');d.energy=power;d.shape=shape;d.size=size;d.color=col
    if size_y is not None:d.size_y=size_y
    o=bpy.data.objects.new(n,d);S.collection.objects.link(o);o.location=p
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    return o
def point(n,p,power,col,rad):
    d=bpy.data.lights.new(n,'POINT');d.energy=power;d.color=col;d.shadow_soft_size=rad;o=bpy.data.objects.new(n,d);S.collection.objects.link(o);o.location=p
    return o
S.world=bpy.data.worlds.new('Cool exterior ambience');S.world.use_nodes=True
S.world.node_tree.nodes['Background'].inputs[0].default_value=(.37,.46,.60,1)
S.world.node_tree.nodes['Background'].inputs[1].default_value=.21
area('Window broad afternoon',(3.91,.533,2.06),(-1.26,-.33,.81),950,1.85,(1,.85,.67),'RECTANGLE',1.69)
area('Soft open-front skylight',(-1.3,-4.75,3.72),(0,.2,.83),395,4.0,(.72,.84,1))
area('Roof bounce',(0,-.02,4.8),(0,0,0),198,4.0,(.94,.97,1))
area('Pendant down',(-1.87,1.94,2.11),(-1.87,1.94,.54),34,.25,(1,.70,.38))
point('Lamp bounce',(lx,ly,1.53),33,(1,.73,.47),.13)
S.render.engine='CYCLES';S.cycles.samples=24
S.cycles.use_denoising=False
S.cycles.max_bounces=5;S.cycles.diffuse_bounces=3
S.render.threads_mode='FIXED';S.render.threads=max(2,min(6,os.cpu_count() or 2))
# Cycles actual DIRECT + INDIRECT diffuse (lighting-only), ambient color remains in materials.
bake_mat=mat('_Irradiance surface','FFFFFF',.97)
im=bpy.data.images.new('Room irradiance map',width=1024,height=1024,alpha=False,float_buffer=True)
im.colorspace_settings.name='Non-Color'
node=bake_mat.node_tree.nodes.new('ShaderNodeTexImage');node.image=im
bake_mat.node_tree.nodes.active=node;bake.data.materials.append(bake_mat)
for o in objs:o.hide_render=True
select([bake]);S.render.bake.use_pass_direct=True;S.render.bake.use_pass_indirect=True;S.render.bake.use_pass_color=False
S.render.bake.use_clear=True;S.render.bake.margin=3
S.render.bake.margin_type='EXTEND'
S.cycles.samples=12
if 'quick' not in sys.argv:
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'})
    px=np.empty(1024*1024*4,dtype=np.float32);im.pixels.foreach_get(px)
    px=px.reshape((1024*1024,4))
    # Three.js can use the LDR light map directly; clamp rare overbright texels only.
    v=np.clip(px[:,:3],0,1)
    s=np.where(v<.0031308,12.92*v,1.055*v**(1/2.4)-.055)
    rgba=np.column_stack((s,np.ones(v.shape[0],dtype=np.float32))).astype(np.float32)
    lm=bpy.data.images.new('Room lightmap sRGB',width=1024,height=1024,alpha=False)
    lm.pixels.foreach_set(rgba.flatten());lm.filepath_raw=str(OUT/'room-lightmap.png');lm.file_format='PNG';lm.save()
    print('BAKE LUMINANCE',np.quantile(v,[.05,.25,.5,.75,.95,.99]))
bpy.data.objects.remove(bake,do_unlink=True)
for o in objs:o.hide_render=False
def tris(o):
    o.data.calc_loop_triangles();return len(o.data.loop_triangles)
tc={o.name:tris(o) for o in objs};print('TRIANGLES',sum(tc.values()),json.dumps(tc),flush=True)
if sum(tc.values())>60000: raise ValueError('Room triangle budget exceeded')
# Exclude helper lights/photos cameras from GLB.
empty=[o for o in S.objects if o.type=='EMPTY']
select(objs+empty)
op=bpy.ops.export_scene.gltf
raw=str(OUT/'room.glb')
params=dict(filepath=raw,use_selection=True,export_format='GLB',export_extras=True,export_texcoords=True,
            export_normals=True,export_materials='EXPORT',export_yup=True,export_animations=False)
try:op(**params,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=7)
except Exception as e:
    print('DRACO fallback',e,flush=True);op(**params)
def cv(p):return [round(p[0],5),round(p[2],5),round(-p[1],5)]
meta={'file':'room.glb','lightmap':{'file':'room-lightmap.png','type':'diffuseIrradiance','colorSpace':'srgb','texCoord':1,'threeTextureChannel':1,'dimensions':[1024,1024]},'triangles':sum(tc.values()),'meshTriangles':tc,'anchorForward':[0,0,1],'anchors':{n:{'position':cv(p),'yawYRadians':r,'interaction':k} for n,p,r,k in anchors}}
(ASSET/'room-metadata.json').write_text(json.dumps(meta,indent=2,ensure_ascii=False)+'\n')
# Three intentionally framed phone-size review shots. Source retains lights and cameras.
S.render.resolution_x=390;S.render.resolution_y=844;S.render.resolution_percentage=100
S.render.image_settings.file_format='JPEG';S.render.image_settings.quality=93
S.view_settings.view_transform='AgX';S.view_settings.look='AgX - Medium High Contrast'
S.world.node_tree.nodes['Background'].inputs[1].default_value=.18
S.cycles.samples=48 if 'quick' not in sys.argv else 10
# Turn world invisible only to camera and use a contrasting warm graphite backdrop.
S.render.film_transparent=False
world=S.world.node_tree
bg=world.nodes.get('Background')
outw=world.nodes.get('World Output')
quiet=world.nodes.new('ShaderNodeBackground');quiet.inputs[0].default_value=(*pigment('232627'),1);quiet.inputs[1].default_value=.7
lp=world.nodes.new('ShaderNodeLightPath');mx=world.nodes.new('ShaderNodeMixShader')
world.links.new(lp.outputs['Is Camera Ray'],mx.inputs[0]);world.links.new(bg.outputs[0],mx.inputs[1]);world.links.new(quiet.outputs[0],mx.inputs[2]);world.links.new(mx.outputs[0],outw.inputs[0])
def camera(n,p,target,ortho=None,lens=None,shift=0):
    d=bpy.data.cameras.new(n);o=bpy.data.objects.new(n,d);S.collection.objects.link(o);o.location=p
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    if ortho:d.type='ORTHO';d.ortho_scale=ortho
    if lens:d.lens=lens
    d.shift_y=shift; return o
cams=[
 ('room-01-overview',(-8.8,-11.4,8.50),(.03,.33,.55),20.80,None),
 ('room-02-living',(.814,-3.542,1.97),(-.704,-.30,.768),None,22),
 ('room-03-kitchen',(1.982,-.663,2.50),(1.17,2.022,1.143),None,21),
]
for n,p,aim,ort,lens in cams:
    S.camera=camera(n,p,aim,ort,lens)
    S.render.filepath=str(REVIEW/(n+'.jpg'))
    bpy.ops.render.render(write_still=True)
S.camera=bpy.data.objects['room-01-overview']
bpy.ops.wm.save_as_mainfile(filepath=str(ASSET/'room.blend'),compress=True)
