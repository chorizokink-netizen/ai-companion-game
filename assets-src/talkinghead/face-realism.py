"""Blender 4.3 material pass. Run after transport.mjs prepare."""
import sys
from pathlib import Path
import bpy
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parent))
from portrait_v4 import face_atlas_xyz

source,folder,cast=sys.argv[sys.argv.index('--')+1:]
out=Path(folder)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=source)

def image_for(suffix):
    obj=next(o for o in bpy.data.objects if o.type=='MESH' and
        (o.name.startswith('Skin_') if suffix=='Skin' else o.name.endswith('_'+suffix)))
    bs=next(n for n in obj.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    return obj,bs.inputs['Base Color'].links[0].from_node.image

def pixels(img):
    w,h=img.size
    out=np.empty((h,w,4),dtype=np.float32)
    img.pixels.foreach_get(out.ravel())
    return out

def save(label,data,noncolor=False):
    h,w,_=data.shape
    img=bpy.data.images.new(label,w,h,alpha=True)
    img.colorspace_settings.name='Non-Color' if noncolor else 'sRGB'
    img.pixels.foreach_set(np.asarray(data,dtype=np.float32).ravel())
    img.file_format='PNG'
    img.filepath_raw=str(out/(cast+'-'+label+'.png'))
    img.save()

def ga(a,c,w):
    return np.exp(-((a-c)/w)**2)

def smooth(a,b,n):
    t=np.clip((n-a)/(b-a),0,1)
    return t*t*(3-2*t)

def face_mask(size):
    body,_=image_for('Skin')
    xyz,covered=face_atlas_xyz(body,size,size)
    x,y,z=np.moveaxis(xyz,-1,0)
    ax=np.abs(x)
    face=smooth(.099,.139,-y)*smooth(1.515,1.550,z)*covered
    cheek=ga(ax,.044,.024)*ga(z,1.602,.018)*face
    nose=ga(ax,0,.014)*ga(z,1.614,.025)*face
    forehead=ga(ax,0,.036)*ga(z,1.680,.033)*face
    lip_z=1.570 if cast=='mira' else 1.573
    lip=ga(ax,0,.024)*ga(z,lip_z+.10*ax,.0037)*face
    return x,y,z,face,cheek,nose,forehead,lip

def paint_skin():
    body,img=image_for('Skin')
    color=pixels(img)
    x,y,z,face,cheek,nose,forehead,lip=face_mask(color.shape[0])
    ax=np.abs(x)
    # Half-strength warmth on broader, feathered masks. Neutralizing a
    # little pre-existing red pigment keeps the nose and cheeks from looking
    # inflamed; the correction changes chroma, not the sculpted shadows.
    warm=(ga(ax,.013,.012)*ga(z,1.598,.014)*.67+
          ga(ax,.025,.018)*ga(z,1.575,.016)*.28)*face
    mottling=(.56*np.sin(290*x+60*z)+.22*np.sin(618*z-100*x))*(.008 if cast=='mira' else .003)*face
    tone=np.clip((.78*cheek+.60*ga(ax,.015,.017)*ga(z,1.600,.018)*face+
        .32*ga(ax,.030,.018)*ga(z,1.575,.014)*face)*(1-.91*lip),0,1)
    if cast=='marko':
        tone=np.clip(tone+.40*forehead+.19*ga(ax,.04,.027)*ga(z,1.565,.020)*face,0,1)
    cool=np.array([-.033,.024,.021] if cast=='mira' else [-.048,.033,.036],dtype='f')
    color[:,:,:3]*=(1+mottling[...,None]+warm[...,None]*np.array([.05,-.045,-.054],dtype='f')
      +tone[...,None]*cool)
    if cast=='mira':
        rng=np.random.default_rng(7441)
        marks=np.zeros_like(face)
        for i in range(34):
            cx=rng.uniform(-.046,.049)
            cz=rng.uniform(1.596,1.617)-.16*abs(cx)
            r=rng.uniform(.00031,.00071)
            marks+=rng.uniform(.09,.24)*ga(x,cx,r)*ga(z,cz,r*.83)
        marks+=.34*ga(x,.043,.0011)*ga(z,1.580,.00082)
        color[:,:,:3]*=1-(marks*face)[...,None]*np.array([.69,.99,1.10],dtype='f')
    # Preserve MPFB's lip outline; soft warm transition and a restrained wet band.
    color[:,:,:3]*=1+lip[...,None]*np.array([.019,-.006,-.0025],dtype='f')
    save('skin',np.clip(color,0,1))
    del color,x,y,z,face,cheek,nose,forehead,lip,warm,mottling,tone

    size=1024
    x,y,z,face,cheek,nose,forehead,lip=face_mask(size)
    ax=np.abs(x)
    rough=.62+.105*cheek-.225*nose-.158*forehead-.27*lip
    if cast=='marko':rough+=.035
    u,v=np.meshgrid(np.arange(size),np.arange(size))
    cell=5
    jitter=np.random.default_rng(172).uniform(.24,.76,size=(size//cell+1,size//cell+1,2))
    offsets=jitter[v//cell,u//cell]
    pore=ga(u/cell%1,offsets[...,0],.15)*ga(v/cell%1,offsets[...,1],.165)
    eye_zone=ga(ax,.045,.013)*ga(z,1.623,.006)*face
    fan=z-1.6215-.19*(ax-.040)
    creases=(ga(fan,0,.00063)+.59*ga(fan,-.0027,.00070)+.34*ga(fan,-.0046,.00055))*eye_zone
    lip_grain=(np.sin(x*7200+np.sin(z*640)*.76)**8)*lip
    height=(-.106*pore*(1-.83*lip)*(1-.73*eye_zone)*face
            -.040*creases*(1.22 if cast=='marko' else .66)-.037*lip_grain)
    dy,dx=np.gradient(height)
    n=np.stack((-dx,-dy,np.ones_like(dx)),axis=-1)
    n/=np.linalg.norm(n,axis=-1,keepdims=True)
    packed=np.concatenate((n*.5+.5,rough[...,None]),axis=-1)
    save('surface',np.clip(packed,0,1),True)

def paint_iris():
    _,img=image_for('Eyes')
    rgba=pixels(img)
    h,w,_=rgba.shape
    u,v=np.meshgrid(np.linspace(-1,1,w),np.linspace(-1,1,h))
    r=np.hypot(u,v)
    theta=np.arctan2(v,u)
    iris=smooth(.145,.195,r)*(1-smooth(.40,.47,r))
    ring=ga(r,.28,.067)
    radial=.5*np.cos(53*theta+13*r)+.37*np.sin(91*theta-21*r)+.13*np.cos(127*theta+8*r)
    # Radial fibers and a shaded limbal ring; no painted pure-white highlight.
    rgba[:,:,:3]*=(1+iris[...,None]*(.10*radial+.12*ring-.18*ga(r,.432,.025))[...,None])
    darken=ga(u,-.134,.063)*ga(v,.173,.077)*iris
    rgba[:,:,:3]*=1-.33*darken[...,None]
    save('iris',np.clip(rgba,0,1))

def paint_brows():
    _,img=image_for('Brows')
    old=pixels(img)
    size=384
    h,w,_=old.shape
    xx=np.linspace(0,w-1,size)
    yy=np.linspace(0,h-1,size)
    u,v=np.meshgrid(np.arange(size),np.arange(size))
    a=old[yy.astype(int)[:,None],xx.astype(int)[None,:],3]
    accum=np.zeros_like(a)
    shade=np.zeros_like(a)
    rng=np.random.default_rng(331)
    for lower in (True,False):
        for f in np.linspace(.028,.972,112 if cast=='marko' else 86):
            col=int(f*size)
            # Locate the hand-authored silhouette on each of the two alpha islands.
            valid=np.flatnonzero((a[:,col]>.13)&((np.arange(size)<size*.5)==lower))
            if len(valid)<4:continue
            inward=f if lower else 1-f
            width=valid[-1]-valid[0]
            x0=col+rng.uniform(-1,1)
            y0=valid[0]+width*rng.uniform(.03,.34)
            direction=-1 if lower else 1
            L=direction*(1.1+inward*6.2)*rng.uniform(.68,1.22)
            dy=width*rng.uniform(.63,.97)
            tone=rng.uniform(.61,1.28)
            for t in np.linspace(0,1,max(12,1+int(dy*2))):
                px=x0+L*(.53*t+.47*t*t)
                py=y0+dy*t
                ij=(u>=int(px)-2)&(u<=int(px)+2)&(v>=int(py)-2)&(v<=int(py)+2)
                value=np.exp(-((u[ij]-px)**2+(v[ij]-py)**2)/(.45+.43*(1-t))**2)*(.73+.19*(1-t))
                old_alpha=accum[ij]
                shade[ij]=np.where(value>old_alpha,tone,shade[ij])
                accum[ij]=np.maximum(old_alpha,value)
    rgb=np.array([.065,.044,.032] if cast=='mira' else [.055,.035,.024])
    rgba=np.empty((size,size,4),dtype=np.float32)
    rgba[:,:,:3]=rgb*np.where(shade>0,shade,1)[...,None]
    rgba[:,:,3]=np.maximum(accum*.81,a*.16)
    save('brows',rgba)

def paint_lashes():
    _,img=image_for('Lashes')
    rgba=pixels(img)
    a=rgba[:,:,3]
    rgba[:,:,3]=a**1.18*.95
    rgba[:,:,:3]=np.clip(rgba[:,:,:3]*.89,0,1)
    save('lashes',rgba)

def sculpt_eyes():
    points=np.fromfile(out/(cast+'-eye-pos.bin'),dtype='<i2').reshape(-1,3)
    uv=np.fromfile(out/(cast+'-eye-uv.bin'),dtype='<u2').reshape(-1,2).astype('f')/65535.
    r=np.linalg.norm((uv-.5)*2,axis=-1)
    p=points.astype('f')
    # Recess the pupil/iris by a fraction of a millimeter under a shell
    # sculpted from the globe. Both keep the original deforming eye weights.
    inner=p.copy()
    inner[:,2]-=6*(1-smooth(.28,.48,r))
    shell=p.copy()
    for sign in (-1,1):
        m=sign*p[:,0]>0
        center=(p[m].min(0)+p[m].max(0))*.5
        # Do not dilate glTF Y. The quantized globe touches the positive
        # int16 limit on that axis; scaling beyond it wraps the shell down
        # into the torso. Offset only along the lateral and depth axes.
        shell[m]=p[m]+(p[m]-center)*np.array([.018,0,.018])
        shell[m,2]+=11*(1-smooth(.33,.56,r[m]))*smooth(center[2],center[2]+115,p[m,2])
    for key,positions in [('iris',inner),('cornea',shell)]:
        rounded=np.rint(positions)
        assert np.all((-32767<=rounded)&(rounded<=32767)),key+' exceeds signed normalized position range'
        assert np.max(np.abs(rounded-p))<=28,key+' has a vertex outside the globe envelope'
        rounded.astype('<i2').tofile(out/(cast+'-'+key+'-pos.bin'))

paint_skin()
paint_iris()
paint_brows()
paint_lashes()
sculpt_eyes()
