"""Blender-authored wardrobe, bob roots and ocular surfaces for the portrait export."""
from collections import Counter, defaultdict
from math import atan2, cos, pi, sin
from random import Random

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def smooth(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def material(name, color, roughness, attribute=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*color, 1)
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = roughness
    if attribute:
        n = m.node_tree.nodes.new('ShaderNodeVertexColor')
        n.layer_name = attribute
        m.node_tree.links.new(n.outputs['Color'], bs.inputs['Base Color'])
    return m, bs


def mesh(name, verts, faces, mat, colors=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    data.update()
    out = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(out)
    for f in data.polygons:
        f.use_smooth = True
    if colors is not None:
        col = data.color_attributes.new(name='Fiber', type='FLOAT_COLOR', domain='POINT')
        col.data.foreach_set('color', np.array(colors, dtype=np.float32).ravel())
    return out


class BodySurface:
    def __init__(self, obj):
        obj.data.calc_loop_triangles()
        self.obj = obj
        self.p = [v.co.copy() for v in obj.data.vertices]
        self.faces = [tuple(t.vertices) for t in obj.data.loop_triangles]
        self.tree = BVHTree.FromPolygons(self.p, self.faces, all_triangles=True)

    def weights(self, point, face):
        a,b,c = [self.p[i] for i in self.faces[face]]
        d,e,g = b-a,c-a,point-a
        dd,de,ee = d.dot(d),d.dot(e),e.dot(e)
        det = max(dd*ee-de*de, 1e-16)
        u = (ee*g.dot(d)-de*g.dot(e))/det
        v = (dd*g.dot(e)-de*g.dot(d))/det
        weights = defaultdict(float)
        for i,w in zip(self.faces[face], [1-u-v,u,v]):
            for group in self.obj.data.vertices[i].groups:
                weights[self.obj.vertex_groups[group.group].name] += max(w,0)*group.weight
        return weights


def weights_at(obj, i):
    return {obj.vertex_groups[g.group].name:g.weight for g in obj.data.vertices[i].groups}


def weights_set(obj, i, weights):
    for g in list(obj.data.vertices[i].groups):
        obj.vertex_groups[g.group].remove([i])
    weights = sorted(weights.items(),key=lambda kv:-kv[1])[:4]
    total = max(sum(w for _,w in weights),1e-8)
    for name,w in weights:
        if w<1e-6:
            continue
        grp=obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
        grp.add([i], w/total, 'REPLACE')


def welded(ob):
    p=np.array([tuple(v.co) for v in ob.data.vertices])
    _, first, inv=np.unique(np.rint(p*100000).astype(np.int32),axis=0,return_index=True,return_inverse=True)
    links=[set() for _ in first]
    edge=Counter()
    for poly in ob.data.polygons:
        for i,j in poly.edge_keys:
            a,b=inv[i],inv[j]
            if a==b:continue
            links[a].add(b);links[b].add(a);edge[tuple(sorted((a,b)))]+=1
    border=defaultdict(set)
    for (a,b),c in edge.items():
        if c==1:
            border[a].add(b);border[b].add(a)
    loops=[]
    while border:
        a=next(iter(border))
        path=[]
        while a in border:
            path.append(a)
            nexts=sorted(n for n in border.pop(a) if n in border)
            if not nexts:break
            a=nexts[0]
        loops.append(path)
    return p[first],first,inv,links,loops


def lengthen_mira(outfit,surface):
    def shirt():
        p,first,inv,links,loops=welded(outfit)
        hem=max((l for l in loops if 1.16 < p[l,2].min() < 1.29),key=len)
        top=set(hem);pending=list(hem)
        while pending:
            for j in links[pending.pop()]:
                if j not in top:top.add(j);pending.append(j)
        return p,first,inv,hem,top
    p,first,inv,hem,top=shirt()
    bm=bmesh.new()
    bm.from_mesh(outfit.data);bm.verts.ensure_lookup_table()
    edges=[e for e in bm.edges if all(inv[v.index] in top and v.co.z<1.383 for v in e.verts)]
    bmesh.ops.subdivide_edges(bm,edges=edges,cuts=1,use_grid_fill=True)
    bm.to_mesh(outfit.data);bm.free();outfit.data.update()
    p,first,inv,hem,top=shirt()
    # Isolate the shirt topology from the trousers and UV-duplicate seams.
    assert len(top)<len(p) and len(hem)>12
    edit={}
    mesh_pos=[v.co.copy() for v in outfit.data.vertices]
    trouser_faces=[list(f.vertices) for f in outfit.data.polygons if max(mesh_pos[k].z for k in f.vertices)<1.02]
    pants=BVHTree.FromPolygons(mesh_pos,trouser_faces,all_triangles=False)
    for i in sorted(top):
        x,y,z=p[i]
        t=1-smooth(1.244,1.376,z)
        if t<1e-5:continue
        origin=Vector((0,-.042,z+( .927+.009*cos(atan2(y+.042,x)*2)-z)*t))
        rd=Vector((x,y+.042,0)).normalized()
        hit,n,face,_=surface.tree.ray_cast(origin+rd*.37,-rd,.37)
        if hit is None:
            higher=Vector((0,-.042,max(.986,origin.z)))
            hit,n,face,_=surface.tree.ray_cast(higher+rd*.37,-rd,.37)
        if hit is None:
            hit,n,face,_=surface.tree.find_nearest(origin+rd*.13)
        body_radius=(hit-origin).dot(rd)
        original=(Vector((x,y,z))-Vector((0,-.042,z))).dot(rd)
        clearance=(.009+.006*smooth(1.12,1.31,origin.z))*smooth(0,.26,t)
        radius=max(original*(1-t)+body_radius*t,body_radius+clearance)
        if origin.z<1.002:
            cloth,_,_,_=pants.ray_cast(origin+rd*.37,-rd,.36)
            if cloth is not None:radius=max(radius,(cloth-origin).dot(rd)+.008)
        new=origin+rd*float(radius)
        wt=weights_at(outfit,first[i]);skin=surface.weights(hit,face)
        mix=smooth(0,.54,t)*.98
        w={k:(1-mix)*wt.get(k,0)+mix*skin.get(k,0) for k in wt.keys()|skin.keys()}
        edit[i]=(new,w)
    assert len(edit)>45 and all(i in edit for i in hem),(len(edit), len(hem), p[[i for i in hem if i not in edit]].round(4).tolist(),len(top))
    for v in outfit.data.vertices:
        val=edit.get(inv[v.index])
        if val:
            v.co=val[0];weights_set(outfit,v.index,val[1])
    outfit.data.update()
    # The fully covered skin is a proxy, not a second animated cloth layer.
    # Give the fitted top clearance under high shoulder lifts. Leave all
    # exposed skin above the neck opening and below the shirt unchanged.
    for v in surface.obj.data.vertices:
        x,y,z=v.co
        covered=smooth(1.079,1.164,z)*(1-smooth(1.344,1.388,z))
        covered*=smooth(.055,.107,-y)*(1-smooth(.153,.201,abs(x)))
        v.co.y+=float(.040*covered)
    surface.obj.data.update()
    return {'hemBeforeM':round(float(p[hem,2].min()),4),
            'hemAfterM':round(min(edit[i][0].z for i in hem),4),'hemVertices':len(hem)}


def bind_collar(outfit,surface):
    p,first,inv,links,loops=welded(outfit)
    ring=next(l for l in loops if p[l,2].min()>1.39 and np.abs(p[l,0]).max()<.10)
    assert len(ring)>28
    original=p[ring].copy()
    s=original.copy()
    # Tangentially fair the actual welded collar. The shallow front arc
    # follows the collarbones while preserving the original shoulder fit.
    for _ in range(7):
        s=.58*s+.21*np.roll(s,1,axis=0)+.21*np.roll(s,-1,axis=0)
    s[:,2]-=.011*smooth(.031,.063,-s[:,1])*(1-smooth(.015,.059,abs(s[:,0])))
    where={i:k for k,i in enumerate(ring)}
    radials=[];ring_weights=[];sections=[]
    # Draft the full rounded cross-section from the torso instead of using
    # the alternating triangle directions of the stock cut neckline.
    cross=[(-.0008,.0010),(.0010,.0027),(.0040,.0036),(.0078,.0033),(.0119,.0028),(.0160,.0013)]
    def seat(pt,rd,clearance):
        axis=Vector((0,-.014,pt.z))
        hit,_,fi,_=surface.tree.ray_cast(axis+rd*.25,-rd,.24)
        if hit is None:return pt,None
        offset=(hit-pt).dot(rd)
        return pt+rd*max(0.,offset+clearance),surface.weights(hit,fi)
    for j,i in enumerate(ring):
        pt=Vector(s[j])
        tangent=Vector(s[(j+1)%len(ring)]-s[j-1]).normalized()
        radial=Vector((pt.x,pt.y+.014,0)).normalized()
        along=radial*.57+Vector((0,0,-.82))
        along=(along-tangent*tangent.dot(along)).normalized()
        pt,skin=seat(pt,radial,.0050)
        wt=weights_at(outfit,first[i])
        if skin:
            wt={k:wt.get(k,0)*.35+skin.get(k,0)*.65 for k in wt.keys()|skin.keys()}
        ring_weights.append(wt);radials.append(radial)
        sections.append([seat(pt+along*w+radial*h,radial,.0044)[0] for w,h in cross])
    # Join the outer edge exactly to the existing tee, using identical
    # weights on both sides so no gap opens under head or shoulder motion.
    dif=np.array([tuple(row[-1]) for row in sections])-original
    for v in outfit.data.vertices:
        i=inv[v.index]
        if i in where:
            j=where[i]
            v.co=sections[j][-1];weights_set(outfit,v.index,ring_weights[j])
        else:
            local=[where[j] for j in links[i] if j in where]
            if local:v.co+=Vector(dif[local].mean(axis=0))*.40
    outfit.data.update()
    for m in outfit.data.materials:
        if 'Tee' in m.name:
            m.use_backface_culling=True
            bs=m.node_tree.nodes.get('Principled BSDF')
            bs.inputs['Specular IOR Level'].default_value=.22
    mat,bs=material('Marko • ribbed crew-neck binding',(.090,.186,.305),.84,'Fiber')
    bs.inputs['Specular IOR Level'].default_value=.16
    mat.use_backface_culling=True
    group=[];vs=[];fs=[];rgb=[]
    rows=len(cross)
    for i,section in enumerate(sections):
        for j,v in enumerate(section):
            vs.append(v);group.append(ring_weights[i])
            grain=(.90,.98,1.04,1.03,.96,.91)[j]*(1+.026*cos(i*2.99))
            rgb.append((.090*grain,.186*grain,.305*grain,1))
    for i in range(len(ring)):
        for j in range(rows-1):
            a=i*rows+j;b=((i+1)%len(ring))*rows+j
            face=(a,b,b+1,a+1)
            if (vs[b]-vs[a]).cross(vs[a+1]-vs[a]).dot(radials[i])<0:face=face[::-1]
            fs.append(face)
    collar=mesh('Marko_Crewneck_Binding',vs,fs,mat,rgb)
    for i,w in enumerate(group):weights_set(collar,i,w)
    return collar,len(ring)


def fill_bob_roots(surface):
    # This is a strictly opaque underlayer seated on the actual skull, not
    # a plane floating over the forehead. The original bob remains above it.
    mat,bs=material('Mira • chestnut root fibers',(.027,.014,.011),.82,'Fiber')
    bs.inputs['Specular IOR Level'].default_value=.24
    vs=[];fs=[];colors=[]
    count,rows=122,14
    def hairline(x):
        return 1.706 - .076*smooth(.009,.061,abs(x-.004)) + .0021*sin(120*x+.4)
    def scalp(x,z,lift):
        start=Vector((x,-.270,z))
        hit,normal,_,_=surface.tree.ray_cast(start,Vector((0,1,0)),.28)
        if hit is None:
            raise RuntimeError(f'No forehead surface at {x}, {z}')
        return hit+normal*lift
    for i in range(count):
        x0=-.058+.120*i/(count-1)
        for j in range(rows):
            f=j/(rows-1)
            x=x0+(x0-.003)*.08*sin(pi*f)
            z=hairline(x0)+f*(1.730-.015*smooth(.016,.070,abs(x0))-hairline(x0))
            p=scalp(x,z,.0027+.00055*sin(x*2100+f*2.6))
            v=.83+.11*sin(x0*2870+f*2)+.08*cos(x0*4910+f*5)+.07*sin(x0*630)
            vs.append(p);colors.append((.026*v,.0138*v,.0119*v,1))
    for i in range(count-1):
        for j in range(rows-1):
            a=i*rows+j
            fs.append((a,a+rows,a+rows+1,a+1))
    rng=Random(1702)
    for i in range(107):
        xx=-.049+.103*i/106+rng.uniform(-.00032,.00032)
        zz=hairline(xx)
        length=rng.uniform(.0018,.0043)
        width=rng.uniform(.00022,.0007)
        drift=(1 if xx>.004 else -1)*rng.uniform(.0004,.0025)
        v=rng.uniform(.8,1.34);base=len(vs)
        for t in (0.,.42,.77,1.):
            for side in (-1,1):
                p=scalp(xx+t*drift+side*width*(1-.96*t),zz+.0032-(length+.0032)*t,.0035-.00035*t)
                vs.append(p);colors.append((.032*v,.0168*v,.0139*v,1))
        for k in range(3):fs.append((base+2*k,base+2*k+1,base+2*k+3,base+2*k+2))
    return mesh('Mira_Bob_Root_Underlay',vs,fs,mat,colors)


def eyes_v2(obj, handle, out):
    """Build matching ocular spheres and bake one low-res, radial iris atlas.
    The optical axis is calibrated to a camera 0.9 m away (not inward yaw
    copied from the old static texture). Mesh and UVs move together in ARKit.
    """
    source=np.array([tuple(v.co) for v in obj.data.vertices])
    name=obj.name
    obj.name += "_Source"
    mat,bs=material(handle+' • iris and sclera',(.85,.82,.77),.45)
    bs.inputs['Specular IOR Level'].default_value=.27
    # A gentler wet surface, plus one subdued window catchlight that does
    # not depend on the host app having an environment map.
    bs.inputs['Coat Weight'].default_value=.08
    bs.inputs['Coat Roughness'].default_value=.26
    dim=208
    y,x=np.meshgrid(np.linspace(-1,1,dim),np.linspace(-1,1,dim),indexing='ij')
    rad=np.hypot(x,y)
    a=np.arctan2(y,x)
    lim=.455
    streak=.52+(.16*np.sin(71*a+9*rad)+.11*np.sin(109*a-14*rad)+.09*np.cos(48*a+22*rad)+.08*np.sin(29*a-21*rad))
    if handle=='mira':
        dark=np.array([.032,.073,.060]);light=np.array([.19,.25,.154])
    else:
        dark=np.array([.057,.029,.015]);light=np.array([.29,.17,.072])
    iris=dark+(light-dark)*streak[...,None]
    iris+=np.exp(-((rad-.213)/.071)**2)[...,None]*np.array([.047,.024,.004])
    iris*=1-.56*smooth(.389,.46,rad)[...,None]
    iris=iris*smooth(.144,.16,rad)[...,None]+(1-smooth(.144,.16,rad))[...,None]*np.array([.011,.010,.009])
    sclera=(1-.31*smooth(.47,.99,rad))[...,None]*np.array([.79,.746,.692])
    sclera+=smooth(.54,1.,np.abs(x))[...,None]*np.array([.055,-.065,-.076])
    rgb=iris*(1-smooth(lim-.009,lim+.009,rad))[...,None]+sclera*smooth(lim-.009,lim+.009,rad)[...,None]
    g=.42*np.exp(-((x+.145)/.046)**2-((y-.174)/.054)**2)
    rgb=rgb*(1-g[...,None])+g[...,None]*np.array([.88,.93,.97])
    rgba=np.ones((dim,dim,4),dtype=np.float32)
    rgba[:,:,:3]=rgb
    im=bpy.data.images.new(handle+' radial iris',width=dim,height=dim,alpha=False)
    im.colorspace_settings.name='sRGB'
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw=str(out/(handle+'-iris.png'));im.file_format='PNG';im.save();im.pack()
    t=mat.node_tree.nodes.new('ShaderNodeTexImage');t.image=im
    mat.node_tree.links.new(t.outputs['Color'],bs.inputs['Base Color'])

    vs=[];faces=[];uv=[]
    n=28;m=13
    for sign in (-1,1):
        p=source[source[:,0]*sign>0]
        centre=(p.min(0)+p.max(0))/2
        radius=(p.max(0)-p.min(0))/2
        direct=Vector((-centre[0],-.9,.011)).normalized()
        rot=Vector((0,-1,0)).rotation_difference(direct)
        base=len(vs)
        def add(theta,phi):
            side=sin(theta)*cos(phi);up=sin(theta)*sin(phi)
            d=Vector((side*radius[0],-cos(theta)*radius[1],up*radius[2]))
            vs.append(Vector(centre)+rot@d)
            uv.append((.5+.47*side,.5+.47*up))
        add(0,0)
        for ring in range(1,m):
            for k in range(n):add(pi*ring/m,2*pi*k/n)
        back=len(vs);add(pi,0)
        for k in range(n):
            l=(k+1)%n
            faces.append((base,base+1+k,base+1+l))
            for j in range(m-2):
                i=base+1+j*n
                faces.append((i+k,i+k+n,i+l+n,i+l))
            i=base+1+(m-2)*n
            faces.append((i+k,back,i+l))
    eyes=mesh(name,vs,faces,mat)
    layer=eyes.data.uv_layers.new(name='Iris radial projection')
    for loop in eyes.data.loops:layer.data[loop.index].uv=uv[loop.vertex_index]
    return eyes


def reveal_eyelids(obj,blink_delta):
    """Lift only the upper crease, then subtract that lift from blink
    displacement so lid seams still meet at full closure."""
    p=np.array([tuple(v.co) for v in obj.data.vertices])
    dy=np.array([blink_delta[0][:,1],blink_delta[1][:,1]])
    closing=dy[np.argmin(dy,axis=0),np.arange(len(p))]
    amount=np.clip(-closing*.28,0,.00155)
    amount*=smooth(1.624,1.630,p[:,2])*(1-smooth(1.643,1.651,p[:,2]))
    amount*=smooth(.013,.020,abs(p[:,0]))*(1-smooth(.042,.053,abs(p[:,0])))
    for v,d in zip(obj.data.vertices,amount):v.co.z+=d
    obj.data.update()
    return amount
