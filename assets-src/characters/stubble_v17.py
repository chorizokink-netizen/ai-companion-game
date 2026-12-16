"""Dark, even micro-stubble on the exact released Blender proxy topology.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/stubble_v17.py -- STUBBLE_WORK
"""
import sys
import json
from pathlib import Path
import numpy as np
import bpy
sys.path.insert(0,str(Path(__file__).resolve().parent))
import face_v6 as skin

def coverage(p,n):
    x,y,z=np.moveaxis(p,-1,0)
    _,ny,nz=np.moveaxis(n,-1,0)
    u=np.abs(x)
    s=skin.step;b=skin.band
    upper=1.555+.036*s(.024,.077,u)
    lower=1.496+.023*s(.021,.071,u)
    # A gentle vanishing edge on the cheeks and below the mandible.
    # No rectangular tint or texture plate runs down the neck.
    jaw=s(lower,lower+.024,y)*(1-s(upper-.019,upper+.006,y))
    jaw*=s(.026,.078,z)*s(-.77,-.36,ny)*s(-.32,.14,nz)
    side=b(y,1.550,1.574,1.610,1.640)*b(u,.051,.063,.073,.090)*b(z,.015,.044,.077,.107)
    whiskers=b(y,1.568,1.573,1.582,1.590)*(1-s(.023,.037,u))*s(.125,.151,z)*s(.002,.009,u)
    lips=(1-s(.022,.038,u))*b(y,1.540,1.550,1.570,1.578)*s(.127,.151,z)
    clear_mid_chin=(1-s(.014,.028,u))*b(y,1.548,1.553,1.560,1.568)*s(.111,.145,z)
    jaw*=1.-.997*np.maximum(lips,clear_mid_chin)
    return np.maximum.reduce([jaw,side*.73,whiskers*.53])

def bake(dir):
    fmt=json.loads((dir/'stubble.json').read_text())
    w,h=fmt['width'],fmt['height']
    read=lambda suffix,n,t:np.fromfile(dir/suffix,dtype=t).reshape(-1,n)
    p=read('position.bin',3,np.float32); n=read('normal.bin',3,np.float32)
    uv=read('uv.bin',2,np.float32)
    t=read('indices.bin',3,np.uint16 if fmt['indexType']=='Uint16Array' else np.uint32)
    _,before=skin.image_pixels(dir/fmt['original'])
    skin.paint_mask=coverage
    mask,pos=skin.raster(p,n,uv,t,h,w)
    if not mask.any():raise RuntimeError('No beard coverage in fitted proxy UV')
    # Guard the former proxy edges without inheriting the old atlas's
    # individual marks. Neighbor maxima reconstruct its overall footprint.
    envelope=np.maximum.reduce([np.roll(np.roll(before[:,:,3],j,axis=0),i,axis=1)
                                for j in (-3,0,3) for i in (-3,0,3)])
    # Preserve the three-dimensional silhouette fade where the mesh edges
    # happen to follow the jaw line; no alpha jump on the UV boundary.
    mask*=skin.step(.004,.095,envelope)
    rng=np.random.default_rng(180417)
    yy,xx=np.mgrid[:h,:w].astype(np.float32)
    fibers=np.zeros((h,w),np.float32)
    # Slightly more area per mark but the same short hair scale. Keep one
    # jittered follicle per cell so the cheeks look even, never spotty.
    step=4
    for j in range(0,h,step):
        for i in range(0,w,step):
            y=j+1.5+rng.uniform(-.75,.75);x=i+1.5+rng.uniform(-.75,.75)
            rx=max(0,min(w-1,int(x))); ry=max(0,min(h-1,int(y)))
            if mask[ry,rx]<.006:continue
            local=pos[ry,rx]
            a=-.17*np.sign(local[0])+rng.uniform(-.25,.25)
            y0=max(0,j-3);y1=min(h,j+7);x0=max(0,i-3);x1=min(w,i+7)
            sl=(slice(y0,y1),slice(x0,x1))
            dy=yy[sl]-y;dx=xx[sl]-x
            across=dx+dy*a;along=dy-dx*a
            dot=np.exp(-(across/rng.uniform(.91,1.04))**2-(along/rng.uniform(1.17,1.43))**2)
            fibers[sl]=np.maximum(fibers[sl],dot*rng.uniform(.88,1.))
    pixels=np.empty_like(before)
    # The hair pigments are held nearly neutral; existing room light
    # supplies their warmth. All the dark variation is micro-fiber alpha.
    pixels[:,:,:3]=(.155,.120,.102)
    pixels[:,:,3]=mask*(.018+.750*fibers)
    image=bpy.data.images.new('V17 close charcoal stubble • Blender alpha',width=w,height=h,alpha=True)
    image.alpha_mode='STRAIGHT'
    skin.save_image(image,pixels,dir/'stubble-v17.png')
    valid=mask>.14
    out={'width':w,'height':h,'peakAlpha':float(pixels[:,:,3].max()),
         'activeMeanAlpha':float(pixels[:,:,3][valid].mean()),
         'oldActiveMeanAlpha':float(before[:,:,3][valid].mean())}
    print(json.dumps(out))

if __name__=='__main__':
    bake(Path(sys.argv[sys.argv.index('--')+1]))
