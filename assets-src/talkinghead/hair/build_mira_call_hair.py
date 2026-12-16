"""Blender-only call grooms. Input: lossless transport.mjs prepare of public/avatars/mira.glb.
blender -b -t 4 --python build_mira_call_hair.py -- PREPARED_MIRA.glb OUTPUT_DIR [--preview]
No external geometry or textures; head-fit rays sample the existing bind-pose scalp.
The resulting unskinned replacement uses the avatar's bind coordinates, exactly once.
"""
import bpy
import sys
import random
from math import sin,cos,pi,radians,sqrt,acos,atan2
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path

a=sys.argv[sys.argv.index('--')+1:]
out=Path(a[1]);out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a[0],bone_heuristic='BLENDER')
scene=bpy.context.scene
body=bpy.data.objects['Skin_F_sport'];m=body.data;m.calc_loop_triangles()
tree=BVHTree.FromPolygons([body.matrix_world@v.co for v in m.vertices],[tuple(t.vertices) for t in m.loop_triangles],all_triangles=True)
rng=random.Random(3107)
P=Vector((.000,-.055,1.649))
brown=(.029,.0133,.0082)
verts=[];faces=[];tones=[];mat_ids=[]
def smooth(t):return t*t*(3-2*t)
def mod1(x):return x%1
def lerp(a,b,t):return a+(b-a)*t
def ckeys(keys,t):
    t=min(1.,max(0.,t))*(len(keys)-1)
    i=min(len(keys)-2,int(t));u=t-i
    p0,p1,p2,p3=[keys[j] for j in [max(0,i-1),i,i+1,min(len(keys)-1,i+2)]]
    return (p1*2+(p2-p0)*u+(2*p0-5*p1+4*p2-p3)*u*u+(3*p1-p0-3*p2+p3)*u*u*u)*.5
def add(p,value,cast=0):
    idx=len(verts);verts.append(p)
    tones.append(tuple(max(0.,x*value*(1+cast*j)) for j,x in enumerate(brown))+(1.,))
    return idx
def face(idx,mat=0):
    faces.append(idx);mat_ids.append(mat)
def bound(angle,style):
    # Keep the accepted front sweep; cover the sides up to the upper helix
    # instead of leaving a clippered band above it. The ear itself stays clear.
    deg=abs((angle+pi)%(2*pi)-pi)*180/pi
    limits=[(0,68.3),(14,68.2),(32,66.1),(43,67.1),(56,74.9),(70,85.4),(82,91.7),(94,97.3),(104,97.7),(112,101.4),(122,115.5),(140,140),(160,147),(180,149)]
    if style=='shoulder-waves':
        limits=[(0,60),(20,60),(36,65),(55,72),(70,86),(85,98),(115,114),(135,137),(155,144),(180,146)]
    slopes=[]
    for i,(x,y) in enumerate(limits):
        if i==0 or i==len(limits)-1:slopes.append(0.);continue
        xa,ya=limits[i-1];xb,yb=limits[i+1]
        l=(y-ya)/(x-xa);r=(yb-y)/(xb-x)
        slopes.append(2*l*r/(l+r) if l*r>0 else 0.)
    for i,((x,y),(xx,yy)) in enumerate(zip(limits,limits[1:])):
        if deg<=xx:
            d=xx-x;v=(deg-x)/d;v2=v*v;v3=v2*v
            pitch=(2*v3-3*v2+1)*y+(v3-2*v2+v)*d*slopes[i]+(-2*v3+3*v2)*yy+(v3-v2)*d*slopes[i+1]
            if style=='low-ponytail':
                # Low asymmetric widow sweep, then a soft temple recession.
                return radians(pitch+1.6*sin(angle+.18)*max(0.,cos(angle)) + .8*sin(3*angle+.6)*max(0.,cos(angle))**2)
            return radians(pitch + 2.8*sin(angle)*max(0.,cos(angle)) + .58*sin(3*angle+.48)*max(0.,cos(angle))**2)
    return radians(limits[-1][1])
def scalp(t,a,style):
    peak=bound(a,style)
    theta=t*(peak+.0017*sin(29*a)+.0012*sin(57*a))
    heading=a+.20*sin(pi*t)*(1+.24*cos(a))-.11*(1-t)*sin(a)
    direction=Vector((.078*sin(theta)*sin(heading),-.102*sin(theta)*cos(heading),.105*cos(theta))).normalized()
    pt,_,_,_=tree.ray_cast(P+direction*.145,-direction,.128)
    if pt is None:pt=P+direction*.095
    # Corrugation follows fiber direction, not horizontal rows; feather the
    # root's actual shell into the surface, then veil it with tapered fibers.
    volume=(.005+.005*sin(pi*t*.8))*(.26+.74*smooth(min(1.,(1-t)*9)))
    if style=='low-ponytail':
        edge=max(0.,sin(pi*t))**.66
        # The front is not a lifted helmet lip: the closed roots hug the
        # forehead, with a little asymmetrical brushed volume behind them.
        bias=.5+.5*sin(2.6*a+.8)
        volume=(.0028+.0037*edge+.0026*bias*max(0.,direction.z))*lerp(.30,1.,smooth(min(1.,(1-t)*12)))
        x=(pt.x-.011*sin((pt.y+.085)*14.4))
        volume+=.0007*sin(2300*x+2.1*sin(17*x))*edge
    else:
        volume+=.00070*sin(47*a+.96*t)*max(0.,sin(pi*t))**.80
    return pt+direction*volume
def swept_strokes():
    # Project hand-groomed front-to-nape arcs onto the opaque fitted shell.
    # These are actual tapered slim ribbons, with seams oriented along the
    # brushing direction instead of the radial tessellation of the scalp.
    def to_shell(d):
        h=Vector((d.x/.078,d.y/.102,d.z/.105)).normalized()
        theta=acos(max(-1.,min(1.,h.z)));heading=atan2(h.x,-h.y)
        aa=heading
        for _ in range(4):
            t=min(1.,theta/bound(aa,'low-ponytail'))
            mapped=aa+.20*sin(pi*t)*(1+.24*cos(aa))-.11*(1-t)*sin(aa)
            aa+=heading-mapped
        t=min(.999,theta/bound(aa,'low-ponytail'))
        return scalp(t,aa,'low-ponytail')
    for j in range(101):
        angle=lerp(-1.43,1.43,(j+rng.uniform(.15,.83))/101)
        p0=scalp(.986,angle,'low-ponytail')-P
        spin=atan2(p0.z,-p0.y)
        radius=sqrt(p0.z*p0.z+p0.y*p0.y)
        sgn=(1 if p0.x>=0 else -1)
        width=rng.uniform(.00021,.00065);gain=rng.uniform(.89,1.55)
        start=rng.uniform(.005,.074);end=rng.uniform(.78,.992)
        old=None
        for i in range(26):
            u=i/25;t=lerp(start,end,u)
            roll=spin + (2.76-spin)*t
            x=p0.x*(1-.38*t*t)+.014*sin(pi*t)*(.75+.25*cos(2*angle))+.010*t*t*t
            y=-radius*cos(roll)
            z=radius*sin(roll)
            span=width*(.12+.88*sin(pi*u)**.58)
            row=[]
            for w in (-1,0,1):
                p=to_shell(Vector((x+w*span,y,z)))
                p+=(p-P).normalized()*(.00065+.00046*(w==0))*sin(pi*u)**.41
                row.append(add(p,gain*(1.12 if w==0 else .86),.040))
            if old:
                for k in range(2):face((old[k],row[k],row[k+1],old[k+1]))
            old=row
    # Wider softly raised groupings break up the orbital silhouette.
    # Shape follows the same back-combed routing as fine individual fibers.
    for j in range(13):
        angle=lerp(-1.35,1.35,(j+.23)/13)
        p0=scalp(.986,angle,'low-ponytail')-P
        spin=atan2(p0.z,-p0.y)
        radius=sqrt(p0.z*p0.z+p0.y*p0.y)
        width=.0023+.0012*max(0.,cos(2*angle+.4))
        start=.016+.040*max(0.,sin(5*angle+.9))
        end=.71+.11*max(0.,cos(3*angle+.7))
        old=None
        for i in range(29):
            u=i/28;t=lerp(start,end,u)
            roll=spin + (2.76-spin)*t
            x=p0.x*(1-.38*t*t)+.014*sin(pi*t)*(.75+.25*cos(2*angle))+.010*t*t*t
            y=-radius*cos(roll)
            z=radius*sin(roll)
            weight=sin(pi*u)**.5
            span=width*(.08+.92*weight)
            row=[]
            for w in (-1,-.60,-.28,0,.28,.60,1):
                p=to_shell(Vector((x+w*span,y,z)))
                lobe=max(0.,1-w*w)
                height=(.00023+.00134*lobe)*weight
                p+=(p-P).normalized()*height
                pigment=1.02+.31*lobe+.09*sin(w*19+j)*weight
                row.append(add(p,pigment,.035))
            if old:
                for k in range(6):face((old[k],row[k],row[k+1],old[k+1]))
            old=row
def cap(style):
    n,rows=(152,28) if style=='low-ponytail' else (116,22)
    top=add(scalp(0,0,style),1.02)
    rings=[]
    for i in range(1,rows+1):
        t=i/rows
        row=[]
        for j in range(n):
            angle=2*pi*j/n
            pigment=1+.22*sin(32*angle+1.4*t)+.13*sin(65*angle-1.6*t)+.11*sin(13*angle+1.3*t)
            pigment*=1-.28*smooth(max(0.,(t-.84)/.16))
            p=scalp(t,angle,style)
            if style=='low-ponytail':
                x=p.x-.014*sin(pi*min(1.,max(0.,(p.y+.15)/.20)))
                q=x*(1+.35*max(0.,p.y*.65))-.004*cos(6*x+19*p.y)
                pigment=1.04+.16*sin(850*q+cos(110*q))+ .085*sin(2130*q+.30*sin(25*p.y))+.11*sin(360*q)
                pigment*=1-.16*smooth(max(0.,(t-.91)/.09))
            row.append(add(p,pigment,.025*cos(11*angle)))
        rings.append(row)
    for j in range(n):face((top,rings[0][j],rings[0][(j+1)%n]))
    for cur,nxt in zip(rings,rings[1:]):
        for j in range(n):
            k=(j+1)%n;face((cur[j],nxt[j],nxt[k],cur[k]))
    # Individually tapered, tiny dry surface strands. The solid scalp still
    # writes depth behind them, so no transparent fringe can show a halo.
    if style=='low-ponytail':
        swept_strokes()
        return
    for j in range(72):
        angle=2*pi*(j+rng.uniform(-.28,.28))/72
        begin=rng.uniform(.09,.48);end=rng.uniform(.91,.993);width=rng.uniform(.0028,.0068)
        gain=rng.uniform(.87,1.36);old=None
        for i in range(11):
            u=i/10;t=lerp(begin,end,u)
            span=width*(.18+.82*sin(pi*u)**.65)
            aa=angle+.005*sin(7*u+angle)
            row=[]
            for w in (-1,0,1):
                p=scalp(t,aa+w*span,style)
                p+=((p-P).normalized())*(.00045+.00045*(w==0))*sin(pi*u)**.45
                row.append(add(p,gain*(1.16 if w==0 else .92),.045))
            if old:
                for k in range(2):face((old[k],row[k],row[k+1],old[k+1]))
            old=row
def lock(points,widths,depths,seed,sections=24,sides=8,pigment=1.0,mat=0,axis='front'):
    keys=[Vector(p) for p in points]
    row=None;offset=rng.random()*6
    for i in range(sections+1):
        t=i/sections;p=ckeys(keys,t)
        tangent=(ckeys(keys,t+.005)-ckeys(keys,t-.005)).normalized()
        ref=Vector((0,-1,0)) if axis=='front' else Vector((1,0,0))
        w=ref.cross(tangent).normalized()
        d=tangent.cross(w).normalized()
        r=[]
        for j in range(sides):
            ang=2*pi*j/sides
            c=cos(ang);s=sin(ang)
            c*=1+.105*sin(seed+ang*3+2*t)
            s*=1+.105*sin(seed+ang*4+4*t)
            q=p+w*(ckeys(widths,t)*c)+d*(ckeys(depths,t)*s)
            color=pigment*(.91+.14*sin(ang*3+seed+t)+.11*sin(ang*5+offset+1.5*t)+.10*sin(pi*t))
            r.append(add(q,color,.045*sin(seed)))
        if row:
            for j in range(sides):
                k=(j+1)%sides
                face((row[j],row[k],r[k],r[j]),mat)
        else:face(tuple(reversed(r)),mat)
        row=r
    face(tuple(row),mat)
def temple_wisps():
    # Discreet warm baby hairs, flowing back before the ear; a small
    # handful trace the temple instead of producing another solid sideburn.
    for sign in (-1,1):
        for j in range(3):
            a=sign*(.68+j*.14)
            start=scalp(.897,a-sign*.064,'low-ponytail')
            edge=scalp(.989,a,'low-ponytail')
            guess=[edge+Vector((sign*.0017,-.0025,-.004)),
                  edge+Vector((sign*.0031,-.0025,-.011-.0013*j)),
                  edge+Vector((sign*.0059,.0019,-.016-.0015*j))]
            strand=[start,edge]
            for k,v in enumerate(guess):
                loc,normal,_,_=tree.find_nearest(v)
                if normal.dot(v-P)<0:normal=-normal
                strand.append(loc+normal*(.0011-.00023*k))
            w=.00108-.00020*j
            lock(strand,[w*.49,w,w*.69,w*.36,.000083],
                [w*.41,w*.55,w*.55,w*.29,.000066],j,16,6,.83+.14*j)
        for j in range(13):
            a=sign*lerp(.66,1.39,(j+.18)/13)
            root=scalp(.939,a,'low-ponytail')
            skin_edge=scalp(.998,a+sign*.022,'low-ponytail')
            length=lerp(.0025,.011,max(0.,sin(pi*j/13)))*rng.uniform(.8,1.17)
            p2=scalp(1.013,a+sign*.049,'low-ponytail')+Vector((sign*.0001,-.00068,-length*.48))
            p3=p2+Vector((sign*.0009,.0021,-length*.46))
            width=rng.uniform(.00014,.00038)
            lock([root,skin_edge,p2,p3],[width*.64,width,width*.48,.000042],
                [width*.42,width*.73,width*.31,.000036],j,11,5,rng.uniform(.73,1.17))
def hairline(style):
    if style=='low-ponytail':
        temple_wisps()
    # Fine, solid baby hairs rooted below the visible shell transition;
    # no broad alpha plane in between the cheek and the actual hair.
    for j in range(52):
        a=lerp(-1.16,1.14,(j+.16)/52)
        p0=scalp(.921,a,style)
        p1=scalp(.987,a+.006*cos(4*a),style)+Vector((.00014,-.00015,.00012))
        p2=scalp(1.007,a+.011*cos(4*a),style)
        p2+=Vector((.00045*sin(5*a+.75),-.00020,-rng.uniform(.0001,.00085)))
        p3=p2+Vector((.00041*cos(4*a),.00007,-.00064))
        w=rng.uniform(.00013,.00031)
        lock([p0,p1,p2,p3],[w*.45,w,w*.72,.000051],
             [w*.43,w*.65,w*.51,.000041],j,7,5,rng.uniform(.60,.88))
    # Wisps parallel to the shell from crown into the asymmetric temple.
    for sign in (-1,1):
        for j in range(11):
            a=sign*(.47+j*.052)
            root=scalp(.77,a,style)
            end=scalp(.98,a+sign*.085,style)
            middle=scalp(.91,a+sign*.028,style)+Vector((sign*.001,-.00075,.0008))
            end=end+Vector((sign*.0004,-.0002,-.00045))
            f=.00035+.00024*rng.random()
            lock([root,middle,end],[f,.0007,.00009],[f,.00038,.00006],j,10,5,1.20)
def pony():
    # The combed sides catch a narrow wrapped elastic low at the nape.
    tie=Vector((.018,.069,1.556))
    for j in range(39):
        a=2*pi*(j+.21)/39
        p=scalp(.99,lerp(1.95,4.44,j/38),'low-ponytail')+Vector((sin(a)*.001,.001,cos(a)*.001))
        q=Vector((.010+.019*cos(a),.058+.005*sin(a),1.580+.017*cos(a+.8)))
        r=tie+Vector((.013*cos(a),0,.012*sin(a)))
        w=rng.uniform(.0018,.0038)
        lock([p,q,r],[w,w*.72,w*.29],[w*.45,w*.72,w*.25],j,14,5,rng.uniform(.75,1.18),axis='back')
    # Tight neutral elastic band geometry; no metal or shine.
    lock([tie+Vector((0,-.006,.002)),tie,tie+Vector((0,.007,-.002))],[.017,.0174,.0166],[.013,.014,.013],0,6,24,.42,1,'back')
    def coords(t,i,n):
        c=cos(i);s=sin(i)
        center=ckeys([tie,Vector((.047,.113,1.526)),Vector((.083,.144,1.473)),Vector((.120,.135,1.415)),Vector((.151,.123,1.374))],t)
        return center+Vector((n*c*(.013+.018*max(0.,sin(pi*t))**.7),n*s*(.011+.015*sin(pi*t)),-.002*sin(i+6*t)))
    lock([coords(t,0,0) for t in (0,.25,.5,.75,1)],[.016,.028,.026,.016,.001],[.013,.026,.027,.014,.001],1,29,18,.90)
    for j in range(47):
        angle=j*2*pi/47
        n=rng.uniform(.66,1.06);length=rng.uniform(.78,1.015)
        p=[coords(t*length,angle+.34*t,n) for t in (0,.20,.43,.69,.89,1.)]
        w=rng.uniform(.00135,.0038)
        lock(p,[w*.72,w*1.35,w*1.24,w,.35*w,.00012],[w*.6,w*.9,w*.75,w*.64,w*.30,.00010],j,17,5,rng.uniform(.72,1.30))
def waves():
    # Outer shoulder strands drift rearward before reaching collar height.
    # This leaves active clavicles, neck, and the raised palm free.
    for sign in (-1,1):
        for layer in range(10):
            u=layer/9
            a=sign*lerp(.61,2.93,u)
            root=scalp(lerp(.27,.65,u),a,'shoulder-waves')
            # Exposed cheek edges stay close to the skin high on the face,
            # then curve behind the ears and shoulder line instead of across it.
            end=1.442+.012*sin(layer*2.4+sign)+.013*u
            # At shoulder height this lateral drape is behind the bind-pose sleeve.
            keys=[root,
                Vector((sign*(.080-.009*u),lerp(-.105,.044,u),1.668-.033*u)),
                Vector((sign*(.105-.015*u)+.003*cos(layer+sign),lerp(-.050,.063,u),1.609-.016*u)),
                Vector((sign*(.095-.012*u)+.005*cos(layer+sign),lerp(-.014,.088,u),1.545-.018*u)),
                Vector((sign*(.110-.031*u)+.004*sin(layer+sign),lerp(.039,.107,u),end+.045)),
                Vector((sign*(.115-.053*u)+.006*sin(layer*2+sign),lerp(.078,.118,u),end))]
            lock(keys,[.003,.015,.020,.019,.016,.00055],
                       [.003,.013,.018,.016,.015,.00046],layer,28,12,lerp(.99,.78,u))
            for j in range(5):
                angle=2*pi*(j+.15)/5
                n=rng.uniform(.98,1.12)
                cs=cos(angle);sn=sin(angle)
                r=[.002,.013,.019,.019,.016,.0]
                depth=[.002,.012,.017,.016,.014,.0]
                p=[v+Vector((cs*rr*n,sn*dd*n,.0014*sin(angle+ki))) for ki,(v,rr,dd) in enumerate(zip(keys,r,depth))]
                p[-1]+=(keys[-2]-keys[-1])*rng.uniform(-.055,.16)
                p[-1]+=Vector((cs*.004,sn*.006,rng.uniform(-.009,.008)))
                w=rng.uniform(.00125,.00295)
                lock(p,[w*.71,w,w*1.05,w,.69*w,.000095],[w*.54,w*.71,w*.80,w*.67,w*.53,.000075],1+layer*j,17,5,rng.uniform(.63,1.34))
    # Fill an opaque overlapping curtain across the nape. Hidden from the
    # front, this prevents a bright scalp slit in either rear three-quarter view.
    for j in range(11):
        u=j/10; x=(u-.5)*.177
        root=scalp(.80,lerp(2.07,4.22,u),'shoulder-waves')
        waves_x=x+.008*sin(19*u)
        p=[root,(x*.85,.066,1.615),(x,.086,1.554),(waves_x,.102,1.503),
           (x*.96+.006*cos(25*u),.106+.014*sin(pi*u),1.451+.011*cos(23*u))]
        lock(p,[.006,.018,.018,.018,.0002],[.005,.014,.016,.018,.0002],j,21,8,.78+(.20*(j%3)/2))
def material(name,colname,rough):
    mat=bpy.data.materials.new(name);mat.use_nodes=True
    nd=mat.node_tree.nodes;bs=nd.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=0.
    bs.inputs['Specular IOR Level'].default_value=.22
    c=nd.new('ShaderNodeVertexColor');c.layer_name=colname
    mat.node_tree.links.new(c.outputs['Color'],bs.inputs['Base Color'])
    return mat
def make(style):
    verts.clear();faces.clear();tones.clear();mat_ids.clear()
    cap(style);hairline(style)
    if style=='low-ponytail':pony()
    else:waves()
    name='Mira_Hair_'+style.replace('-','_')
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces);mesh.update()
    # Consistent orientation across the dry shell, fiber tubes, and endcaps.
    import bmesh
    bm=bmesh.new();bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(mesh);bm.free()
    col='Groom grain'
    c=mesh.color_attributes.new(name=col,type='BYTE_COLOR',domain='POINT')
    c.data.foreach_set('color',[q for row in tones for q in row])
    mesh.materials.append(material('Mira • dry chestnut strands',col,.84))
    mesh.materials.append(material('Mira • wrapped dark band',col,.94))
    for poly,mi in zip(mesh.polygons,mat_ids):
        poly.use_smooth=True;poly.material_index=mi
    ob=bpy.data.objects.new(name,mesh);scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT');ob.select_set(True);bpy.context.view_layer.objects.active=ob
    bpy.ops.export_scene.gltf(filepath=str(out/('mira-hair-'+style+'.glb')),export_format='GLB',use_selection=True,
        export_texcoords=False,export_all_vertex_colors=True)
    return ob
pre='--preview' in a
if pre:
    for ob in bpy.data.objects:
        if ob.type=='MESH' and ('Bob' in ob.name or 'Hair_' in ob.name or 'Scalp_Lining' in ob.name or 'Layered_Locks' in ob.name or 'Inner_Locks' in ob.name or ob.name=='Icosphere'):
            ob.hide_render=True
    def area(name,location,power,size,color):
        ld=bpy.data.lights.new(name,'AREA');ld.energy=power;ld.shape='DISK';ld.size=size;ld.color=color
        ob=bpy.data.objects.new(name,ld);scene.collection.objects.link(ob);ob.location=location
        ob.rotation_euler=(Vector((0,-.03,1.6))-ob.location).to_track_quat('-Z','Y').to_euler()
    area('Soft front',(-.4,-1.2,2.08),34,1.40,(1,.91,.85))
    area('Rear rim',(-.6,.65,2.2),31,.65,(1,.78,.62))
    area('Fill',(.7,-.45,1.78),15,.80,(.79,.89,1))
    scene.world=bpy.data.worlds.new('Studio');scene.world.color=(.20,.20,.20)
    scene.render.engine='CYCLES';scene.cycles.samples=18;scene.cycles.use_denoising=False;scene.render.resolution_percentage=100
    scene.render.resolution_x=340;scene.render.resolution_y=480
    scene.view_settings.view_transform='AgX';scene.render.image_settings.file_format='JPEG'
    cam=bpy.data.cameras.new('Call');cam.lens=58
    o=bpy.data.objects.new('Call',cam);scene.collection.objects.link(o);scene.camera=o
styles=('low-ponytail',) if '--pony-only' in a else ('low-ponytail','shoulder-waves')
for style in styles:
    if style=='shoulder-waves':
        # Preserve the accepted waves exactly: their original branch build
        # started after 966 deterministic RNG draws from the former pony.
        rng.seed(3107)
        for _ in range(966):rng.random()
    ob=make(style)
    if pre:
        for deg in (0,40,-60,60):
            q=radians(deg);target=Vector((0,-.047,1.59))
            o.location=target+Vector((sin(q)*.83,-cos(q)*.83,.026))
            o.rotation_euler=(target-o.location).to_track_quat('-Z','Y').to_euler()
            scene.render.filepath=str(out/(style+f'-{deg}.jpg'))
            bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob,do_unlink=True)
