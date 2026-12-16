"""Blender-only closed inner edge for the approved layered Mira bob."""
from math import cos, pi, sin
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import bpy


def smooth(a,b,t):
    t=max(0.,min(1.,(t-a)/(b-a)))
    return t*t*(3-2*t)


def spline(keys, t):
    n=len(keys)-1
    u=max(0.,min(float(n),t*n));i=min(n-1,int(u));u-=i
    p0,p1,p2,p3=[keys[j] for j in (max(0,i-1),i,i+1,min(n,i+2))]
    return .5*((2*p1)+(-p0+p2)*u+(2*p0-5*p1+4*p2-p3)*u*u+
               (-p0+3*p1-3*p2+p3)*u*u*u)


def apply_mira_halo(body, arm, objects, out):
    """Add two continuous depth-writing inner locks, without changing the bob."""
    body.data.calc_loop_triangles()
    face=BVHTree.FromPolygons([v.co for v in body.data.vertices],
        [tuple(t.vertices) for t in body.data.loop_triangles], all_triangles=True)
    verts=[];f=[];pigment=[];lip=[]
    seated=0
    # Fit the lock like a close-sitting bob edge: at the temple roots are
    # tucked behind the established part, follow the cheek from the outside
    # of the eye, and fall uninterrupted to the uneven chin-length tip.
    for sign in (-1,1):
        start=len(verts)
        for j in range(19):
            t=j/18
            z=spline((1.693,1.666,1.641,1.615,1.583,1.557,1.539,1.528),t)+(.0013*sign*t)
            inner=spline((.050,.056,.055,.059,.067,.072,.077,.081),t)+.0012*sign*sin(2.6*t+.5)+.00065*sin(17*t+sign)
            forward=spline((-.132,-.144,-.142,-.139,-.132,-.121,-.111,-.106),t)
            width=spline((.006,.013,.017,.019,.019,.016,.011,.002),t)
            for i,u in enumerate((0,0.,.28,.56,.79,1.)):
                # Separate sub-mm fringe only at the inward lip; the
                # remaining cross-section is quite deliberately opaque.
                tiny=(.0003+.0005*sin(pi*t)) if i==0 else 0.
                x=sign*(inner+u*width-tiny)
                # Cross section has a satin ridge, then rolls into the older
                # lateral groom. The inner edge stays just in front of skin.
                y=forward-.0028*sin(pi*u)+.021*u*u
                q,_,_,_=face.ray_cast(Vector((x,-.278,z)),Vector((0,1,0)),.23)
                if q is not None and u<.54:
                    y=min(y,q.y-(.0038+.0018*sin(pi*t))*(1-.65*u))
                    seated+=1
                zz=z-.0019*u*cos(pi*t)+.0004*sin(11*t+4*u)
                verts.append(Vector((x,y,zz)))
                # Muted matte colors in the same palette as the v8 bob;
                # no broad alpha or emissive highlight to produce a halo.
                ribbon=(.85+.22*sin(pi*u)+.07*sin(8*t+i*1.94)+.04*cos(27*t+i))
                tone=(.0193,.0095,.00725)
                pigment.append((*[x*ribbon for x in tone],0. if i==0 else 1.))
        for j in range(18):
            for i in range(5):
                a=start+j*6+i; faceidx=(a,a+6,a+7,a+1)
                p,q,r=(verts[k] for k in faceidx[:3])
                f.append(faceidx if (q-p).cross(r-p).y<0 else faceidx[::-1]);lip.append(i==0)
    mesh=bpy.data.meshes.new('Mira_V9_Contiguous_Inner_Locks')
    mesh.from_pydata(verts,[],f);mesh.update()
    art=mesh.color_attributes.new(name='Dry inner lock pigment',type='FLOAT_COLOR',domain='POINT')
    art.data.foreach_set('color',[q for row in pigment for q in row])
    for poly in mesh.polygons:poly.use_smooth=True
    mat=bpy.data.materials.new('Mira • seated inner bob locks')
    mat.use_nodes=True;mat.use_backface_culling=True
    bs=mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=.94
    bs.inputs['Metallic'].default_value=0.
    bs.inputs['Specular IOR Level'].default_value=.14
    n=mat.node_tree.nodes.new('ShaderNodeVertexColor');n.layer_name=art.name
    mat.node_tree.links.new(n.outputs['Color'],bs.inputs['Base Color'])
    mesh.materials.append(mat)
    lipmat=mat.copy();lipmat.name='Mira • submillimeter inner fiber edge'
    lipmat.surface_render_method='BLENDED'
    lnode=next(n for n in lipmat.node_tree.nodes if n.type=='VERTEX_COLOR')
    lbs=lipmat.node_tree.nodes.get('Principled BSDF')
    lipmat.node_tree.links.new(lnode.outputs['Alpha'],lbs.inputs['Alpha'])
    mesh.materials.append(lipmat)
    for p,is_lip in zip(mesh.polygons,lip):
        p.material_index=int(is_lip)
    obj=bpy.data.objects.new(mesh.name,mesh);bpy.context.collection.objects.link(obj)
    obj.parent=arm
    mod=obj.modifiers.new('Head bind','ARMATURE');mod.object=arm
    obj.vertex_groups.new(name='Head').add(list(range(len(verts))),1.,'REPLACE')
    objects.append(obj)
    return {'seatedInnerLocks':2,'raySeatedVertices':seated,'addedTriangles':2*len(f),
            'opaqueDepthWriting':True,'edgeFringeMaxMeters':.0008,'approvedOuterGroomUntouched':True}
