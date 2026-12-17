"""Pack three seamless, hand-authored Blender surface microstructure maps.
R: oak/ash pores and growth rings. G: interlaced cotton/linen. B: fired mineral
microtexture, shared by ceramic, brick, mortar and similar matte surfaces.
The world-space scale for each channel is set by the geometry exporter.
"""
import bpy
import math
import sys
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.render.engine='CYCLES'
S.cycles.samples=6
S.cycles.use_denoising=False
S.render.resolution_x=S.render.resolution_y=2048
S.render.resolution_percentage=100
S.view_settings.view_transform='Raw'
S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGB'
S.render.image_settings.color_depth='8'
S.render.image_settings.compression=8
S.render.filepath=str(Path(sys.argv[sys.argv.index('--')+1])/'room-detail.png')
bpy.ops.mesh.primitive_plane_add(size=2)
plane=bpy.context.object
bpy.ops.object.camera_add(location=(0,0,2))
S.camera=bpy.context.object
S.camera.data.type='ORTHO'
S.camera.data.ortho_scale=2
mat=bpy.data.materials.new('Spatial call surfaces · wood / woven yarn / fired mineral')
plane.data.materials.append(mat)
mat.use_nodes=True
nd=mat.node_tree.nodes
links=mat.node_tree.links
nd.clear()
def push(a,slot):
    if isinstance(a,(float,int)):slot.default_value=a
    else:links.new(a,slot)
def N(op,a,b=None):
    n=nd.new('ShaderNodeMath')
    n.operation=op
    push(a,n.inputs[0])
    if b is not None:push(b,n.inputs[1])
    return n.outputs[0]
def add(x,y):return N('ADD',x,y)
def mul(x,y):return N('MULTIPLY',x,y)
def sub(x,y):return N('SUBTRACT',x,y)
def sin(x):return N('SINE',x)
def cos(x):return N('COSINE',x)
def bend(x):return N('ABSOLUTE',x)
def noise(x,y,sx,sy,scale=3,w=0):
    # Embedding UV as a torus gives genuinely seamless color and derivatives.
    X,Y=mul(x,math.tau),mul(y,math.tau)
    vec=nd.new('ShaderNodeCombineXYZ')
    for cell,socket in enumerate((mul(cos(X),sx),mul(sin(X),sx),mul(cos(Y),sy))):
        push(socket,vec.inputs[cell])
    n=nd.new('ShaderNodeTexNoise')
    n.noise_dimensions='4D'
    for k,arg in (('Vector',vec.outputs[0]),('W',add(w,mul(sin(Y),sy))),('Scale',scale),('Detail',2.2),('Roughness',.64)):
        push(arg,n.inputs[k])
    return sub(n.outputs['Fac'],.5)
UV=nd.new('ShaderNodeTexCoord').outputs['UV']
xy=nd.new('ShaderNodeSeparateXYZ')
push(UV,xy.inputs[0])
u,v=xy.outputs[0],xy.outputs[1]
# Quarter-sawn wood: long wobbling growth rings plus irregular, thinner pores.
grain=noise(u,v,.34,4.2,2.4)
warp=add(mul(noise(u,v,.54,.22,2.6),9),mul(noise(u,v,.8,1.3,1),2.7))
rings=cos(add(mul(v,math.tau*11),warp))
pores=mul(noise(u,v,1.12,12,4),.84)
wood=add(.5,add(add(mul(grain,.98),mul(rings,.125)),pores))
# Visible twist on yarn, alternating warp/weft underlap and soft nap.
U,V=mul(u,math.tau*38),mul(v,math.tau*38)
warp_thread=bend(cos(U));weft_thread=bend(cos(V))
interlace=mul(cos(U),cos(V))
diagonal=cos(add(mul(u,math.tau*114),mul(v,math.tau*76)))
fabric=add(.5,add(add(mul(sub(warp_thread,weft_thread),.19),mul(interlace,.096)),
  add(mul(diagonal,.039),mul(noise(u,v,1.5,1.5,12,8),.54))))
# Sand and feldspar laid over broad, mottled glaze/hand-pressed ceramic.
stone=add(.5,add(mul(noise(u,v,1,1,3,7),.71),
  add(mul(noise(u,v,1.4,1.4,8,2),.46),mul(noise(u,v,2,2,17),.61))))
rgb=nd.new('ShaderNodeCombineColor')
for i,c in enumerate((wood,fabric,stone)):
    push(N('MINIMUM',N('MAXIMUM',c,0),1),rgb.inputs[i])
em=nd.new('ShaderNodeEmission')
push(rgb.outputs[0],em.inputs['Color'])
push(em.outputs[0],nd.new('ShaderNodeOutputMaterial').inputs['Surface'])
Path(S.render.filepath).parent.mkdir(parents=True,exist_ok=True)
bpy.ops.render.render(write_still=True)
