"""Reseat the approved Mira bob's frontal card coverage, in Blender only."""
from math import cos, sin
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def ease(a,b,x):
    t=max(0.,min(1.,(x-a)/(b-a)))
    return t*t*(3-2*t)


def apply_mira_cheek(body, arm, objects, out):
    """Treat the aggregate alpha at the face-side edge, preserving hair art."""
    # The neutral cheek at x=60 mm, z=1605 mm was at y=-124 mm;
    # overlapping bob cards ran y=-134 to -123 mm there. At a 0.1–0.3
    # alpha per layer, seven cards turn into a visible translucent patch.
    # This one front-signed envelope applies the same tapered clear zone to
    # every contributing layer, rather than fading each card's rectangle.
    body.data.calc_loop_triangles()
    face=BVHTree.FromPolygons(
        [v.co for v in body.data.vertices],
        [tuple(t.vertices) for t in body.data.loop_triangles], all_triangles=True)
    stats={}
    for o in objects:
        if not o.name.startswith(('Hair_F_Bob','Mira_V6_Layered_Locks')):continue
        color=o.data.color_attributes.active_color
        assert color and color.domain in ('CORNER','POINT'),o.name
        factors=[]
        front_hit_verts=0
        for v in o.data.vertices:
            x,y,z=v.co
            zz=ease(1.515,1.535,z)*(1-ease(1.631,1.666,z))
            front=ease(.075,.106,-y)
            if zz*front<.0001:
                factors.append(1.);continue
            u=(z-1.530)/.12
            asym=.0008 if x<0 else -.0005
            edge=.074+.006*sin(2.95*u)+.0017*cos(6.7*u+.5)+asym
            clear=1.-ease(edge,edge+.011,abs(x))
            # Frontal body ray is signed: hit-y positive means the card is
            # in front of skin. Suppression follows it through the small
            # deformation envelope, not the shape of the card triangles.
            q,_,_,_=face.ray_cast(Vector((x,-.29,z)),Vector((0,1,0)),.22)
            if q is not None and abs(x)<.082:
                delta=q.y-y
                if -.005<delta<.027:
                    front_hit_verts+=1
                    near=ease(-.005,.002,delta)*(1-ease(.019,.027,delta))
                    clear=max(clear,near*(1-ease(.066,.080,abs(x))))
            # A very light feather remains on the visual transition.
            a=1.-zz*front*clear
            factors.append(a*a if a<1. else 1.)
        loop_vertices=(l.vertex_index for l in o.data.loops) if color.domain=='CORNER' else range(len(factors))
        touched=0
        for i,k in enumerate(loop_vertices):
            factor=factors[k]
            if factor>.999:continue
            val=color.data[i].color
            if val[3]<=.001:continue
            val[3]*=factor
            color.data[i].color=val
            touched+=1
        o.data.update()
        stats[o.name]={'alphaSamplesFeathered':touched,'signedFaceOverlapVertices':front_hit_verts}
    assert stats.get('Hair_F_Bob',{}).get('alphaSamplesFeathered',0)>100
    return {'cheekCardCoverage':stats,'geometryAndPigmentUntouched':True}
