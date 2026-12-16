"""Blender-only, skinned strand overlays for the approved Mira bob."""
from math import atan2, cos, pi, sin, sqrt
from random import Random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def ease(a, b, x):
    s = max(0., min(1., (x-a)/(b-a)))
    return s*s*(3-2*s)


def apply_mira(body, arm, objects, out):
    """Sculpt the existing bob and append one Head-skinned ribbon mesh to objects."""
    groom = next(o for o in objects if o.name.startswith('Hair_F_Bob'))
    # Make the dry silhouette uneven by small, coherent amounts. All
    # overlapping cards receive the same angle-dependent movement so the
    # accepted scalp coverage and close frontal fringe are not disturbed.
    acted = 0
    for v in groom.data.vertices:
        x, y, z = v.co
        a = atan2(x, -(y+.045))
        side = ease(.40, .78, abs(a))
        side *= 1-ease(1.706, 1.742, z)
        bottom = 1-ease(1.531, 1.570, z)
        full = ease(1.530, 1.591, z)*(1-ease(1.645,1.724,z))
        outward = side*full*(.00125 + .0013*sin(7*a+.3) + .0007*cos(13*a))
        hem = side*bottom*(.0032*sin(8*a+.9)+.0017*cos(13*a-.5)+.0007*sin(22*a))
        v.co = x+sin(a)*outward, y-cos(a)*outward, z+hem
        acted += abs(outward)+abs(hem) > .0001
    groom.data.update()
    groom.data.calc_loop_triangles()
    envelope = BVHTree.FromPolygons(
        [v.co for v in groom.data.vertices],
        [tuple(t.vertices) for t in groom.data.loop_triangles], all_triangles=True)

    def skin_radius(tree, a, z):
        direction = Vector((sin(a),-cos(a),0))
        c = Vector((0,-.045,z))
        p,_,_,_ = tree.ray_cast(c+direction*.255,-direction,.255)
        return (p-c).dot(direction) if p is not None else None

    def around(a,z,rad):
        return Vector((rad*sin(a),-.045-rad*cos(a),z))

    verts, polygons, art = [], [], []
    rng=Random(60182)
    # Unevenly spaced locks with long arcing roots, distinct end lengths,
    # and matte warm/cool variation instead of uniform parallel highlights.
    starts = (42,56,70,86,109,136,166,195,222,247,269,290,304,319)
    for i, deg in enumerate(starts):
        base_a=deg*pi/180
        width=rng.uniform(.038,.076)
        drift=(1 if deg<180 else -1)*rng.uniform(.09,.23)
        crown=rng.uniform(1.719,1.744)
        end=rng.uniform(1.522,1.557)
        strength=rng.uniform(.72,1.12)
        turns=rng.uniform(.06,.12)
        rows=9
        prev=None
        start=len(verts)
        for j in range(rows):
            t=j/(rows-1)
            z=crown-(crown-end)*t
            a=base_a+drift*t+turns*sin(pi*t)
            radius=skin_radius(envelope,a,max(z,1.535))
            if radius is None:
                radius=prev if prev is not None else .070
            if prev is not None:
                radius=max(prev-.013,min(prev+.018,radius))
            prev=radius
            lift=.0007 + strength*.0050*sin(pi*t)**.86
            half=width*(.32+.67*sin(pi*min(t,.97))**.68)*(1-.83*ease(.64,1,t))
            ap=ease(0,.29,t)*(1-ease(.78,1,t))
            for u, hill, edge in ((-1,0.,0.),(-.38,.79,.85),(.23,1.,.98),(1,0.,0.)):
                dangle=a+half*u
                local=skin_radius(envelope,dangle,max(z,1.535))
                rad=radius if local is None else radius*.55+local*.45
                # center sits above the surrounding card, both edges sink
                # back to the volume for a soft lock rather than a flat stripe.
                p=around(dangle,z+u*.0028*sin(pi*t),rad+lift*hill-.0018*(1-hill))
                verts.append(p)
                glow=(.70+.30*sin(pi*t))*strength*(.63+.46*hill)
                art.append((.018+.016*glow,.0086+.009*glow,.0066+.0062*glow,ap*edge*.96))
        for j in range(rows-1):
            for k in range(3):
                a=start+j*4+k
                polygons.append((a,a+4,a+5,a+1))

    # Blunt bob tips retain their shape; selected end fibers escape the hem.
    for i,deg in enumerate((56,74,89,116,147,178,209,239,267,302)):
        a=deg*pi/180; start=len(verts)
        rootz=rng.uniform(1.559,1.574); endz=rng.uniform(1.518,1.536)
        r=skin_radius(envelope,a,1.541) or .100
        bend=rng.uniform(-.041,.039)
        for j in range(5):
            t=j/4; z=rootz+(endz-rootz)*t
            zsample=max(z,1.537)
            rr=skin_radius(envelope,a+bend*t,zsample) or r
            rr+=.0023*sin(pi*t)-.0037*ease(.69,1,t)
            for u in (-1,0,1):
                verts.append(around(a+bend*t+u*.012*(1-.82*t),z,rr))
                art.append((.028,.0137,.0100,(.72 if u==0 else .13)*ease(0,.24,t)*(1-ease(.70,1,t))))
        for j in range(4):
            for k in range(2):
                v=start+3*j+k;polygons.append((v,v+3,v+4,v+1))

    # Short forward wisps near the ears. They remain alongside the main
    # body of the bob, never on a rectangular card across the cheeks.
    for sign in (-1,1):
        for i in range(3):
            start=len(verts)
            for j in range(7):
                t=j/6
                a=sign*((62+3.1*i)-(11+2*i)*t+4*sin(pi*t))*pi/180
                z=1.665-i*.007-t*(.070+i*.006)
                r=skin_radius(envelope,a,z) or .105
                r+=.0026*sin(pi*t)+.0023*(1-t)
                for u in (-1,0,1):
                    verts.append(around(a+u*.0067*(1-.8*t),z,r))
                    opacity=ease(0,.22,t)*(1-ease(.62,1.,t))
                    art.append((.031,.0150,.0110,opacity*(.80 if u==0 else .07)))
            for j in range(6):
                for k in range(2):
                    v=start+3*j+k;polygons.append((v,v+3,v+4,v+1))

    # Face outward on either side despite different signed curve directions.
    outward_faces=[]
    for f in polygons:
        p,q,r=(verts[k] for k in f[:3])
        outward=Vector((p.x,p.y+.045,0))
        outward_faces.append(f if (q-p).cross(r-p).dot(outward)>0 else f[::-1])

    data=bpy.data.meshes.new('Mira_V6_Layered_Locks')
    data.from_pydata(verts,[],outward_faces); data.update()
    obj=bpy.data.objects.new('Mira_V6_Layered_Locks',data)
    bpy.context.collection.objects.link(obj)
    for p in data.polygons: p.use_smooth=True
    attr=data.color_attributes.new(name='Lock tone and coverage',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',[q for row in art for q in row])
    m=bpy.data.materials.new('Mira • layered dry strands');m.use_nodes=True
    m.surface_render_method='BLENDED'
    m.use_backface_culling=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=.92
    bs.inputs['Specular IOR Level'].default_value=.13
    n=m.node_tree.nodes.new('ShaderNodeVertexColor'); n.layer_name=attr.name
    m.node_tree.links.new(n.outputs['Color'],bs.inputs['Base Color'])
    m.node_tree.links.new(n.outputs['Alpha'],bs.inputs['Alpha'])
    data.materials.append(m)
    obj.vertex_groups.new(name='Head').add(list(range(len(verts))),1.,'REPLACE')
    obj.parent=arm
    mod=obj.modifiers.new('Head bind','ARMATURE');mod.object=arm
    objects.append(obj)
    return {'sculptedBobVertices':acted,'layeredLocks':len(starts),'hemFibers':10,'earWisps':6,
            'extraTriangles':sum(len(f)-2 for f in polygons)}
