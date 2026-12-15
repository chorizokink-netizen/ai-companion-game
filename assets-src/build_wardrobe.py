"""Blender 4.3+: blender -b avatar_base.blend -t 4 --python build_wardrobe.py -- OUT."""
import bpy, math, sys, os, random
from mathutils import Vector
from mathutils.kdtree import KDTree
from collections import defaultdict, Counter
from math import sin, cos, pi, atan2, sqrt
def material(name,color,rough):
    m=bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1); p.inputs['Roughness'].default_value=rough
    p.inputs['Specular IOR Level'].default_value=0.25
    return m
fabric=material('Clothing',(0.13,0.28,0.29),0.84)
trim=material('Clothing_Trim',(0.055,0.095,0.095),0.89)
shoes=material('Clothing_Footwear',(0.12,0.085,0.061),0.76)
hair=material('Hair',(0.091,0.042,0.024),0.63)
for mat,texture in ((fabric,True),(trim,True)):
    p=mat.node_tree.nodes['Principled BSDF']
    p.inputs['Sheen Weight'].default_value=.22
    # Authored fine twill normal map; no downloaded textures.
    if 'TwillNormal' not in bpy.data.images:
        im=bpy.data.images.new('TwillNormal',256,256,alpha=False)
        im.colorspace_settings.name='Non-Color'
        pixels=[]
        for iy in range(256):
            for ix in range(256):
                x,y=ix*2*pi/256,iy*2*pi/256
                dx=.085*cos(12*x+6*y)+.045*cos(28*x)
                dy=.095*sin(12*y-6*x)+.06*cos(28*y)
                pixels.extend((.5+dx*.5,.5+dy*.5,(1+sqrt(1-dx*dx-dy*dy))*.5,1))
        im.pixels.foreach_set(pixels)
        im.update(); im.pack()
    n=mat.node_tree.nodes
    i=n.new('ShaderNodeTexImage');i.image=bpy.data.images['TwillNormal']
    nm=n.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=.28
    mat.node_tree.links.new(i.outputs['Color'],nm.inputs['Color'])
    mat.node_tree.links.new(nm.outputs['Normal'],p.inputs['Normal'])
MODELS=('home','sweater','formal','sport')
HAIRS=('Crop','Sweep','Bob','Tied')
swatches={
    'home':((.45,.19,.12),(.25,.087,.047)), 'sweater':((.106,.29,.26),(.045,.15,.13)),
    'formal':((.19,.28,.45),(.08,.14,.27)), 'sport':((.19,.14,.28),(.11,.069,.17))}
def meshobj(name,vs,fs,mats):
    m=bpy.data.meshes.new(name);m.from_pydata(vs,[],fs);m.update()
    o=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(o)
    for ma in mats:m.materials.append(ma)
    for p in m.polygons:p.use_smooth=True
    return o
def material_variant(ma,tag,color):
    name=f'{ma.name}_{tag}'
    if name not in bpy.data.materials:
        m=ma.copy();m.name=name;m.diffuse_color=(*color,1)
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(*color,1)
    return bpy.data.materials[name]
def use_weights(o, rig, weights):
    available=set(rig.data.bones.keys())
    gs={}
    for i,ww in enumerate(weights):
        ww=sorted([(j,w) for j,w in ww if j in available and w>0.0001],key=lambda t:-t[1])[:4]
        if not ww:ww=[('Hips',1)]
        total=sum(w for j,w in ww)
        for j,w in ww:
            if j not in gs:gs[j]=o.vertex_groups.new(name=j)
            gs[j].add([i],w/total,'REPLACE')
    o.parent=rig
    a=o.modifiers.new('Avatar Skeleton','ARMATURE');a.object=rig
def skin_source(body):
    vs=[body.matrix_world@v.co for v in body.data.vertices]
    names=[g.name for g in body.vertex_groups]
    weights=[[(names[g.group],g.weight) for g in v.groups] for v in body.data.vertices]
    return vs,weights
def add_uv(obj):
    uv=obj.data.uv_layers.new(name='TexCoord')
    for p in obj.data.polygons:
        n=p.normal; front=abs(n.y)>=abs(n.x)*.78
        for li in p.loop_indices:
            v=obj.data.vertices[obj.data.loops[li].vertex_index].co
            uv.data[li].uv=((v.x if front else v.y)*18, v.z*18 + (v.y*18 if abs(n.z)>.85 else 0))
def garment(body,rig,gender,style):
    vs,ws=skin_source(body)
    transform=body.matrix_world.to_3x3().inverted().transposed()
    normals=[(transform@v.normal).normalized() for v in body.data.vertices]
    bones=rig.data.bones
    bx=lambda b:(rig.matrix_world@bones[b].head_local).x
    bz=lambda b:(rig.matrix_world@bones[b].head_local).z
    hip=bz('Hips'); neck=bz('Neck')
    shoulder=max(abs(bx('L_UpperArm')),abs(bx('R_UpperArm')))
    elbow=max(abs(bx('L_Forearm')),abs(bx('R_Forearm')))
    wrist=max(abs(bx('L_Hand')),abs(bx('R_Hand')))
    def weight(fi, keys):
        return sum(sum(w for n,w in ws[i] if any(k.lower() in n.lower() for k in keys)) for i in fi)/len(fi)
    def region(fi):
        p=sum((vs[i] for i in fi),Vector())/len(fi)
        x,y,z=p; ax=abs(x)
        upper=weight(fi,['upperarm','clavicle'])
        fore=weight(fi,['forearm'])
        hand=weight(fi,['hand','thumb','finger','index','ring','pinky','middle'])
        is_sleeve=ax>shoulder*.81 and (upper+fore)>.40 and z>hip+.02
        if style=='sweater':cover=is_sleeve and hand<.43 and ax<wrist+.009
        elif style=='formal' and gender=='M':cover=is_sleeve and hand<.4 and ax<wrist+.003
        else:cover=is_sleeve and ax < max(shoulder+.05,(shoulder+elbow)*.5) and fore<.17
        neckcut=neck-.022-(.042 if y < -.026 else 0)
        if style=='sport':neckcut-=.033
        upper_base=hip-.13 if style!='formal' or gender=='M' else hip-.035
        if cover or (z>upper_base and z<neckcut and not is_sleeve and hand<.25 and ax<shoulder+.092):
            return 0
        if z>hip-.08:return None
        if z<.115 and style!='formal':
            return 3
        bottom=bz('L_Shin')+.04 if style=='sport' else .095
        if z>bottom and not (style=='formal' and gender=='F'):
            return 1
        return None
    groups=defaultdict(list)
    for poly in body.data.polygons:
        fi=tuple(poly.vertices)
        kind=region(fi)
        if kind is not None:groups[kind].append(fi)
    colors=swatches[style]
    upper=material_variant(fabric,style,colors[0]); low=material_variant(fabric,style+'_Lower',tuple(t*.52 for t in colors[0]))
    seam=material_variant(trim,style,colors[1])
    v=[]; f=[]; tags=[]; ww=[]
    for kind,faces in groups.items():
        edges=Counter(tuple(sorted((a,b))) for face in faces for a,b in zip(face,face[1:]+face[:1]))
        border={i for e,c in edges.items() if c==1 for i in e}
        ids={}
        for face in faces:
            for i in face:
                if i not in ids:
                    ids[i]=len(v);p=vs[i]
                    d=[.013,.018,.012,.014][kind]
                    if style=='sweater':d+=.008
                    if i in border:d+=.004
                    d+=.0023*sin(p.z*63+3*p.y)*sin(p.x*19+p.y*23)
                    v.append(p+normals[i]*d);ww.append(ws[i])
            f.append(tuple(ids[i] for i in face));tags.append(2 if sum(i in border for i in face)>=2 else kind)
        # Seal clothing boundaries with short inward hems; preserves normals across bends.
        inner={}
        for (a,b),c in edges.items():
            if c==1:
                for i in (a,b):
                    if i not in inner:inner[i]=len(v);v.append(v[ids[i]]-normals[i]*.008);ww.append(ws[i])
                f.append((ids[b],ids[a],inner[a],inner[b]));tags.append(2)
    if style=='formal' and gender=='F':
        # Tailored A-line skirt with faint curved box pleats.
        rings=19; around=60
        ztop=hip-.035
        sample=[p for p in vs if abs(p.z-(hip-.095))<.035]
        rx=max((abs(p.x) for p in sample),default=.16)+.022
        ylo=min((p.y for p in sample),default=-.11);yhi=max((p.y for p in sample),default=.11)
        cy=(yhi+ylo)/2;ry=(yhi-ylo)/2+.018
        first=len(v)
        for row in range(rings):
            t=row/(rings-1)
            for k in range(around):
                a=k*2*pi/around
                pleat=(.001+.009*t)*cos(a*12)+.004*t*sin(a*5)
                v.append(Vector(((rx+.092*t+pleat)*cos(a),cy+(ry+.045*t+pleat)*sin(a),ztop-.44*t+.008*t*sin(a*3))))
                l=(1-cos(a))/2
                ww.append([('Hips',1-t*.43),('L_Thigh',t*.43*l),('R_Thigh',t*.43*(1-l))])
        for j in range(rings-1):
            for k in range(around):
                l=(k+1)%around
                f.append((first+j*around+k,first+(j+1)*around+k,first+(j+1)*around+l,first+j*around+l))
                tags.append(2 if j in (0,rings-2) else 0)
    o=meshobj(f'Outfit_{gender}_{style}',v,f,[upper,low,seam,shoes])
    for p,ix in zip(o.data.polygons,tags):p.material_index=ix
    add_uv(o);use_weights(o,rig,ww)
    return o
def hairstyle(body,rig,gender,style):
    vs,_=skin_source(body)
    head_top=max(v.z for v in vs)
    headbase=head_top-.214
    top=[v for v in vs if v.z>head_top-.159 and abs(v.x)<.14]
    rx=max((abs(v.x) for v in top),default=.083)
    ymin=min((v.y for v in top),default=-.075); ymax=max((v.y for v in top),default=.09)
    cy=(ymin+ymax)*.5+.011; depth=(ymax-ymin)*.5
    rx=max(.076,min(.105,rx)); depth=max(.079,min(.117,depth))
    zc=head_top-.113
    rng=random.Random(243+HAIRS.index(style))
    W=80;H=31
    length={'Crop':0.,'Sweep':.018,'Bob':.115,'Tied':.042}[style]
    def f(a,t,clump=0):
        front=max(0.,-sin(a));side=abs(cos(a))
        theta=(1.87-.70*front+.23*side+min(.75,length*4)*(1-front))*t
        swell={'Crop':.005,'Sweep':.013,'Bob':.012,'Tied':.009}[style]
        arch=sin(theta)
        ripple=(.0018*sin(a*13+t*3)+.00085*sin(a*29-t*9))*arch
        part=math.exp(-((cos(a+.23)+.23)/.055)**2)*front
        lift=(.014 if style=='Sweep' else .006)*sin(a+1.6)*sin(pi*t)**2
        sidecurl=.009*length*10*sin(a*9+t*8)*t*t
        z=zc+(.119+swell)*cos(theta)+lift-.0019*part*sin(pi*t)-length*max(0.,(t-.57)/.43)**1.4*(1-front**3)
        if style=='Sweep':z-=.016*max(0.,sin(a*1.7+.6))*front*t**3
        rr=arch*(1+(length*2)*max(0.,t-.7))
        return Vector(((rx+swell+ripple+clump)*rr*cos(a)+lift*.47,cy+(depth+swell+ripple+clump)*rr*sin(a)+sidecurl,z+clump*.45))
    v=[Vector((0,cy,zc+.122+(.01 if style=='Sweep' else 0)))];fs=[]
    for j in range(1,H+1):
        for k in range(W):v.append(f(k*2*pi/W,j/H))
    for k in range(W):fs.append((0,1+k,1+(k+1)%W))
    for j in range(H-1):
        for k in range(W):
            a=1+j*W+k;b=1+j*W+(k+1)%W;fs.append((a,a+W,b+W,b))
    # Thin sculpted locks trace the growth direction; shader tint remains editable.
    for k in range(66):
        a=k*2*pi/66+rng.uniform(-.026,.026); start=rng.uniform(.10,.52); end=rng.uniform(.80,1.015)
        base=len(v);w=rng.uniform(.014,.045);sway=rng.uniform(-.20,.20)
        for j in range(12):
            q=j/11;t=start+(end-start)*q
            c=a+sway*sin(q*2.7)+(0.23*q if style=='Sweep' else 0)
            for r in (-1,0,1):
                v.append(f(c+r*w*(.22+.78*sin(pi*q)**.65),t,.0023*sin(pi*q)*int(r==0)+.001))
        for j in range(11):
            for r in (0,1):
                e=base+j*3+r;fs.append((e,e+3,e+4,e+1))
    if style=='Tied':
        for j in range(13):
            for k in range(24):
                t=j/12;a=k*2*pi/24
                rx=.025*(.26+.74*sin((t*.91+.08)*pi))
                v.append(Vector((rx*cos(a)+.025*t,cy+depth*(.83+t*.35)+rx*.65*sin(a),zc+.053-.17*t)))
        start=len(v)-13*24
        for j in range(12):
            for k in range(24):
                a=start+j*24+k;b=start+j*24+(k+1)%24;fs.append((a,a+24,b+24,b))
    o=meshobj(f'Hair_{gender}_{style}',v,fs,[hair]);add_uv(o)
    use_weights(o,rig,[[('Head',1)]]*len(v))
    # Stabilize direction for capped surfaces regardless of source-body normals.
    import bmesh
    bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(o.data);bm.free()
    col=o.data.color_attributes.new(name='HairTone',type='BYTE_COLOR',domain='POINT')
    for i,p in enumerate(v):
        a=atan2(p.y-cy,p.x); shade=.79+.11*sin(a*19+p.z*35)+.06*sin(a*31-p.z*47)+.035*sin(a*61)
        col.data[i].color=(shade,shade*.985,shade*.966,1)
    o.data.color_attributes.active_color=col
    return o
def make(body,rig,gender):
    return [garment(body,rig,gender,x) for x in MODELS]+[hairstyle(body,rig,gender,x) for x in HAIRS]
if __name__=='__main__':
    OUT=os.path.abspath(sys.argv[sys.argv.index('--')+1]);os.makedirs(OUT,exist_ok=True)
    for body in [o for o in bpy.data.objects if o.name in {'Female_Body','Male_Body'}]:
        rig=next(m.object for m in body.modifiers if m.type=='ARMATURE')
        make(body,rig,'F' if body.name.startswith('Female') else 'M')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'wardrobe.blend'),compress=True)
