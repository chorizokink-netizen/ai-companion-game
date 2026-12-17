"""Hand-authored fabric swatches and vector paint on the production Cloth UVs.
Run in Blender via bake.mjs. No additional mesh, images, fonts or AI assets.
"""
import bpy
import sys
import numpy as np
from pathlib import Path

N = 1024
OUT = Path(sys.argv[-1])

# Flat color swatches, selected individually in sRGB.
PALETTES = {
    'forest': ('#1c4136', '#285344', '#132f2a'),
    'linen': ('#d6c5a7', '#f4e4c9', '#a58c6c'),
    'charcoal': ('#2b333b', '#37434d', '#171d25'),
    'check': ('#34444b', '#a07260', '#bbad8e'),
    'mira-lounge': ('#64536d', '#baa2b8', '#47374e'),
    'marko-lounge': ('#57627a', '#a8aabd', '#39465c'),
}

def color(hexcode):
    return np.array([int(hexcode[k:k+2],16)/255 for k in (1,3,5)], np.float32)

def step(v,a,b):
    v=np.clip((v-a)/(b-a),0,1)
    return v*v*(3-2*v)

def stroke(x,z,points,r):
    m=np.full(x.shape,9,np.float32)
    for (a,b),(c,d) in zip(points,points[1:]):
        ex,ez=c-a,d-b
        t=np.clip(((x-a)*ex+(z-b)*ez)/(ex*ex+ez*ez),0,1)
        m=np.minimum(m,(x-a-t*ex)**2+(z-b-t*ez)**2)
    return 1-step(np.sqrt(m),r*.54,r)

def stripe(p,period,span,offset=0):
    d=np.abs(np.mod((p-offset)/period+.5,1)-.5)
    return 1-step(d,span,span+.020)

def swatch(cast,style,pos):
    x,y,z=np.moveaxis(pos,-1,0)
    front=step(-y,-.014,.045)
    mira=cast=='mira'
    shoulder=1.469 if mira else 1.559
    chest=shoulder-z
    ax=abs(x)
    key=cast+'-lounge' if style=='lounge' else style
    base,high,low=map(color,PALETTES[key])
    field=np.broadcast_to(base,pos.shape).copy()
    def lay(tint,opacity):
        field[:]=field+(tint-field)*np.clip(opacity,0,1)[...,None]
    weave=(np.cos(2*np.pi*x/.0037)*np.cos(2*np.pi*z/.0033))
    drift=.010*np.cos(z*21+x*9)+.008*np.sin(41*x+z*28)
    lay(high,np.clip(.10+.11*weave+drift,0,.25))
    lay(low,np.clip(.04-.07*weave,0,.13))
    # Collar follows the existing visible neckline. The soft cuffs / placket
    # are painted into the garment only; neither skin nor its material changes.
    neck=chest-.030+.145*ax
    collar=front*(1-step(ax,.069,.094))*(1-step(abs(neck-.011),.005,.014))
    if style=='forest':
        wale=np.cos(2*np.pi*(x+.002*np.sin(2*np.pi*z/.009))/.010)
        ribs=stripe(x,.039,.068)
        lay(high,.17+np.maximum(0,wale)*.22)
        lay(low,.33*ribs+np.maximum(0,-wale)*.14)
        lay(low,.79*collar)
        lay(high,.27*collar*stripe(x,.006,.20))
    elif style=='charcoal':
        lay(high,.085*stripe(z,.013,.21))
        lay(low,.72*collar)
        lay(high,.26*front*stroke(x,chest,[(-.070,.033),(-.035,.051),(0,.055),(.035,.051),(.070,.033)],.0024))
    elif style=='linen':
        # Ivory pullover: alternating twist stitches and fine purl columns.
        # Let the original neckline edge define the silhouette; no painted collar.
        pitch=.032
        column=np.mod(x+pitch*.5,pitch)-pitch*.5
        twist=np.sin(2*np.pi*z/.024)
        strand1=stripe(column-.0034*twist,pitch,.052)
        strand2=stripe(column+.0034*twist,pitch,.052)
        pick=step(twist,-.7,.7)
        stitches=strand1*(.60+.40*pick)+strand2*(1-.40*pick)
        thread=.5+.5*np.cos(2*np.pi*(z+.23*abs(column))/.0071)
        purl=stripe(x,pitch,.045,pitch*.5)
        lay(high,.17+stitches*(.26+.26*thread))
        lay(low,.33*purl+.21*stitches*(1-thread))
        lay(high,.095*stripe(z,.0071,.15))
    elif style=='check':
        # Collarless brushed-flannel sweatshirt: plaid continues to the real edge
        # of the mesh. No lapels, buttons, contrasting neckline or faux placket.
        tile=.066
        broadx=stripe(x,tile,.154)
        broadz=stripe(z,tile,.160,1.399)
        lay(high,.48*broadx+.41*broadz+.24*broadx*broadz)
        pin=stripe(x,tile,.023,.014)+stripe(z,tile,.023,1.413)
        lay(low,pin*.37)
        lay(color('#273138'),.29*(stripe(x,tile,.032,-.017)+stripe(z,tile,.030,1.383)))
        twill=.5+.5*np.cos(2*np.pi*(x+.72*z)/.0060)
        lay(high,.085*twill)
    else:
        lay(high,.16*stripe(x,.015,.075))
        lay(high,.16*stripe(z,.021,.036,shoulder))
        zipline=front*(1-step(ax,.007,.013))*step(chest,.061,.092)
        lap=[(.081,.005),(.066,.070),(.030,.110),(.009,.151),(.009,.340)]
        lap2=[(-xx,zz) for xx,zz in lap]
        lay(low,.59*front*(stroke(x,chest,lap,.009)+stroke(x,chest,lap2,.009)))
        lay(high,.74*front*(stroke(x,chest,lap,.0038)+stroke(x,chest,lap2,.0038)))
        lay(low,.33*zipline)
        px=.086
        pocket=[(px-.026,.165),(px+.030,.165),(px+.027,.231),(px+.002,.242),(px-.023,.231),(px-.026,.165)]
        lay(high,.56*front*stroke(x,chest,pocket,.0031))
        bcol=color('#e4dad0')
        for bz in (.170,.236,.302,.368,.434,.5):
            circle=1-step(np.hypot(x,chest-bz),.0025,.0044)
            shadow=1-step(np.hypot(x-.0013,chest-bz-.0018),.0032,.0052)
            lay(low,front*shadow*.75)
            lay(bcol,front*circle*.82)
    return np.clip(field,0,1)

def read_atlas(cast):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(OUT/(cast+'.glb')))
    coords=np.zeros((N,N,3),np.float32)
    coverage=np.zeros((N,N),bool)
    for obj in bpy.context.scene.objects:
        if obj.type!='MESH' or not len(obj.data.materials):continue
        mesh=obj.data
        mesh.calc_loop_triangles()
        uv=mesh.uv_layers.active.data
        points=np.array([tuple(obj.matrix_world @ q.co) for q in mesh.vertices],np.float32)
        for tri in mesh.loop_triangles:
            mat=mesh.materials[tri.material_index]
            if not mat or not mat.name.startswith('Rocketbox_Cloth'):continue
            u=np.array([tuple(uv[i].uv) for i in tri.loops],np.float32)*N-.5
            v=points[list(tri.vertices)]
            (l,b)=np.maximum(0,np.floor(u.min(0))).astype(int)
            (r,t)=np.minimum(N-1,np.ceil(u.max(0))).astype(int)
            ii,jj=np.meshgrid(np.arange(l,r+1)-u[0,0],np.arange(b,t+1)-u[0,1])
            (a1,a2),(b1,b2)=u[1:]-u[0]
            det=a1*b2-a2*b1
            if abs(det)<.00001:continue
            p=(ii*b2-jj*b1)/det
            q=(a1*jj-a2*ii)/det
            take=(p>=-.002)&(q>=-.002)&(p+q<=1.002)
            coords[b:t+1,l:r+1][take]=(v[0]+p[...,None]*(v[1]-v[0])+q[...,None]*(v[2]-v[0]))[take]
            coverage[b:t+1,l:r+1][take]=True
    assert coverage.sum()>50000,(cast,coverage.sum())
    # Dilate the painted islands for mip UVs; carry Blender positions over
    # rather than averaging disparate seams or borrowing another island.
    dil=coverage.copy()
    for _ in range(13):
        for axis,delta in [(0,1),(0,-1),(1,1),(1,-1)]:
            take=~dil & np.roll(dil,delta,axis)
            coords[take]=np.roll(coords,delta,axis)[take]
            dil[take]=True
    return coords,dil

for cast,styles in [('mira',['forest','linen','lounge']),('marko',['charcoal','check','lounge'])]:
    coords,painted=read_atlas(cast)
    for style in styles:
        cover=np.ones((N,N,4),np.float32)
        cover[:,:,:3]=color(PALETTES[cast+'-lounge' if style=='lounge' else style][0])
        cover[:,:,:3][painted]=swatch(cast,style,coords[painted])
        name=cast+'-'+style
        image=bpy.data.images.new(name,N,N,alpha=False)
        image.colorspace_settings.name='Non-Color'
        image.pixels.foreach_set(cover.ravel())
        image.filepath_raw=str(OUT/(name+'.png'))
        image.file_format='PNG'
        image.save()
        print('AUTHORED',name,int(painted.sum()))
