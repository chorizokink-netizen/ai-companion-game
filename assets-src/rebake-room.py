"""Re-bake the shipped room's UV1 without changing its meshes or atlas layout.

blender -b assets-src/room.blend -t 6 --python-exit-code 1 \
    --python assets-src/rebake-room.py -- public/models/room-lightmap.png
"""
from pathlib import Path
import math
import sys
import bpy
import numpy as np
from mathutils import Vector

SIZE = 1024
OUT = Path(sys.argv[sys.argv.index('--') + 1])
S = bpy.context.scene
objects = [o for o in S.objects if o.type == 'MESH' and 'Lightmap' in o.data.uv_layers]
assert len(objects) == 28

# Reassemble the bake target with the exact per-loop UV1 from the editable room.
verts, faces, coords, wall_faces = [], [], [], []
for obj in objects:
    mesh = obj.data
    layer = mesh.uv_layers['Lightmap']
    start = len(verts)
    verts.extend(obj.matrix_world @ v.co for v in mesh.vertices)
    for p in mesh.polygons:
        loops = list(p.loop_indices)
        faces.append(tuple(mesh.loops[i].vertex_index + start for i in loops))
        uv = [tuple(layer.data[i].uv) for i in loops]
        coords.append(uv)
        material = mesh.materials[p.material_index]
        # Filter only large painted wall surfaces, not molding or prop silhouettes.
        if obj.name == 'Architecture' and material.name == 'Travertine limewash' and p.area > .08:
            wall_faces.append(uv)
assert wall_faces

mesh = bpy.data.meshes.new('Room irradiance receiver')
mesh.from_pydata(verts, [], faces)
mesh.update()
uvs = mesh.uv_layers.new(name='Lightmap')
for p, uv in zip(mesh.polygons, coords):
    for i, t in zip(p.loop_indices, uv):
        uvs.data[i].uv = t
receiver = bpy.data.objects.new(mesh.name, mesh)
S.collection.objects.link(receiver)
mat = bpy.data.materials.new('Lighting-only white diffuse')
mat.use_nodes = True
nodes = mat.node_tree.nodes
nodes.clear()
diffuse = nodes.new('ShaderNodeBsdfDiffuse')
diffuse.inputs['Color'].default_value = (1, 1, 1, 1)
mat.node_tree.links.new(diffuse.outputs[0], nodes.new('ShaderNodeOutputMaterial').inputs[0])
im = bpy.data.images.new('Linear irradiance', SIZE, SIZE, alpha=False, float_buffer=True)
im.colorspace_settings.name = 'Non-Color'
tex = nodes.new('ShaderNodeTexImage')
tex.image = im
nodes.active = tex
mesh.materials.append(mat)
bpy.ops.object.select_all(action='DESELECT')
for o in objects:
    o.hide_render = True
receiver.select_set(True)
bpy.context.view_layer.objects.active = receiver

# Large indirect evening fill keeps the plaster readable without erasing lamp shadows.
d = bpy.data.lights.new('Soft reflected room fill', 'AREA')
d.energy, d.size, d.color = 125, 4.5, (1.0, .88, .75)
fill = bpy.data.objects.new(d.name, d)
S.collection.objects.link(fill)
fill.location = (-1.6, -2.35, 2.67)
fill.rotation_euler = (Vector((.4, 2.7, 1.65)) - fill.location).to_track_quat('-Z', 'Y').to_euler()
S.render.engine = 'CYCLES'
S.cycles.samples = 64
S.cycles.use_adaptive_sampling = False
S.cycles.use_denoising = False
S.cycles.seed = 311
S.render.bake.use_clear = True
S.render.bake.margin = 3
S.render.bake.margin_type = 'EXTEND'
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})

rgba = np.empty(SIZE * SIZE * 4, np.float32)
im.pixels.foreach_get(rgba)
rgb = rgba.reshape(SIZE, SIZE, 4)[..., :3].copy()

# UV triangle rasterization identifies the exact painted surface. Smooth each
# wall face independently in linear light so black texels and adjacent islands
# never contaminate the plaster; retain gradual contact shadows and color shifts.
def coverage(poly):
    poly = np.array(poly, np.float32) * SIZE
    lo = np.maximum(0, np.floor(poly.min(0)).astype(int))
    hi = np.minimum(SIZE, np.ceil(poly.max(0)).astype(int))
    x, y = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5)
    inside = np.zeros(x.shape, bool)
    for a, b, c in ((poly[0], poly[i], poly[i+1]) for i in range(1, len(poly)-1)):
        cross = lambda p, q: (q[0]-p[0])*(y-p[1]) - (q[1]-p[1])*(x-p[0])
        abc = [cross(a,b), cross(b,c), cross(c,a)]
        inside |= np.logical_and.reduce([k >= -.00001 for k in abc]) | np.logical_and.reduce([k <= .00001 for k in abc])
    return np.s_[lo[1]:hi[1], lo[0]:hi[0]], inside

def blur(a, sigma):
    r = math.ceil(sigma * 3)
    weights = np.exp(-.5 * (np.arange(-r, r+1)/sigma)**2)
    for axis in (0, 1):
        a = np.moveaxis(a, axis, 0)
        padded = np.pad(a, [(r,r)] + [(0,0)]*(a.ndim-1), mode='constant')
        a = np.moveaxis(sum(w*padded[i:i+len(a)] for i,w in enumerate(weights)), 0, axis)
    return a

changed = 0
for uv in wall_faces:
    sl, shape = coverage(uv)
    if np.count_nonzero(shape) < 70:
        continue
    local = rgb[sl]
    usable = shape & (local.max(axis=-1) > .005)
    weights = blur(usable.astype(np.float32), 2.5)[...,None]
    smooth = blur(local*usable[...,None], 2.5)/np.maximum(weights, .0001)
    # Preserve 18% fine irradiance detail but reject invalid/super-dark outliers.
    corrected = np.maximum(local, smooth*.76)*.18 + smooth*.82
    write = shape & (weights[...,0] > .01)
    local[write] = corrected[write]
    changed += np.count_nonzero(write)
assert changed > 20000, changed

linear = np.clip(rgb, 0, 1)
srgb = np.where(linear < .0031308, linear*12.92, 1.055*linear**(1/2.4)-.055)
result = bpy.data.images.new('sRGB room lightmap', SIZE, SIZE, alpha=False)
result.pixels.foreach_set(np.dstack((srgb, np.ones((SIZE,SIZE), np.float32))).astype(np.float32).reshape(-1))
OUT.parent.mkdir(exist_ok=True, parents=True)
result.filepath_raw = str(OUT.resolve())
result.file_format = 'PNG'
result.save()
print(f'Wrote {OUT} at {SIZE}²; filtered {changed} plaster texels.')
