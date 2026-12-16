"""Original mobile room decorations modeled in Blender 4.3; CC0-1.0.

  blender -b -t 3 --python-exit-code 1 --python assets-src/build-decor-v16.py -- /tmp/decor-v16
  for p in plant lamp bookshelf art cat-bed; do
    node assets-src/meshopt.mjs "/tmp/decor-v16/$p.glb" "public/models/decor/$p.glb"
  done

The five roots sit at local origin, authored Z-up and local -Y forward.
Tints, shape, veins, pleats and stitching are actual Blender material or
geometry detail; none of the files contains texture/model downloads.
"""
from importlib import import_module
from pathlib import Path
import math
import random
import sys
import bpy
from mathutils import Vector

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
p=import_module('build-activities-v10')
V=Vector
TAU=math.tau
rng=random.Random(1622)

def shade(name,rgb,rough=.72,metal=0.,sheen=0.,emit=0.):
    m=p.mat(name,rgb,rough,metal)
    pr=m.node_tree.nodes.get('Principled BSDF')
    pr.inputs['Sheen Weight'].default_value=sheen
    if emit:
        pr.inputs['Emission Color'].default_value=(*rgb,1)
        pr.inputs['Emission Strength'].default_value=emit
    return m

def wire(name,pts,diameter,mat,sides=6,loop=False):
    """Variable radial tube with caps, used for plant veins, trim and paint contours."""
    pts=[V(x) for x in pts]
    verts=[];faces=[]
    for i,pt in enumerate(pts):
        tangent=pts[(i+1)%len(pts)]-pts[i-1] if loop else pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]
        tangent.normalize()
        cross=tangent.cross(V((0,0,1)))
        if cross.length<.05:cross=tangent.cross(V((0,1,0)))
        cross.normalize();side=tangent.cross(cross).normalized()
        r=diameter[i]*.5 if isinstance(diameter,(tuple,list)) else diameter*.5
        for j in range(sides):
            a=TAU*j/sides
            verts.append(pt+r*(math.cos(a)*cross+math.sin(a)*side))
    N=len(pts)
    for i in range(N if loop else N-1):
        for j in range(sides):
            a=i*sides+j;b=i*sides+(j+1)%sides
            c=((i+1)%N)*sides+j;d=((i+1)%N)*sides+(j+1)%sides
            faces.append((a,b,d,c))
    if not loop:
        faces.extend([tuple(reversed(range(sides))),tuple((N-1)*sides+j for j in range(sides))])
    return p.mesh(name,verts,faces,[mat])

def batch(root,name,items):
    """Batch geometrically adjacent meshes by Blender material."""
    if items:p.attach(root,p.combine(name,items))
    return root

def surface(name,x0,z0,scale,points,material,y=-.021):
    verts=[(x0+x*scale,y,z0+z*scale) for x,z in points]
    return p.mesh(name,verts,[tuple(range(len(verts)))],[material])

def disk(name,center,rad,material,n=42):
    pts=[(math.cos(i*TAU/n),math.sin(i*TAU/n)) for i in range(n)]
    return surface(name,center[0],center[1],1.,[(x*rad[0],z*rad[1]) for x,z in pts],material,y=center[2])

def plant():
    root=p.pivot('DecorPlant')
    terracotta=shade('Hand-thrown warm clay',(.41,.148,.066),.91)
    terraRim=shade('Burnished clay throwing rim',(.52,.209,.101),.60)
    trayMat=shade('Charcoal clay saucer',(.105,.092,.067),.92)
    soil=shade('Dark soil',(.065,.037,.021),1.)
    moss=shade('Forest moss flecks',(.09,.101,.034),1.)
    stemMat=shade('Plant stem • warm velvety green',(.053,.133,.022),.67)
    vein=shade('Subtle jade nerves',(.101,.25,.056),.61)
    lush=[
        shade('Rubber leaf underside',(.043,.123,.045),.76),
        shade('Mature leaf sage',(.034,.191,.078),.53),
        shade('Forest leaf leading lobe',(.026,.151,.059),.58),
        shade('Fresh brighter leaf',(.086,.251,.089),.54),
    ]
    for m in lush:m.use_backface_culling=False
    vessel=p.lathe('Tapered terracotta plant pot',
        [(.113,.022),(.117,.026),(.121,.034),(.147,.215),(.154,.226),(.154,.25),
         (.151,.255),(.141,.255),(.139,.246),(.137,.227),(.13,.185),(.047,.036)],
        [terracotta,terraRim],[0,0,0,0,1,1,1,1,1,0,0],rings=42)
    tray=p.lathe('Handmade charcoal saucer',[(.112,0.),(.154,.003),(.169,.010),(.17,.020),(.165,.029),(.154,.03),(.147,.015),(.04,.015)],[trayMat],rings=34)
    fill=p.lathe('Warm potting soil',[(.091,.204),(.132,.223),(.138,.224),(.128,.234),(.022,.229)],[soil],rings=29)
    p.attach(root,vessel,tray,fill)
    grit=[]
    for i in range(19):
        t=rng.random()*TAU;r=.128*math.sqrt(rng.random())
        grit.append(p.lump('Moss flake',(math.cos(t)*r,math.sin(t)*r,.229+rng.random()*.007),(.006,.009,.003),moss,1))
    batch(root,'Broken moss surface',grit)
    leaves=[];stems=[];veins=[]
    layout=[(.32,.33,.79,.255,.127),(-2.01,.37,.70,.250,.125),(1.54,.34,.73,.260,.128),
            (-.81,.34,.92,.280,.116),(2.66,.25,.93,.256,.108),(.84,.24,1.08,.256,.107),
            (-2.72,.22,.52,.225,.093),(2.03,.22,1.16,.202,.084),(-1.44,.37,.64,.230,.106)]
    for i,(angle,rad,z,length,width) in enumerate(layout):
        radial=V((math.cos(angle),math.sin(angle),0))
        side=V((-radial.y,radial.x,0))
        start=radial*.018+V((0,0,.219))
        stem_end=radial*rad*.60+V((0,0,z))
        pts=[start.lerp(stem_end,t)+radial*(-.039*math.sin(math.pi*t)) for t in (0,.18,.38,.58,.78,1)]
        stems.append(wire('Curved petiole',pts,[.014,.013,.012,.010,.008,.006],stemMat))
        def blade(t,u):
            u0=math.sin(math.pi*t)**.77
            w=width*u0*(1.-.25*t)*(.95+.06*math.cos(15*t+i))
            # Fenestrated outline with softly curled, wavy lobes.
            fold=(.029*math.sin(5.5*t+i*.41)*u*u+.025*abs(u)*u0)*(.8+.2*u)
            crown=.099*t-.199*t*t+(.023+.009*(i%3))*math.sin(math.pi*t)
            offset=radial*(length*t*.90+fold)+side*(u*w)
            return stem_end+offset+V((0,0,crown+fold))
        ns,nu=17,12
        verts=[blade(j/ns,(((k/nu)*2.-1)*.999)) for j in range(ns+1) for k in range(nu+1)]
        faces=[];indices=[]
        for j in range(ns):
            for k in range(nu):
                t=(j+.5)/ns;u=(k+.5)*2/nu-1
                skip=False
                for center in (.34,.53,.70):
                    # Small open elliptic fenestrations, staggered across the midrib.
                    a=center+(.022 if u>0 else -.022)+.009*math.sin(i)
                    if ((t-a)/.060)**2+((abs(u)-.54)/.22)**2<1:skip=True
                if skip:continue
                q=j*(nu+1)+k
                faces.append((q,q+1,q+nu+2,q+nu+1))
                indices.append(3 if i in (5,7) else (2 if u<-.18 else 1))
        leaves.append(p.mesh('Fenestrated Swiss cheese leaf',verts,faces,lush,indices))
        ridge=[blade(t,0)+V((0,0,.0013)) for t in (0,.12,.25,.39,.53,.66,.80,.92,1)]
        veins.append(wire('Fine leaf midrib',ridge,[.006,.005,.0045,.004,.0035,.003,.0024,.0016,.0007],vein,5))
    batch(root,'Multi-leaf houseplant crown',leaves)
    batch(root,'Stems and midribs',stems+veins)
    return root

def lamp():
    root=p.pivot('DecorLamp')
    oak=shade('Soft-grained honey oak',(.325,.167,.077),.59)
    edge=shade('Ochre waxed oak inlay',(.44,.237,.104),.54)
    iron=shade('Warm slate enamel and brushed brass',(.084,.072,.054),.39,.38)
    cloth=shade('Woven flax lampshade',(.69,.538,.359),.90,.0,.22,.12)
    rib=shade('Linen shade seam',(.62,.468,.282),.81,.0,.20,.09)
    bell=shade('Cream diffuser',(.87,.64,.36),.96,emit=.62)
    brass=shade('Satin antique brass',(.45,.267,.082),.39,.62)
    base=p.lathe('Weighted, rounded oak base',[(.145,0),(.181,.005),(.201,.022),(.199,.043),(.181,.054),(.077,.057)],
                [oak,edge],[0,0,1,0,0],rings=40)
    pole=p.lathe('Tall brass-and-oak stem',[(.039,.044),(.026,.075),(.018,.19),(.018,.895),(.019,.915),(.017,.944),(.013,1.302),(.016,1.377)],
                [oak,edge,brass],[0,0,0,1,2,2,2],rings=18)
    bars=[]
    for i in range(3):
        a=i*TAU/3+.46
        ends=[V((.020*math.cos(a),.020*math.sin(a),1.37)),V((.105*math.cos(a),.105*math.sin(a),1.43)),
              V((.120*math.cos(a),.120*math.sin(a),1.65))]
        bars.append(wire('Shade inner brass spider',ends,.0042,brass,5))
    batch(root,'Shade spider supports',bars)
    strips=96; verts=[];faces=[];slots=[]
    for z,rad in [(1.372,.235),(1.382,.235),(1.552,.183),(1.688,.143),(1.696,.141)]:
        for i in range(strips):
            a=TAU*i/strips; r=rad+(.0047 if i%4 in (0,1) else -.0034)
            verts.append((r*math.cos(a),r*math.sin(a),z))
    for j in range(4):
        for i in range(strips):
            k=j*strips+i;l=j*strips+(i+1)%strips
            faces.append((k,l,l+strips,k+strips))
            slots.append(1 if i%4 in (0,3) or j in (0,3) else 0)
    shadeOb=p.mesh('Accordion-fold woven paper and linen shade',verts,faces,[cloth,rib],slots)
    shadeOb.data.materials[0].use_backface_culling=False
    shadeOb.data.materials[1].use_backface_culling=False
    for polygon in shadeOb.data.polygons:polygon.use_smooth=False
    lower=p.lathe('Soft light diffuser',[(.017,1.397),(.221,1.397),(.221,1.408),(.017,1.408)],[bell],rings=41)
    knob=p.lathe('Shade finial',[(.014,1.693),(.016,1.704),(.013,1.715),(.005,1.717)],[brass],rings=18)
    cord=[]
    for t in range(13):
        f=t/12;cord.append((-.12-.13*f,.065+.125*f+.028*math.sin(math.pi*f),.006))
    p.attach(root,base,pole,shadeOb,lower,knob,wire('Dark braided power lead',cord,.006,iron,6))
    p.pivot('DecorLampGlow',root,(0,0,1.455))
    return root

def bookshelf():
    root=p.pivot('DecorBookshelf')
    oak=shade('Honed oak floating shelving',(.389,.223,.126),.65)
    inside=shade('Lighter chamfered shelf edge',(.538,.337,.184),.63)
    dark=shade('Shelf support • antique brass',(.183,.132,.075),.61,.42)
    pages=shade('Cream acid-free paper edges',(.75,.661,.495),.92)
    pottery=shade('Glazed fog-green bud vase',(.197,.328,.278),.39)
    covers=[shade(n,c,.86,.0,.15) for n,c in [
      ('Forest cloth-bound books',(.10,.19,.124)),('Books in soft basil',(.247,.335,.164)),
      ('Warm burgundy cloth binding',(.266,.070,.062)),('Ochre cloth binding',(.61,.328,.125)),
      ('Warm grey Japanese paper',(.26,.253,.227)),('Ivory linen binding',(.57,.48,.366)),
      ('Night-blue cloth bindings',(.075,.132,.193))]]
    building=[]
    for y in (-.235,.035):
        building.append(p.box('Floating honey oak shelf',(.865,.201,.026),(0,-.076,y),oak,.005))
        building.append(p.box('Shallow pale edge trim',(.860,.012,.016),(0,-.177,y),inside,.002))
        for x in (-.31,.31):
            building.append(p.box('Recessed wall hook',(.046,.025,.113),(x,.009,y+.041),dark,.003))
    batch(root,'Two oak floating shelves',building)
    props=[]
    def standing_book(x,y,z,w,d,h,kind,i):
        cloth=covers[kind%len(covers)]
        props.append(p.box('Cloth-bound cover', (w,d,h), (x,y,z+h*.5),cloth,.002))
        if i%5!=4:
            props.append(p.box('Fine restrained spine rule',(w*.58,.0014,.0020),(x,y-d*.5-.001,z+h*.79),pages,0))
        else:
            props.append(p.box('Book jacket paper mark',(w*.64,.0014,.018),(x,y-d*.5-.001,z+h*.52),pages,.001))
    x=-.374
    for i in range(13):
        w=.030+rng.random()*.018;h=.102+rng.random()*.082;depth=.103+rng.random()*.029
        standing_book(x+w*.5,-.106,-.221,w,depth,h,i+2,i)
        x+=w+.006
    # Books lying on the upper shelf with a restrained handmade accent.
    for i in range(3):
        z=.054+i*.024
        book=p.box('Stacked artist notebook',(.175-i*.013,.129-i*.009,.020),(-.272+i*.014,-.102,z),covers[i+1],.004)
        book.rotation_euler.z=math.radians(-5+i*4)
        props.append(book)
        props.append(p.box('Visible paper textblock',(.157-i*.013,.0035,.011),(-.272+i*.014,-.170,z),pages,.0012))
    x=-.045
    for i in range(7):
        w=.028+rng.random()*.022;h=.095+rng.random()*.096;d=.080+rng.random()*.041
        standing_book(x+w*.5,-.100,.049,w,d,h,i*3,i+3)
        x+=w+.005
    batch(root,'Assorted cloth-bound books',props)
    vase=p.lathe('Hand-thrown celadon bud vase',[(.028,0),(.033,.004),(.033,.025),(.032,.050),(.025,.069),
              (.019,.083),(.021,.088),(.017,.091),(.016,.087),(.014,.081),(.017,.07),(.01,.045)],
              [pottery],center=(.392,-.085,.049),rings=22)
    p.attach(root,vase)
    return root

def art():
    root=p.pivot('DecorArt')
    frame=shade('Smoked walnut slim gallery frame',(.125,.070,.042),.58)
    mat=shade('Cream archival mat board',(.73,.65,.499),.98)
    back=shade('Warm off-white cotton paper',(.83,.749,.557),.98)
    sage=shade('Ink • desaturated moss',(.209,.321,.200),.99)
    teal=shade('Ink • deep petrol',(.065,.157,.142),.99)
    sun=shade('Ink • burnt orange sun',(.59,.218,.088),.99)
    light=shade('Ink • pale ochre field',(.66,.468,.232),.99)
    dark=shade('Ink • aubergine and olive boughs',(.128,.143,.077),.99)
    pale=shade('Ink • chalk ivory linework',(.835,.746,.565),.99)
    items=[p.box('Artwork backing',(.69,.028,.79),(0,0,0),frame,.008),
           p.box('Museum mat board',(.642,.009,.740),(0,-.020,0),mat,.002),
           p.box('Original landscape cotton paper',(.526,.006,.617),(0,-.027,0),back,.0018)]
    for sign in (-1,1):
        items.extend([
          p.box('Frame side moulding',(.026,.034,.774),(sign*.334,-.021,0),frame,.004),
          p.box('Frame top moulding',(.680,.034,.025),(0,-.021,sign*.383),frame,.004)])
    batch(root,'Raised smoked walnut frame and museum mount',items)
    parts=[]
    parts.append(disk('Print ochre half-moon',(-.074,.133,-.0316),(.094,.094),sun))
    for i,(m,r,a,h,dx) in enumerate([(light,.215,.160,-.078,-.008),(sage,.227,.112,-.148,.005),(teal,.253,.085,-.244,0.)]):
        N=28
        pts=[(dx+x,h+a*math.cos(math.pi*x/r*.6)+.020*math.sin(13*x+i*.87)) for x in [r*(2*j/(N-1)-1) for j in range(N)]]
        pts += [(dx+r,-.303),(dx-r,-.303)]
        parts.append(surface('Layered printed landscape contour',0,0,1,pts,m,y=-.033-i*.0005))
    # A thin mountain ridge and two grass fronds, designed as physical print inks.
    ridge=[(.235*(2*j/20-1),-.098+.047*math.sin(5.2*j/20),) for j in range(21)]
    parts.append(wire('Cream contour screen ink',[V((x,-.035,z)) for x,z in ridge],.0024,pale,4))
    for i,x in enumerate((-.133,.109,.161)):
        by=-.290; end=.013+.035*(i%2)
        pts=[V((x+.036*(h**1.7),-.036,by+(end-by)*h)) for h in (0,.18,.4,.61,.8,1)]
        parts.append(wire('Botanical line bough',pts,.0025,dark,4))
        for j in range(4):
            t=.31+j*.125;z=by+(end-by)*t;l=.024+.007*math.sin(i+j);k=(-1 if j%2 else 1)
            q=x+.036*t**1.7
            parts.append(surface('Silhouette on ink bough',q,z,1.,[(0,0),(l*k,.003),(l*k*1.1,.018),(l*k*.40,.013)],
                                sage if j%3 else dark,y=-.037))
    batch(root,'Original geometric relief print inks',parts)
    return root

def cat_bed():
    root=p.pivot('DecorCatBed')
    weave=shade('Cat cradle • caramel rope core',(.278,.153,.083),.94,.0,.23)
    edge=shade('Cat cradle • natural jute binding',(.432,.279,.159),.95,.0,.19)
    strand=shade('Cat cradle • darker spun fibres',(.195,.109,.060),.96,.0,.16)
    padmat=shade('Cat bed cushion • tufted sage',(.254,.319,.228),.94,.0,.24)
    seam=shade('Sage cushion top seam',(.338,.397,.270),.95,.0,.19)
    toy=shade('Ochre spun cat ball',(.61,.354,.112),.89,.0,.17)
    bowl=p.lathe('Rolled wicker cat cradle',[(.198,0),(.221,.007),(.253,.019),(.276,.034),(.287,.059),(.303,.108),(.306,.130),
       (.300,.143),(.286,.148),(.269,.143),(.260,.125),(.241,.052),(.202,.032),(.067,.029)],
       [weave,edge],[0,0,0,0,0,0,1,1,1,1,0,0,0],rings=52)
    bowl.scale.y=.83;p.attach(root,bowl)
    ropes=[]
    for k in range(9):
        z=.027+.012*k;r=.263+.00485*k
        for j in range(2):
            pts=[]
            for i in range(49):
                a=TAU*i/49;tx=.003*math.sin(15*a+2*j+k*.7)
                pts.append((math.cos(a)*(r+tx),math.sin(a)*(r+tx)*.83,z+.0037*math.sin(15*a+j*2.7+k*.75)))
            ropes.append(wire('Braided rope cross-wrap',pts,.0056,edge if j==0 else strand,5,True))
    batch(root,'Visible woven wicker braid',ropes)
    cushion=p.lathe('Gathered soft sage mattress',
        [(.145,.044),(.214,.046),(.237,.056),(.236,.079),(.208,.090),(.160,.105),(.081,.109),(.001,.106)],
        [padmat],rings=45)
    cushion.scale.y=.82;p.attach(root,cushion)
    emb=[]
    for rs in (.134,.197,.224):
        pts=[(math.cos(a*TAU/48)*rs,math.sin(a*TAU/48)*rs*.82,.105-.048*(rs/.227)**5) for a in range(48)]
        emb.append(wire('Curved quilt stitching',pts,.0017,seam,4,True))
    batch(root,'Three discreet quilting seams',emb)
    p.attach(root,p.lump('Small wool cat toy',(.087,.014,.134),(.033,.032,.029),toy,2))
    tail=[(.096+f*.115,.013+math.sin(f*6)*.023,.113-.018*f) for f in [n/12 for n in range(13)]]
    p.attach(root,wire('Loose twine toy tail',tail,.0033,toy,5))
    return root

BUILD={'plant':plant,'lamp':lamp,'bookshelf':bookshelf,'art':art,'cat-bed':cat_bed}
def export(out,key):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj=BUILD[key]()
    if not obj.children:raise ValueError(key+' has no visual geometry')
    bpy.ops.export_scene.gltf(filepath=str(out/(key+'.glb')),export_format='GLB',export_apply=True,export_yup=True,
        export_animations=False,export_cameras=False,export_lights=False,export_extras=False)
    print(key,len(obj.children),'groups',flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    out=Path(args[0]).resolve();out.mkdir(parents=True,exist_ok=True)
    for key in args[1:] or BUILD:export(out,key)
