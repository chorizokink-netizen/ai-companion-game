"""Fine directional follicle texture and a soft beard shadow, Blender 4.3.

  blender -b -t 3 --factory-startup --python-exit-code 1 \
    --python assets-src/characters/stubble_v18.py -- WORK_DIRECTORY

Uses the reconstructed head's conforming beard proxy vertices, UV Jacobian
and stable anatomical frame. All data is original, authored in Blender,
and dedicated to the public domain under CC0-1.0.
"""
import json
import math
from pathlib import Path
import sys
import bpy
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
import face_v6 as skin

def coverage(p,n):
    x,y,z=np.moveaxis(p,-1,0)
    _,ny,nz=np.moveaxis(n,-1,0)
    ax=np.abs(x)
    s,b=skin.step,skin.band
    upper=1.553+.040*s(.023,.081,ax)
    lower=1.500+.025*s(.019,.074,ax)
    # The edge belongs to skin anatomy, not to the rectangular atlas, and
    # falls away over several millimeters on the cheek and under the jaw.
    jaw=s(lower-.009,lower+.024,y)*(1-s(upper-.022,upper+.011,y))
    jaw*=s(.029,.074,z)*s(-.78,-.31,ny)*s(-.35,.15,nz)
    temple=b(y,1.548,1.570,1.621,1.644)*b(ax,.052,.065,.076,.091)*b(z,.015,.039,.078,.112)
    moustache=b(y,1.568,1.574,1.584,1.594)*s(.127,.151,z)*s(.002,.009,ax)*(1-s(.021,.036,ax))
    vermilion=(1-s(.020,.037,ax))*b(y,1.538,1.548,1.571,1.579)*s(.129,.153,z)
    lip_center=(1-s(.012,.029,ax))*b(y,1.546,1.552,1.565,1.572)*s(.109,.142,z)
    jaw*=1.-.999*np.maximum(vermilion,lip_center)
    return np.maximum.reduce([jaw,temple*.63,moustache*.48])

def uv_direction(pos,field,x,y):
    # Map the skin's downward and slightly outward growth vector to UV
    # coordinates, using the local two-column position Jacobian.
    h,w=field.shape
    if not (1<=x<w-1 and 1<=y<h-1):return (0.,-1.)
    if min(field[y-1,x],field[y+1,x],field[y,x-1],field[y,x+1])<.001:return (0.,-1.)
    c=pos[y,x]
    a=(pos[y,x+1]-pos[y,x-1])*.5
    b=(pos[y+1,x]-pos[y-1,x])*.5
    v=np.array((math.copysign(.28,c[0]),-1.,-.16),dtype=np.float32)
    aa=float(a@a);ab=float(a@b);bb=float(b@b)
    d=aa*bb-ab*ab
    if d<1.e-19:return (0.,-1.)
    av=float(a@v);bv=float(b@v)
    u,k=(av*bb-bv*ab)/d,(bv*aa-av*ab)/d
    l=math.hypot(u,k)
    return (u/l,k/l) if l>1.e-5 else (0.,-1.)

def footprint(mask):
    """Distance from the finite proxy border; softens even a tight UV seam."""
    filled=mask>.001
    inside=filled.copy()
    d=np.zeros_like(mask)
    for _ in range(7):
        d+=inside
        inside=(inside&np.roll(inside,1,axis=0)&np.roll(inside,-1,axis=0)
                  &np.roll(inside,1,axis=1)&np.roll(inside,-1,axis=1))
    return skin.step(0.,6.,d)

def bake(dir):
    fmt=json.loads((dir/'stubble.json').read_text())
    w,h=fmt['width'],fmt['height']
    read=lambda file,n,t:np.fromfile(dir/file,dtype=t).reshape(-1,n)
    vertices=read('position.bin',3,np.float32);normals=read('normal.bin',3,np.float32)
    uv=read('uv.bin',2,np.float32)
    tris=read('indices.bin',3,np.uint16 if fmt['indexType']=='Uint16Array' else np.uint32)
    skin.paint_mask=coverage
    mask,pos=skin.raster(vertices,normals,uv,tris,h,w)
    if not np.any(mask>.1):raise RuntimeError('No beard surface in proxy atlas')
    region=footprint(mask)
    mask*=region
    rng=np.random.default_rng(180417)
    yy,xx=np.mgrid[:h,:w].astype(np.float32)
    fibers=np.zeros((h,w),np.float32)
    # A stratified but independently jittered field. Rows never create a
    # dot-grid: the tapered curved strokes have 5–9x their brush width.
    stride=2.47
    count=0
    for j in range(math.ceil(h/stride)):
        for i in range(math.ceil(w/stride)):
            x=(i+.39+.16*(j%2))*stride+rng.uniform(-.91,.91)
            y=(j+.46)*stride+rng.uniform(-.90,.90)
            rx=int(np.clip(round(x),1,w-2));ry=int(np.clip(round(y),1,h-2))
            if mask[ry,rx]<.075:continue
            u,v=uv_direction(pos,mask,rx,ry)
            a=rng.uniform(-.41,.41)
            u,v=(u*math.cos(a)-v*math.sin(a),u*math.sin(a)+v*math.cos(a))
            stem=rng.uniform(1.7,3.55)
            thickness=rng.uniform(.28,.50)
            peak=rng.uniform(.25,.49)
            curve=rng.uniform(-.11,.13)
            left,right=max(0,rx-4),min(w,rx+5)
            top,bottom=max(0,ry-4),min(h,ry+5)
            sl=(slice(top,bottom),slice(left,right))
            out=np.zeros_like(xx[sl])
            # Four coverage samples filter subpixel hair without widening
            # individual shapes into round dark spots after mobile mipmaps.
            for dx,dy in ((-.25,-.25),(.25,-.25),(-.25,.25),(.25,.25)):
                ax=xx[sl]-x+dx;ay=yy[sl]-y+dy
                length=(ax*u+ay*v)/stem
                across=-ax*v+ay*u-curve*stem*length**2
                t=np.clip(length,0.,1.)
                taper=.92-.69*t
                tip=skin.step(-.15,.10,length)*(1.-skin.step(.72,1.05,length))
                amplitude=np.exp(-((across/(thickness*taper+.09))**2))
                out+=peak*tip*amplitude*.25
            fibers[sl]=1.-(1.-fibers[sl])*(1.-out)
            count+=1
    # Neutral diffuse shadow stays even; all variation lives on real fine
    # strands. Gentle grayscale on the beard is what reads at phone distance.
    shadow=.076*mask**1.18
    strand=fibers*mask**1.06
    rgba=np.empty((h,w,4),np.float32)
    rgba[:,:,:3]=(.200,.181,.166)
    rgba[:,:,3]=1.-(1.-shadow)*(1.-strand)
    im=bpy.data.images.new('V18 fine-grain stubble + diffuse shadow',width=w,height=h,alpha=True)
    im.alpha_mode='STRAIGHT'
    skin.save_image(im,rgba,dir/'stubble-v18.png')
    out={'width':w,'height':h,'fibers':count,'peakAlpha':float(rgba[:,:,3].max()),
         'activeMeanAlpha':float(rgba[:,:,3][mask>.14].mean()),'shadowPeak':float(shadow.max()),
         'nonzeroPixels':int((rgba[:,:,3]>.005).sum())}
    print(json.dumps(out))

if __name__=='__main__':
    bake(Path(sys.argv[sys.argv.index('--')+1]))
