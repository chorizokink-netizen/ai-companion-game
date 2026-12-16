"""Re-bake fine uniform stubble on the existing Blender beard-proxy UVs.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/stubble_v16.py -- STUBBLE_WORK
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
    upper=1.551+.037*s(.024,.074,u)
    lower=1.494+.024*s(.022,.071,u)
    # Continuous changes across cheek and under the chin; no sharp edge
    # drawn under the old squared texture boundary or on the shirt neck.
    cheek=s(lower,lower+.022,y)*(1-s(upper-.019,upper+.005,y))
    cheek*=s(.024,.073,z)*s(-.78,-.38,ny)*s(-.32,.15,nz)
    side=b(y,1.550,1.575,1.609,1.638)*b(u,.052,.064,.073,.088)*b(z,.016,.045,.077,.106)
    moustache=b(y,1.567,1.573,1.582,1.592)*(1-s(.023,.037,u))*s(.125,.151,z)*s(.002,.009,u)
    lips=(1-s(.022,.035,u))*b(y,1.543,1.551,1.568,1.574)*s(.133,.150,z)
    return np.maximum.reduce([cheek*(1.-lips*.99),side*.67,moustache*.63])

def bake(dir):
    fmt=json.loads((dir/'stubble.json').read_text())
    w,h=fmt['width'],fmt['height']
    read=lambda suffix,n,t:np.fromfile(dir/suffix,dtype=t).reshape(-1,n)
    p=read('position.bin',3,np.float32); n=read('normal.bin',3,np.float32)
    uv=read('uv.bin',2,np.float32)
    t=read('indices.bin',3,np.uint16 if fmt['indexType']=='Uint16Array' else np.uint32)
    _,before=skin.image_pixels(dir/fmt['original'])
    skin.paint_mask=coverage
    mask,_=skin.raster(p,n,uv,t,h,w)
    if not mask.any():raise RuntimeError('No beard coverage in fitted proxy UV')
    # Preserve the physical bounds of the old triangles with a soft UV
    # guard; the new much smaller mask fades well inside this support.
    mask*=skin.step(.016,.138,before[:,:,3])
    rng=np.random.default_rng(4512)
    yy,xx=np.mgrid[:h,:w].astype(np.float32)
    fibers=np.zeros((h,w),np.float32)
    # One short, slender dot per stratified cell. Tiny angle/length
    # variation remains, rather than noisy black clumps or long hair.
    cell=3.0
    for j in range(0,h,3):
        for i in range(0,w,3):
            y=j+1.5+rng.uniform(-.90,.90);x=i+1.5+rng.uniform(-.90,.90)
            a=rng.uniform(-.27,.28)
            y0=max(0,j-2); y1=min(h,j+5);x0=max(0,i-2);x1=min(w,i+5)
            sl=(slice(y0,y1),slice(x0,x1))
            dy=yy[sl]-y;dx=xx[sl]-x
            across=dx+dy*a;along=dy-dx*a
            dot=np.exp(-(across/.64)**2-(along/rng.uniform(.78,1.18))**2)*rng.uniform(.83,1.0)
            fibers[sl]=np.maximum(fibers[sl],dot)
    pixels=np.empty_like(before)
    tone=.028*fibers
    pixels[:,:,:3]=np.stack((.182+tone,.134+tone*.62,.108+tone*.44),axis=-1)
    pixels[:,:,3]=mask*(.028+.33*fibers)
    image=bpy.data.images.new('V16 short stubble • Blender alpha',width=w,height=h,alpha=True)
    image.alpha_mode='STRAIGHT'
    skin.save_image(image,pixels,dir/'stubble-v16.png')
    out={'width':w,'height':h,'peakAlpha':float(pixels[:,:,3].max()),
         'activeMeanAlpha':float(pixels[:,:,3][mask>.14].mean())}
    print(json.dumps(out))

if __name__=='__main__':
    bake(Path(sys.argv[sys.argv.index('--')+1]))
