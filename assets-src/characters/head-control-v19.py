"""Render a raw, unmodified MPFB2 control against game bind geometry in Blender.

blender --background --factory-startup --threads 4 --python head-control-v19.py \
    -- BASE.obj GAME-BODY.json OUTPUT-DIR [V18-BODY.json]
"""
import bpy
import hashlib
import json
import math
import os
import sys
from pathlib import Path
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

REV='f4f4f1ffa8203585730a7ce433b66738777ba168'
URL='https://raw.githubusercontent.com/makehumancommunity/mpfb2/'+REV
PATH='src/mpfb/data/3dobjs/base.obj'
SHA='8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
CONTROL_EYE_GROUPS=('helper-l-eye','helper-r-eye')
white=os.environ.get('HEAD_CONTROL_WHITE')=='1'
args=sys.argv[sys.argv.index('--')+1:]
source,game_path,output=map(Path,args[:3])
if hashlib.sha256(source.read_bytes()).hexdigest()!=SHA:
    raise ValueError('Not the official pinned MPFB2 OBJ')
output.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene

# The OBJ is in decimetres and +Z forward; Blender is Z-up, -Y forward.
# Native body faces and eye globes ONLY. No target, macro, preset, fitted
# morph, moving face vertices, subdivision, or auto-remeshing of the control.
vertices=[]
groups={g:[] for g in ('body',*CONTROL_EYE_GROUPS)}
name=None
for line in source.read_text().splitlines():
    p=line.split()
    if not p:continue
    if p[0]=='v':
        x,y,z=map(float,p[1:4])
        vertices.append((x*.1,-z*.1,y*.1))
    elif p[0]=='g':
        name=p[1]
    elif p[0]=='f' and name in groups:
        groups[name].append(tuple(int(f.split('/')[0])-1 for f in p[1:]))
assert len(vertices)==19158
def stock_group(names):
    faces=[f for name in names for f in groups[name]]
    used=sorted({v for f in faces for v in f})
    index={v:i for i,v in enumerate(used)}
    return [vertices[i] for i in used],[tuple(index[v] for v in f) for f in faces],None

def gltf_primitive(m, p):
    s=p['positions']; n=len(s)//3
    xform=lambda x,y,z,k: m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12]
    vs=[]
    for i in range(0,n*3,3):
        x,y,z=s[i:i+3]
        vs.append((xform(x,y,z,0),-xform(x,y,z,2),xform(x,y,z,1)))
    f=p['triangles']
    if white and p.get('normals'):
        # Match the actual shipped shading in the white study. The raw
        # control still uses native stock Blender normals.
        matrix=Matrix(tuple(tuple(m[row+col*4] for col in range(3)) for row in range(3)))
        normal_matrix=matrix.inverted_safe().transposed()
        data=p['normals']
        ns=[]
        for i in range(0,n*3,3):
            x,y,z=(normal_matrix@Vector(data[i:i+3])).normalized()
            ns.append((x,-z,y))
        return vs,[tuple(f[i:i+3]) for i in range(0,len(f),3)],ns
    # Preserve positions but share coincident corners of UV islands for
    # fair smooth clay lighting, independent of production texture seams.
    weld={};pos=[];remap=[]
    for v in vs:
        key=tuple(round(c*1000000) for c in v)
        if key not in weld:
            weld[key]=len(pos);pos.append(v)
        remap.append(weld[key])
    fs=[tuple(remap[f[j]] for j in (i,i+1,i+2)) for i in range(0,len(f),3)]
    return pos,[tri for tri in fs if len(set(tri))==3],None

def loaded(path):
    data=json.loads(path.read_text())
    body,eyes=[],[]
    for name,p in data['meshes'].items():
        target=body if name=='Male_Body' else eyes
        for primitive in p['primitives']:
            target.append(gltf_primitive(p['matrix'],primitive))
    return body,eyes,data['inputSha256']

def bounds(arr):
    return [[min(v[i] for v in arr),max(v[i] for v in arr)] for i in range(3)]

def mesh(name,vs,fs,normals,material,dz):
    m=bpy.data.meshes.new(name)
    m.from_pydata([(x,y,z+dz) for x,y,z in vs],[],fs)
    m.update()
    ob=bpy.data.objects.new(name,m)
    scene.collection.objects.link(ob)
    m.materials.append(material)
    for p in m.polygons:p.use_smooth=True
    if normals:m.normals_split_custom_set_from_vertices(normals)
    assert not m.shape_keys and not ob.modifiers
    return ob

def clay(name,color,roughness):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*color,1)
    mat.use_nodes=True
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*color,1)
    bsdf.inputs['Roughness'].default_value=roughness
    bsdf.inputs['Specular IOR Level'].default_value=.19
    return mat

skin=clay('Matched white porcelain' if white else 'Matched matte neutral clay',
          (.73,.73,.73) if white else (.38,.340,.298),.76)
sclera=clay('Matched neutral eye globe',(.72,.72,.72) if white else (.53,.50,.46),.75)
scene.world.color=(.15,.15,.15)
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get('Background')
bg.inputs['Color'].default_value=(.24,.24,.24,1)
bg.inputs['Strength'].default_value=.45
scene.render.engine='CYCLES'
scene.cycles.samples=64
scene.cycles.use_denoising=False
scene.view_settings.view_transform='AgX'
scene.render.resolution_x=390
scene.render.resolution_y=844
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=True
# A neutral solid backdrop only; no room, grooms, beard, UV color, or brows
# to bias the comparison. Camera and lamp transforms are reused unaltered.
scene.use_nodes=True
compositor=scene.node_tree
layer=compositor.nodes.get('Render Layers')
comp=compositor.nodes.get('Composite')
over=compositor.nodes.new('CompositorNodeAlphaOver')
over.inputs[0].default_value=1
over.inputs[1].default_value=(.044,.049,.048,1)
compositor.links.new(layer.outputs['Image'],over.inputs[2])
compositor.links.new(over.outputs['Image'],comp.inputs['Image'])

center=(0,-.074,1.600)
def point_at(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
cam=bpy.data.objects.new('Shared portrait camera',bpy.data.cameras.new('Shared portrait camera'))
scene.collection.objects.link(cam)
scene.camera=cam
cam.data.sensor_fit='VERTICAL';cam.data.sensor_height=36
cam.data.lens=75
cam.location=(0,center[1]-.89,center[2])
point_at(cam,center)
light_setup=[
    ('Key',(-.31,-.48,1.93),10,.42),
    ('Fill',(.34,-.33,1.72),3.7,.50),
    ('Rim',(.08,.19,1.92),5,.44),
]
for name,pos,energy,size in light_setup:
    data=bpy.data.lights.new(name,'AREA');data.energy=energy;data.shape='DISK';data.size=size
    o=bpy.data.objects.new(name,data);scene.collection.objects.link(o);o.location=pos;point_at(o,center)

def eye_y(meshes):
    lo,hi=bounds([v for vs,_,_ in meshes for v in vs])[2]
    return (lo+hi)/2
def surface_metrics(body,eyes,dz):
    b=[v for vs,_,_ in body for v in vs]
    ey=eye_y(eyes)+dz
    result={}
    for name,drop in [('upper-cheek',.028),('mid-cheek',.050),('jaw',.091)]:
        near=[abs(x) for x,y,z in b if abs(z+dz-(ey-drop))<.007 and y<-.035]
        if near:result[name+'-width-mm']=round(2000*max(near),1)
    result['eye-globes-center-width-mm']=round(1000*2*sum(v[0] for vs,_,_ in eyes for v in vs if v[0]>0)/sum(1 for vs,_,_ in eyes for v in vs if v[0]>0),1)
    return result

stock=([stock_group(('body',))],[stock_group(CONTROL_EYE_GROUPS)],SHA)
target=loaded(game_path)
baseEye=eye_y(target[1])
samples=[('mpfb2-pristine-front',stock),('game-neutral-clay-front',target)]
if len(args)>3:
    samples.append(('previous-neutral-white-front' if white else 'v18-neutral-clay-front',loaded(Path(args[3]))))
def reference_depth(body, eyes):
    # Rays from the shared frontal plane report actual fore/aft differences
    # after the same eye-height translation as the rendering, without fitting
    # the nose or lips to each other. The central box excludes cheeks and ears.
    shift=baseEye-eye_y(eyes)
    points=[];faces=[]
    for vs,fs,_ in body:
        offset=len(points)
        points.extend((x,y,z+shift) for x,y,z in vs)
        faces.extend(tuple(offset+i for i in f) for f in fs)
    tree=BVHTree.FromPolygons(points,faces)
    result={}
    for region, half_width, high, low in [('nose',.027,.007,.052),('mouth',.027,.061,.092)]:
        row=[]
        for i in range(19):
            x=-half_width+2.*half_width*i/18
            for j in range(17):
                z=baseEye-high-(low-high)*j/16
                hit,*_=tree.ray_cast(Vector((x,-.65,z)),Vector((0,1,0)),.72)
                row.append(float(hit.y) if hit is not None and hit.y<-.045 else None)
        result[region]=row
    return result

def compare_depth(ref,candidate):
    out={}
    for region,row in ref.items():
        d=sorted(1000*abs(a-b) for a,b in zip(row,candidate[region]) if a is not None and b is not None)
        if d:out[region]=dict(sampleCount=len(d),medianMm=round(d[len(d)//2],3),p90Mm=round(d[int(.90*(len(d)-1))],3))
    return out

stock_depth=reference_depth(stock[0],stock[1]) if white else None
proof={}
for name,(body,eyes,sha) in samples:
    # Single Z translation for eye-height registration, not a resculpt or
    # per-head framing. Different physical silhouette widths stay visible.
    dz=baseEye-eye_y(eyes)
    objects=[mesh(name+'-body',vs,fs,ns,skin,dz) for vs,fs,ns in body]
    objects += [mesh(name+'-eyes',vs,fs,ns,sclera,dz) for vs,fs,ns in eyes]
    scene.render.filepath=str(output/(name+'.png'))
    bpy.ops.render.render(write_still=True)
    proof[name]=dict(sourceSha256=sha,translationMeters=[0,0,dz],
        visibleBodyVertices=sum(len(vs) for vs,_,_ in body),displayedShapeKeys=0,
        surfaceMetrics=surface_metrics(body,eyes,dz))
    if white and name!='mpfb2-pristine-front':
        proof[name]['comparisonSurfaceDepthMm']=compare_depth(stock_depth,reference_depth(body,eyes))
    for ob in objects:bpy.data.objects.remove(ob,do_unlink=True)

(output/('mpfb2-control-v20.json' if white else 'mpfb2-control-v19.json')).write_text(json.dumps({
    'control':{'upstream':'MakeHuman Community MPFB2','tag':'v2.0.15','revision':REV,
        'url':URL+'/'+PATH,'sha256':SHA,'license':'CC0-1.0','licenseUrl':URL+'/LICENSE.md',
        'sourceVertices':len(vertices),'appliedTargets':[],'rig':None,'nativeScaleMetersPerUnit':.1,
        'visibleGroups':['body',*CONTROL_EYE_GROUPS]},
    'render':{'blender':bpy.app.version_string,'width':390,'height':844,'cameraMm':75,
        'cameraSensorHeightMm':36,'cameraLocation':list(cam.location),'lookAt':center,
        'lightSetup':light_setup,'displayTransform':'AgX',
        'gameGeometry':'Meshopt decoded active male shipping mesh at bind/rest (zero morph weights); not game lighting or hairstyle',
        **({'material':'identical white diffuse, no texture'} if white else {})},
    'samples':proof
},indent=2)+'\n')
