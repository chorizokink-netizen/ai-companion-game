"""Adaptive Blender portrait retessellation that keeps the original facial rig."""
import math
from collections import defaultdict

import bmesh
from mathutils import Vector


def key(v):
    return tuple(round(float(c)*1_000_000) for c in v)


def smooth(lo,hi,x):
    t=max(0.,min(1.,(x-lo)/(hi-lo)))
    return t*t*(3.-2.*t)


def soft_portrait_normals(mesh):
    """Use corner-angle normals over welded cheek and jaw UV seams."""

    accum=defaultdict(lambda:Vector((0,0,0)))
    loops=list(mesh.loops)
    coords=[v.co.copy() for v in mesh.vertices]
    keys=[key(p) for p in coords]
    for face in mesh.polygons:
        if max(coords[i].z for i in face.vertices)<1.50:continue
        vs=face.vertices[:]
        for j,i in enumerate(vs):
            a=coords[vs[j-1]]-coords[i]
            b=coords[vs[(j+1)%len(vs)]]-coords[i]
            if min(a.length_squared,b.length_squared)>1e-14:
                accum[keys[i]]+=face.normal*a.angle(b)
    result=[]
    adjusted=0
    for loop,ln in zip(loops,mesh.corner_normals):
        i=loop.vertex_index
        x,y,z=coords[i]
        w=.90*smooth(1.515,1.550,z)*(1-smooth(.071,.098,abs(x)))*(1-smooth(-.067,-.022,y))
        # Taper before inner mouth corners, nostrils, eyelid rims and ear
        # canals, where the model deliberately has close double surfaces.
        w*=1-(1-smooth(.034,.051,abs(x)))*(1-smooth(1.568,1.594,z))
        if .018<abs(x)<.062 and 1.601<z<1.656:
            w*=1-.88*smooth(1.601,1.612,z)*(1-smooth(1.643,1.656,z))
        old=ln.vector
        direction=accum.get(keys[i])
        if w>.0001 and direction and direction.length>.0001:
            result.append(tuple(old.lerp(direction.normalized(),w).normalized()))
            adjusted+=1
        else:result.append(tuple(old))
    mesh.normals_split_custom_set(result)
    return adjusted


def apply_head_subdivision(body, arm, objects, out):
    """Refine large visible head edges while reusing UVs, weights and all keys.

    Every original vertex is untouched. BMesh inserts edge points and
    interpolates the original UV loops, deform weights and shape-key deltas.
    New points get a small tangent-plane-only contour correction applied
    equally to every shape layer, so the authored facial deltas stay affine.
    """
    mesh=body.data
    original_count=len(mesh.vertices);original_faces=len(mesh.polygons)
    old_layers=list(mesh.shape_keys.key_blocks)
    old_names=[k.name for k in old_layers]
    old_shape_basis=[key(v.co) for v in old_layers[0].data]
    old_mesh_positions=[key(v.co) for v in mesh.vertices]
    old_uvs=list(mesh.uv_layers.keys())
    # Importer duplicates skin rows at UV seams. Use one normal for each
    # matched rest point and choose geometric edges consistently at both sides.
    normals=defaultdict(lambda:Vector((0,0,0)))
    for v in mesh.vertices:normals[key(v.co)]+=v.normal
    for v in normals.values():
        if v.length>1e-12:v.normalize()

    bm=bmesh.new()
    bm.from_mesh(mesh)
    layers=[bm.verts.layers.shape[name] for name in old_names]
    active=[]; edges=[]; offsets={}
    for e in bm.edges:
        a,b=[v.co for v in e.verts]
        m=(a+b)*.5
        x,y,z=m
        # The collar seam, ear openings, eyelid edges and lip rims should
        # not be rounded. Mid-sized planes at temples, nose bridge, cheeks,
        # profile and jaw are the spots that show angular transitions.
        if min(a.z,b.z)<1.511 or abs(x)>.097 or z<1.53 or (y>-.091 and abs(x)<.053 and z<1.669):continue
        d=b-a;l=d.length
        if l<.0085:continue
        n0=normals[key(a)];n1=normals[key(b)]
        if min(n0.length,n1.length)<.9:continue
        angle=math.degrees(n0.angle(n1))
        if angle<8.5 or angle>68.:continue
        eyelid=(.018<abs(x)<.058 and 1.609<z<1.650 and y<-.127)
        lips=(abs(x)<.040 and z<1.589 and y<-.128)
        if eyelid or lips:continue
        # For long sloping panels use the cubic endpoint tangents only
        # for the new midpoint, without moving the base contours/joints.
        offset=(n1*d.dot(n1)-n0*d.dot(n0))*.085
        if offset.length>.00072:offset*=.00072/offset.length
        neck=smooth(1.530,1.552,z)
        offset*=neck
        # Spend vertices where curvature error is largest. Geometric twins
        # at a UV seam share one budget slot and are always split together.
        score=l*math.sin(math.radians(angle)*.5)
        score*=1.22 if y<-.10 else .88
        active.append((score,key(m),e,offset))

    by_mid=defaultdict(list)
    for s,k,e,d in active:by_mid[k].append((s,e,d))
    limit=590 if body.name.startswith('Skin_F') else 710
    for k,items in sorted(by_mid.items(),key=lambda entry:-max(x[0] for x in entry[1])):
        if len(edges)+len(items)>limit:continue
        for _,e,offset in items:
            edges.append(e); offsets[k]=offset

    assert len(edges)>180, (body.name,len(edges))
    result=bmesh.ops.subdivide_edges(bm,edges=edges,cuts=1,use_grid_fill=True)
    adjusted=0;worst=0.
    for v in result['geom_inner']:
        if not isinstance(v,bmesh.types.BMVert):continue
        off=offsets.get(key(v.co))
        if off is None:continue
        v.co+=off
        for layer in layers:
            v[layer]=v[layer]+off
        adjusted+=1
        worst=max(worst,off.length)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    assert [k.name for k in mesh.shape_keys.key_blocks]==old_names
    assert list(mesh.uv_layers.keys())==old_uvs
    assert [key(v.co) for v in mesh.vertices[:original_count]]==old_mesh_positions
    assert [key(v.co) for v in mesh.shape_keys.key_blocks[0].data[:original_count]]==old_shape_basis
    assert all(len(k.data)==len(mesh.vertices) for k in mesh.shape_keys.key_blocks)
    disabled=[t for t in mesh.polygons if not t.use_smooth]
    # The approved skin is a smooth surface; newly cut grid faces inherit
    # Blender's source loop normals as well as the smooth shading flag.
    for t in disabled:t.use_smooth=True
    smooth_corners=soft_portrait_normals(mesh)
    return {'weightedNormalCorners':smooth_corners,'originalVertices':original_count,'finalVertices':len(mesh.vertices),
            'originalFaces':original_faces,'finalFaces':len(mesh.polygons),
            'splitEdges':len(edges),'tangentCorrectedMidpoints':adjusted,
            'maximumMidpointShiftMm':round(worst*1000,3),
            'shapeKeys':len(old_names),'uvLayers':old_uvs,
            'oldVerticesAndBasisExact':True,'customLoopNormalsRetained':bool(mesh.has_custom_normals)}
