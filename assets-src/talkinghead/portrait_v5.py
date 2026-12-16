"""Blender finishing pass on the approved v4 TalkingHead portrait.

Input is the lossless import from transport.mjs. The original skeleton and
facial keys are carried through unchanged; editing is limited to shading,
groom, and areas covered by the collar.
"""
from pathlib import Path
from math import cos, pi, sin
import json
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).parent))
from portrait_v2 import BodySurface, material, mesh, smooth, welded, weights_at, weights_set
from portrait_v4 import pack_image


def shader(m):
    return next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')


def skin_finish(body,cast,out):
    m=body.data.materials[0]
    bs=shader(m)
    c=bs.inputs['Base Color'].links[0].from_node
    im=c.image
    w,h=im.size
    src=np.empty((h,w,4),dtype=np.float32);im.pixels.foreach_get(src.ravel())
    rgb=src[:,:,:3]
    luma=rgb@np.array([.2126,.7152,.0722],dtype=np.float32)
    # Counter the warm direct light in the player's diffuse renderer without
    # bleaching lip/blush contrast. Soft shoulder before the brightest texels.
    chroma=smooth(.018,.19,rgb[:,:,0]-rgb[:,:,1])
    roll=smooth(.23,.71,luma)
    old=rgb.copy()
    amount=.66 if cast=='mira' else .90
    rgb[:,:,0]=old[:,:,0]*(1-amount*(.048+.085*roll+.050*chroma))
    rgb[:,:,1]=old[:,:,1]*(1+amount*(.031-.038*roll))+.011*amount*chroma
    rgb[:,:,2]=old[:,:,2]*(1+amount*(.095-.044*roll))+.026*amount*chroma
    np.clip(rgb,0,1,out=rgb)
    c.image=pack_image(cast+'-v5-balanced-skin',src,out)
    assert c.image.colorspace_settings.name=='sRGB'
    bs.inputs['Metallic'].default_value=0.
    bs.inputs['Roughness'].default_value=.59 if cast=='mira' else .61
    bs.inputs['Emission Color'].default_value=(0,0,0,1)
    bs.inputs['Emission Strength'].default_value=0.
    normal=bs.inputs['Normal']
    if normal.is_linked:
        normal.links[0].from_node.inputs['Strength'].default_value=.42
    else:
        # Very shallow high-frequency relief from the existing baked atlas;
        # tonal variation is still in albedo for Lambert rendering.
        gray=old[::4,::4]@np.array([.2126,.7152,.0722],dtype=np.float32)
        low=sum(np.roll(gray,k,axis=a) for a,k in ((0,-2),(0,2),(1,-2),(1,2)))*.25
        hi=np.clip(gray-low,-.022,.022)
        gy,gx=np.gradient(hi*.77)
        n=np.stack((-gx,-gy,np.ones_like(gx)),axis=-1)
        n/=np.linalg.norm(n,axis=-1,keepdims=True)
        pixels=np.ones((*gray.shape,4),dtype=np.float32);pixels[:,:,:3]=n*.5+.5
        normal_map=m.node_tree.nodes.new('ShaderNodeNormalMap')
        normal_map.inputs['Strength'].default_value=.37
        tex=m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image=pack_image(cast+'-v5-skin-normal',pixels,out,True)
        m.node_tree.links.new(tex.outputs['Color'],normal_map.inputs['Color'])
        m.node_tree.links.new(normal_map.outputs[0],normal)


def bind(obj,arm):
    obj.parent=arm
    mod=obj.modifiers.new('Portrait bind','ARMATURE');mod.object=arm


def scalp_lining(surface,arm,cast):
    female=cast=='mira'
    origin=Vector((0,-.041 if female else -.049,1.66))
    brown=np.array((.014,.0068,.0051) if female else (.017,.0084,.0061))
    n,rows=(48,9) if female else (36,8)
    v=[]; rgb=[]
    for j in range(rows):
        t=j/(rows-1)
        for i in range(n):
            angle=2*pi*i/n
            front=max(0.,cos(angle))
            # The lining ends inside the existing groom, not across the
            # forehead or ears. Lower occiput and upper-helical side roots.
            rear=max(0.,-cos(angle))
            edge=(.41+.26*front**3) if female else (.25-.73*rear**.74)
            el=edge+(1.532-edge)*t
            direction=Vector((sin(angle)*cos(el),-cos(angle)*cos(el),sin(el)))
            p,norm,_,_=surface.tree.ray_cast(origin+direction*.22,-direction,.24)
            if p is None:raise RuntimeError(('scalp miss',i,j))
            v.append(p+norm*(.00120+.00090*t))
            grain=.87+.085*sin(39*angle-7*t)+.06*sin(27*angle+4*t)
            alpha=float(smooth(0.,.20,t))
            if not female:alpha*=float(smooth(.28,.65,rear))
            rgb.append((*tuple(brown*grain),alpha))
    # A non-degenerate pole closes the crown, including under the part.
    pole,nn,_,_=surface.tree.ray_cast(origin+Vector((0,0,.22)),Vector((0,0,-1)),.24)
    v.append(pole+nn*.0021);rgb.append((*tuple(brown),1.))
    f=[]
    for j in range(rows-1):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n
            f.append((a,b,b+n,a+n))
    for i in range(n):
        f.append(((rows-1)*n+i,(rows-1)*n+(i+1)%n,len(v)-1))
    # Keep normal orientations consistent even at the last ring.
    f=[q if (v[q[1]]-v[q[0]]).cross(v[q[2]]-v[q[0]]).dot(v[q[0]]-origin)>0 else tuple(reversed(q)) for q in f]
    mat,bs=material(cast.title()+' • fitted scalp lining',tuple(brown),.92,'Fiber')
    mat.use_backface_culling=True
    # Opaque coverage after the first 0.5 of the valid inner boundary.
    # This layer sits under the visible blended ends and does not add a
    # second long transparent shell around the face.
    attr=next(q for q in mat.node_tree.nodes if q.type=='VERTEX_COLOR')
    test=mat.node_tree.nodes.new('ShaderNodeMath');test.operation='GREATER_THAN'
    test.inputs[1].default_value=.5
    mat.node_tree.links.new(attr.outputs['Alpha'],test.inputs[0])
    mat.node_tree.links.new(test.outputs[0],bs.inputs['Alpha'])
    ob=mesh(cast.title()+'_Scalp_Lining',v,f,mat,rgb)
    ob.vertex_groups.new(name='Head').add(list(range(len(v))),1.,'REPLACE')
    bind(ob,arm)
    return ob


def groom_finish(groom,cast):
    m=groom.data.materials[0]
    bs=shader(m)
    # Preserve the imported glTF color-factor / vertex-color product.
    # Replace only the old hard alpha test in the imported Blender graph.
    math_nodes=[n for n in m.node_tree.nodes if n.type=='MATH']
    cut=next(n for n in math_nodes if n.operation in {'GREATER_THAN','LESS_THAN','COMPARE'})
    inputs=[l.from_socket for s in cut.inputs for l in s.links]
    if len(inputs)!=1:raise RuntimeError(('groom alpha topology',[(n.name,n.operation) for n in math_nodes],len(inputs)))
    soft=inputs[0]
    # Keep one depth-writing core at the standard .5 threshold. Use the
    # original continuous atlas coverage only on the last card rows; retaining
    # the opaque roots avoids see-through sorting bands on the crown.
    if cast=='mira':
        # The old bob included several almost coplanar cards laid across
        # the cheek. True blending exposes their flat rectangular tails.
        # Taper their coverage in model space, leaving side/back density
        # and the five accepted frontal locks untouched.
        factors=[]
        for v in groom.data.vertices:
            x,y,z=v.co
            cheek=float(smooth(1.512,1.546,z)*(1-smooth(1.620,1.648,z)))
            front=float(smooth(.083,.120,-y))
            edge=.069+.011*float(smooth(1.617,1.556,z))
            inner=1-float(smooth(edge-.012,edge+.005,abs(x)))
            factors.append(1-cheek*front*inner)
        attr=groom.data.color_attributes.active_color
        assert attr.domain=='CORNER'
        affected=0
        for loop in groom.data.loops:
            a=factors[loop.vertex_index]
            if a>.999:continue
            val=attr.data[loop.index].color
            val[3]*=a
            attr.data[loop.index].color=val
            affected+=1
        assert affected>100
        alpha=bs.inputs['Alpha']
        for l in list(alpha.links):m.node_tree.links.remove(l)
        m.node_tree.links.new(soft,alpha)
        m.surface_render_method='BLENDED'
        return {'blendedTipFaces':len(groom.data.polygons),'taperedCheekCorners':affected}
    cut.inputs[1].default_value=.5
    ends=m.copy();ends.name=m.name+' • soft tips'
    bs2=shader(ends)
    a=bs2.inputs['Alpha']
    for l in list(a.links):ends.node_tree.links.remove(l)
    ends.node_tree.links.new(ends.node_tree.nodes[soft.node.name].outputs[soft.name],a)
    ends.surface_render_method='BLENDED'
    groom.data.materials.append(ends)
    uv=groom.data.uv_layers.active.data
    tips=0
    for poly in groom.data.polygons:
        vs=[min(float(uv[j].uv.y),.99999)*3 for j in poly.loop_indices]
        if min(vs)%1>=.63 and int(min(vs))==int(max(vs)):
            poly.material_index=1
            tips+=1
    assert tips>100
    return {'coreAlphaCutoff':.5,'blendedTipFaces':tips}


def knit_finish(outfit,surface,finished,arm,cast):
    p,first,inv,links,loops=welded(outfit)
    # The indexed mesh is UV-split; use a welded geometric boundary to keep
    # front, shoulder and nape seams coincident under the same skin weights.
    ring=max((r for r in loops if len(r)>19 and p[r,2].min()>1.37 and np.abs(p[r,0]).max()<.135),key=len)
    raw=p[ring].copy()
    fair=raw.copy()
    for _ in range(3):
        fair=.72*fair+.14*np.roll(fair,1,axis=0)+.14*np.roll(fair,-1,axis=0)
    # Moving an already finished binding would unpick v4's seam.
    if finished:fair=raw  # reuse the existing outer seam exactly
    cross=(0,.26,.54,.79,1)
    colors=((.064,.134,.234),(.088,.181,.306),(.099,.199,.323),(.084,.177,.29),(.080,.163,.270)) if cast=='mira' else ((.057,.110,.178),(.070,.137,.224),(.083,.153,.245),(.074,.131,.212),(.069,.119,.191))
    positions=[];wts=[];pigment=[];outer=0
    for i,coords in enumerate(fair):
        pt=Vector(coords)
        radial=Vector((pt.x,pt.y+.014,0)).normalized()
        base=Vector((0,-.014,pt.z))
        hit,_,fi,_=surface.tree.ray_cast(base+radial*.22,-radial,.21)
        wp=weights_at(outfit,first[ring[i]])
        if hit is None:raise RuntimeError((cast,'collar clearance',i))
        tangent=Vector(fair[(i+1)%len(ring)]-fair[i-1]).normalized()
        inward=(-radial+Vector((0,0,.33)))
        inward=(inward-tangent*inward.dot(tangent)).normalized()
        # The outer loop is exactly the original shirt edge. The inner
        # edge rolls into the contact point, instead of a visible open slit.
        inner=pt+inward*(.0095 if cast=='mira' else .0165)
        for t,col in zip(cross,colors):
            q=pt.lerp(inner,t)+radial*(.0011*sin(t*pi))+Vector((0,0,.00135*sin(t*pi)))
            origin=Vector((0,-.014,q.z))
            skin,_,_,_=surface.tree.ray_cast(origin+radial*.22,-radial,.21)
            if skin is not None and t>0:
                contact=(skin-q).dot(radial)+.0014
                if finished:
                    q+=radial*max(-.036,min(.018,contact))*float(smooth(.12,1.,t))
                else:
                    q+=radial*max(0.,(skin-q).dot(radial)+.0014*t)
            positions.append(q);wts.append(wp)
            grain=1+.026*cos(i*2.99)
            pigment.append((*[x*grain for x in col],1.))
        outer+=1
    dif=fair-raw
    where={i:k for k,i in enumerate(ring)}
    for v in outfit.data.vertices:
        j=inv[v.index]
        if j in where:v.co=Vector(fair[where[j]])
        else:
            local=[where[k] for k in links[j] if k in where]
            if local:v.co+=Vector(dif[local].mean(axis=0))*.35
    outfit.data.update()
    faces=[]
    k=len(cross)
    for i in range(len(ring)):
        for j in range(k-1):
            a=i*k+j;b=((i+1)%len(ring))*k+j
            face=(a,b,b+1,a+1)
            n=(positions[b]-positions[a]).cross(positions[a+1]-positions[a])
            pt=positions[a]
            if n.dot(Vector((pt.x,pt.y+.014,.04)))<0:face=face[::-1]
            faces.append(face)
    m,bs=material(cast.title()+' • continuous knitted neckline',colors[2],.83,'Fiber')
    # Both faces of the knit lip remain visible from a downward/rear camera.
    m.use_backface_culling=False
    collar=mesh('Mira_Neckline_Seam' if not finished else 'Marko_Crewneck_Binding',positions,faces,m,pigment)
    for i,wp in enumerate(wts):weights_set(collar,i,wp)
    bind(collar,arm)
    return collar,{'weldedCollarVertices':outer,'replacement':True}



def clear_marko_shoulders(body):
    """Sink only the covered body proxy, leaving exposed neck/ear keys intact.

    The Pages decimator simplifies the shirt and skin independently, and
    a very thin rest gap let skin cross the production shoulder triangles.
    Move every shape with the basis so this adds no facial delta.
    """
    moved=0
    for v in body.data.vertices:
        x,y,z=v.co
        w=float(smooth(.093,.124,abs(x))*(1-smooth(.210,.274,abs(x))))
        w*=float(smooth(1.295,1.396,z)*(1-smooth(1.492,1.531,z)))
        if w<.002:continue
        displacement=Vector((-x*.032*w,(-.031-y)*.072*w,-.0235*w))
        for key in body.data.shape_keys.key_blocks:key.data[v.index].co+=displacement
        v.co+=displacement
        moved+=1
    body.data.update()
    assert moved>35
    return moved


def main():
    source,target=map(Path,sys.argv[sys.argv.index('--')+1:])
    cast=target.name.split('.')[0]
    assert cast in ('mira','marko')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'))
    outfit=next(o for o in objects if o.name.startswith('Outfit_'))
    groom=next(o for o in objects if o.name.startswith('Hair_'))
    existing=next((o for o in objects if 'Crewneck' in o.name),None)
    hidden_skin=clear_marko_shoulders(body) if cast=='marko' else 0
    surface=BodySurface(body)
    skin_finish(body,cast,target.parent)
    if cast=='marko':
        for mat in outfit.data.materials:
            for node in mat.node_tree.nodes:
                if node.type!='TEX_IMAGE' or not node.image:continue
                pic=node.image
                size=256 if node.image.colorspace_settings.name=='Non-Color' else 512
                w,h=pic.size
                if max(w,h)>size:
                    f=size/max(w,h)
                    pic.scale(max(1,round(w*f)),max(1,round(h*f)))
                    pic.filepath_raw=str(target.parent/('marko-'+pic.name+'.png'))
                    pic.file_format='PNG';pic.save();pic.pack()
    # A thin eyelash strip does not benefit from a 1K/2K atlas in a
    # 390 px portrait. Preserve color and alpha but sample more efficiently.
    for obj in objects:
        if not obj.name.endswith(('_Lashes','_Brows')):continue
        for mat in obj.data.materials:
            for node in mat.node_tree.nodes:
                if node.type!='TEX_IMAGE' or not node.image:continue
                pic=node.image
                limit=384 if obj.name.endswith('_Lashes') else 512
                w,h=pic.size
                if max(w,h)>limit:
                    scale=limit/max(w,h)
                    pic.scale(max(1,round(w*scale)),max(1,round(h*scale)))
                    pic.filepath_raw=str(target.parent/(cast+'-'+obj.name.split('_')[-1]+'.png'))
                    pic.file_format='PNG';pic.save();pic.pack()
    scalp=scalp_lining(surface,arm,cast)
    hair=groom_finish(groom,cast)
    finished=existing is not None
    if finished:
        objects.remove(existing)
        bpy.data.objects.remove(existing,do_unlink=True)
    collar,neck=knit_finish(outfit,surface,finished,arm,cast)
    if cast=='marko':collar.name='Marko_Crewneck_Binding'
    objects.append(collar)
    neck['coveredShoulderSkinVertices']=hidden_skin
    if scalp:objects.append(scalp)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_morph=True,export_morph_normal=False,export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps({'hair':hair,'scalpTriangles':sum(len(f.vertices)-2 for f in scalp.data.polygons) if scalp else 0,'neckline':neck},indent=2)+'\n')

if __name__=='__main__':main()
