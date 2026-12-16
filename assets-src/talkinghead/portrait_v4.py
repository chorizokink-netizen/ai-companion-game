"""Blender-only finish pass: individual teeth, cheek tone and handmade hair."""
from math import cos, pi, sin
from random import Random

import bpy
import numpy as np
from mathutils import Vector

from portrait_v2 import material, mesh, smooth, welded


def finish_dentition(teeth, open_delta):
    """20 discrete crowns and two internal gingival bands, all on the original rig."""
    points, _, vertex_map, links, _ = welded(teeth)
    seen=set()
    component_data={}
    crowns=gums=0
    material=teeth.data.materials[0]
    bs=material.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=.57
    bs.inputs['Specular IOR Level'].default_value=.19
    col=teeth.data.color_attributes.new(name='Dental enamel and gingiva',type='FLOAT_COLOR',domain='POINT')
    node=material.node_tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name=col.name
    material.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
    rng=Random(7135)
    for k in range(len(points)):
        if k in seen:continue
        queue=[k];indices=[]
        while queue:
            i=queue.pop()
            if i in seen:continue
            seen.add(i);indices.append(i);queue.extend(links[i]-seen)
        p=points[indices];c=p.mean(0)
        if len(p)<=30:
            gums+=1
            color=(.067,.014,.017,1.)
            for i in indices:component_data[i]=(Vector(points[i]),color)
            continue
        crowns+=1
        originals=np.flatnonzero(np.isin(vertex_map,indices))
        lower=np.median(open_delta[originals,2])<-.006
        width=max(abs(p[:,0]-c[0]))
        tint=rng.uniform(.91,1.055)*(.95 if lower else 1)
        for i in indices:
            x,y,z=points[i]
            offset=x-c[0]
            seam=float(smooth(.50,.99,abs(offset)/max(width,.001)))
            tip=float(smooth(.00015,.0022, (z-c[2])*(1 if lower else -1)))
            enamel=(.462+.054*tip)*tint*(1-.17*seam)
            rgb=(enamel,enamel*(.844+.032*tip),enamel*(.685+.055*tip),1.)
            # Small separations in the actual geometry, not painted lines.
            component_data[i]=(Vector((c[0]+offset*.899,y,c[2]+(z-c[2])*.982)),rgb)
    for v in teeth.data.vertices:
        v.co,rgb=component_data[vertex_map[v.index]]
        col.data[v.index].color=rgb
    teeth.data.update()
    assert crowns==20 and gums==2,(crowns,gums)
    return {'distinctCrowns':crowns,'gingivalBands':gums}


def pack_image(name,data,out,normal=False):
    h,w,_=data.shape
    image=bpy.data.images.new(name,width=w,height=h,alpha=not normal)
    image.colorspace_settings.name='Non-Color' if normal else 'sRGB'
    image.pixels.foreach_set(np.asarray(data,dtype=np.float32).ravel())
    image.filepath_raw=str(out/(name+'.png'))
    image.file_format='PNG';image.save();image.pack()
    return image


def face_atlas_xyz(ob,w,h):
    """Rasterize the existing UVs into model-space, with a six-pixel island gutter."""
    data=ob.data
    data.calc_loop_triangles()
    uv=data.uv_layers.active.data
    p=np.array([tuple(v.co) for v in data.vertices])
    out=np.full((h,w,3),0.,dtype=np.float32)
    coverage=np.zeros((h,w),dtype=bool)
    front_prior=np.full((h,w),-10.,dtype=np.float32)
    for tri in data.loop_triangles:
        q=p[list(tri.vertices)]
        if min(q[:,2])>1.753 or max(q[:,2])<1.485 or min(q[:,1])>-.060:continue
        t=np.array([tuple(uv[i].uv) for i in tri.loops])*[w,h]-.5
        mn=np.maximum(np.floor(t.min(0)).astype(int),0)
        mx=np.minimum(np.ceil(t.max(0)).astype(int),[w-1,h-1])
        if (mx<mn).any():continue
        xx,yy=np.meshgrid(np.arange(mn[0],mx[0]+1),np.arange(mn[1],mx[1]+1))
        a=t[1]-t[0];b=t[2]-t[0]
        det=a[0]*b[1]-a[1]*b[0]
        if abs(det)<.00001:continue
        u=((xx-t[0,0])*b[1]-(yy-t[0,1])*b[0])/det
        v=(a[0]*(yy-t[0,1])-a[1]*(xx-t[0,0]))/det
        r=q[0]+u[...,None]*(q[1]-q[0])+v[...,None]*(q[2]-q[0])
        ok=(u>=-.001)&(v>=-.001)&(u+v<=1.001)
        rank=-r[...,1]
        ok&=rank>front_prior[yy,xx]
        out[yy[ok],xx[ok]]=r[ok];coverage[yy[ok],xx[ok]]=True
        front_prior[yy[ok],xx[ok]]=rank[ok]
    for _ in range(6):
        prior=coverage.copy()
        for ax,delta in ((0,-1),(0,1),(1,-1),(1,1)):
            avail=np.roll(prior,delta,axis=ax)&~coverage
            out[avail]=np.roll(out,delta,axis=ax)[avail];coverage[avail]=True
    assert coverage.sum()>3000
    return out,coverage


def finish_mira_skin(body,skin,out):
    base=next(n for n in skin.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    node=base.inputs['Base Color'].links[0].from_node
    image=node.image
    w,h=image.size
    rest,uv=face_atlas_xyz(body,w,h)
    x,depth,y=np.moveaxis(rest,-1,0);d=-depth
    a=np.abs(x)
    ga=lambda value,c,r:np.exp(-((value-c)/r)**2)
    face=smooth(.099,.136,d)*smooth(1.499,1.552,y)*uv
    eye=ga(a,.032,.026)*ga(y,1.636,.012)
    lip=ga(a,.001,.030)*ga(y,1.569,.010)
    cheeks=ga(a,.046,.023)*ga(y,1.603,.018)*face*(1-.80*eye)*(1-.70*lip)
    nose=ga(a,.001,.022)*ga(y,1.599,.015)*face*.29
    contour=ga(a,.054,.021)*ga(y,1.570+.25*(a-.047),.0125)*face*(1-.86*lip)
    fine=np.random.default_rng(7441)
    # Pore pits are painted at atlas resolution in Blender; subtle low-high
    # variation remains readable even under a diffuse-only viewer.
    def pits(cell,seed):
        x1=np.arange(w)[None,:]/cell
        y1=np.arange(h)[:,None]/cell
        grid=np.random.default_rng(seed).uniform(.24,.76,size=(int(y1.max())+2,int(x1.max())+2,2))
        xr=x1.astype(int);yr=y1.astype(int)
        phase=grid[yr,xr]
        rr=((x1%1-phase[...,0])/.150)**2+((y1%1-phase[...,1])/.188)**2
        return np.exp(-rr)
    porc=pits(3.55,741)*.72+pits(6.7,742)*.28
    micro=(1-.81*eye)*(1-.86*lip)*face
    rgba=np.empty((h,w,4),dtype=np.float32)
    image.pixels.foreach_get(rgba.ravel())
    warm=np.minimum(1,(cheeks+nose)*.84)
    mod=np.stack((1+.145*warm-.095*contour,1-.133*warm-.150*contour,1-.082*warm-.101*contour),-1)
    material_grain=(1+micro*(-.054*porc+.011*fine.standard_normal((h,w))))
    rgba[:,:,:3]=np.clip(rgba[:,:,:3]*mod*material_grain[...,None],0,1)
    node.image=pack_image('mira-v4-skin-color',rgba,out)
    # Sparse detail normal: a small flat atlas outside the portrait,
    # leaving existing body areas untouched and compressing efficiently.
    dy,dx=np.gradient(-porc*.26*micro)
    norm=np.stack((-dx,-dy,np.ones_like(dx)),axis=-1)
    norm/=np.linalg.norm(norm,axis=-1,keepdims=True)
    pixels=np.ones((h,w,4),dtype=np.float32);pixels[:,:,:3]=norm*.5+.5
    nm=pack_image('mira-v4-skin-pores',pixels,out,True)
    tex=skin.node_tree.nodes.new('ShaderNodeTexImage');tex.image=nm
    normal=skin.node_tree.nodes.new('ShaderNodeNormalMap')
    normal.inputs['Strength'].default_value=.45
    skin.node_tree.links.new(tex.outputs['Color'],normal.inputs['Color'])
    skin.node_tree.links.new(normal.outputs['Normal'],base.inputs['Normal'])
    return {'cheekTexels':int((cheeks>.24).sum()),'normalSize':w}


def hairline(x,female):
    if female:
        # Rounded shallow curve, small side part, and softer temples.
        return 1.695-.046*float(smooth(.014,.059,abs(x-.004)))+.0037*sin(91*x+.34)+.0016*sin(218*x)
    return 1.708-.038*float(smooth(.017,.072,abs(x+.002)))+.00145*sin(177*x+.7)+.00085*sin(306*x)


def recess_original_edge(hair,female):
    """Keep accepted back/side style and tuck only front alpha tips."""
    weight=[]
    for v in hair.data.vertices:
        x,y,z=v.co
        w=float(smooth(.100,.124,-y)*(1-smooth(.047 if female else .059,.065 if female else .078,abs(x))))
        w*=float(smooth(1.625 if female else 1.654,1.649 if female else 1.672,z)*(1-smooth(1.717,1.735,z)))
        fade=float(smooth(hairline(x,female)+.0023,hairline(x,female)+.0085,z))
        weight.append(1-w*(1-fade))
    layer=hair.data.color_attributes.active_color
    indices=range(len(hair.data.vertices)) if layer.domain=='POINT' else [q.vertex_index for q in hair.data.loops]
    touched=0
    for i,vi in enumerate(indices):
        if weight[vi]>.999:continue
        c=layer.data[i].color;c[3]*=weight[vi];layer.data[i].color=c
        touched+=1
    assert touched>20
    hair.data.update()
    return touched


def finish_hairline(surface,female):
    mat,bs=material(('Mira' if female else 'Marko')+' • hairline fibers',(.027,.014,.011),.90,'Fiber')
    mat.surface_render_method='BLENDED'
    attr=next(n for n in mat.node_tree.nodes if n.type=='VERTEX_COLOR')
    mat.node_tree.links.new(attr.outputs['Alpha'],bs.inputs['Alpha'])
    bs.inputs['Specular IOR Level'].default_value=.14
    mat.use_backface_culling=True
    v=[];f=[];rgb=[]
    def on_scalp(x,z,lift):
        start=Vector((x,-.275,z))
        hit,n,_,_=surface.tree.ray_cast(start,Vector((0,1,0)),.28)
        if hit is None:
            # At the outer temple use a near projected option, never a floating card.
            hit,n,_,_=surface.tree.find_nearest(Vector((x,-.113,z)))
        return hit+n*lift

    def strip(rows,get,cols=2):
        origin=len(v)
        for i in range(rows):
            t=i/(rows-1)
            for k in range(cols):
                u=k/(cols-1)
                x,z,lift,color,coverage=get(u,t)
                v.append(on_scalp(x,z,lift))
                rgb.append((*color,float(np.clip(coverage,0,1))))
        for i in range(rows-1):
            for k in range(cols-1):
                a=origin+i*cols+k
                row=(a,a+1,a+1+cols,a+cols)
                if (v[row[1]]-v[a]).cross(v[row[3]]-v[a]).y>0:row=row[::-1]
                f.append(row)
    rng=Random(46509 if female else 17581)
    width=.061 if female else .072
    pigment=np.array((.023,.0116,.0099) if female else (.026,.014,.0117))
    def cap(u,t):
        x=(2*u-1)*width
        end=hairline(x,female)-.0023 + .0007*sin(1070*x)+.0004*sin(2870*x)
        top=1.733-.016*float(smooth(.020,.072,abs(x)))
        z=end+t*(top-end)
        val=.85+.16*sin(3130*x+3*t)+.07*sin(9180*x+t)+.055*cos(400*x+2*t)
        fade=float(smooth(0,.0063,z-end)*(1-smooth(.050,width,abs(x))))
        return x,z,.0026,pigment*val,fade
    strip(22 if female else 7,cap,132 if female else 51)
    wisps=154 if female else 72
    for i in range(wisps):
        x0=width*1.82*(i+.4)/wisps-width*.91+rng.uniform(-.00042,.00042)
        z0=hairline(x0,female)
        short=rng.uniform(.0015,.0067 if female else .0052)
        drift=(1 if x0>.006 else -1)*rng.uniform(.0006,.0023)
        blade=rng.uniform(.00013,.00043)
        tone=rng.uniform(.75,1.42)
        def wisp(u,t):
            x=x0+drift*t+(u-.5)*blade*(1-.9*t)
            z=z0+.006-(short+.006)*t
            return x,z,.0029+.00070*sin(pi*t),pigment*tone,.80*(1-float(smooth(.55,1,t)))
        strip(6 if female else 4,wisp)
    if female:
        # Three separate swept locks, not a solid new fringe. Their visible
        # edges and tips use stroke-shaped alpha, with no rectangular cards.
        locks=[
            (-.033,-.027,-.040,-.051,1.728,1.692,1.670,1.653,.0069,1.09),
            (-.018,-.015,-.029,-.039,1.731,1.709,1.682,1.668,.0050,1.16),
            (.020,.037,.044,.053,1.728,1.703,1.688,1.671,.0055,.97),
            (-.021,-.006,-.010,-.026,1.734,1.713,1.684,1.672,.0057,1.24),
            (.010,.018,.024,.036,1.730,1.708,1.690,1.675,.0042,1.18),
        ]
        for roll,(a,b,c,d,za,zb,zc,zd,w,tone) in enumerate(locks):
            def lock(u,t):
                k=1-t
                x=a*k**3+3*b*k*k*t+3*c*k*t*t+d*t**3
                z=za*k**3+3*zb*k*k*t+3*zc*k*t*t+zd*t**3
                x+=(u-.5)*w*(.76+.18*sin(pi*t))*(1-float(smooth(.65,1,t))*.97)
                strands=.82+.17*cos(53*u+5*t+roll)+.11*cos(127*u-9*t)
                alpha=(1-float(smooth(.72,1,t)))*float(smooth(0,.21,min(u,1-u)))*float(smooth(0,.18,t))*.94
                return x,z,.0058+.0033*sin(pi*t),pigment*strands*tone,alpha
            strip(25,lock,13)
    name='Mira_Bob_Root_Underlay' if female else 'Marko_Crop_Soft_Edge'
    return mesh(name,v,f,mat,rgb)
