"""Blender 4.3: call-only skin microrelief, warmth, gloss and fitted fibre maps.

Input UV coordinates are native glTF, positive V down in the map image.
Geometry and in-game appearance do not change. The PNG is linear data.
"""
import json
from pathlib import Path
import sys
import bpy
import numpy as np

W=Path(sys.argv[sys.argv.index('--')+1])
SEX=sys.argv[sys.argv.index('--')+2]
D=2048
BODY_FILE='Male_Body' if SEX=='man' else 'Female_Body'
bpy.ops.wm.read_factory_settings(use_empty=True)

def soft(a,b,d):
    t=np.clip((d-a)/(b-a),0.,1.);return t*t*(3-2*t)
def ga(x,w):return np.exp(-((x/w)**2))
def smooth2(t):return t*t*(3.-2.*t)
def hash2(ix,iy):
    x=ix.astype(np.uint32)*np.uint32(73856093)^iy.astype(np.uint32)*np.uint32(19349663)
    x=x^(x>>np.uint32(13));x*=np.uint32(1274126177)
    return (x^(x>>np.uint32(16))).astype(np.float64)/4294967295.0

def readalpha(part):
    file=W/(part+'.alpha')
    dim=json.loads((W/(part+'.json')).read_text())
    return np.fromfile(file,'u1').reshape(dim['height'],dim['width']).astype(np.float32)/255.

def sample(data,uv):
    h,w=data.shape
    x=np.clip(uv[...,0]*w-.5,0,w-1.0001)
    y=np.clip(uv[...,1]*h-.5,0,h-1.0001)
    l=x.astype(np.int32); b=y.astype(np.int32)
    dx=x-l;dy=y-b
    return ((1.-dx)*data[b,l]+dx*data[b,l+1])*(1.-dy)+((1.-dx)*data[b+1,l]+dx*data[b+1,l+1])*dy

male=SEX=='man'
mouthY=1.5609 if male else 1.5700
source_alpha=readalpha('Body')
def lip_shape(p,uv):
    x,y,z=p.T; u=np.abs(x)
    lips=(1-soft(.020 if male else .021,.036 if male else .033,u))*soft(.108,.131,z)
    if male:
        # Exact Blender v19 vermilion coverage retained by the v22 stock avatar.
        # The filter only excludes unrelated non-opaque map islands.
        source=1.-sample(source_alpha,uv)
        return soft(.055,.64,source)*soft(mouthY-.023,mouthY-.010,y)*(1-soft(mouthY+.008,mouthY+.019,y))*lips
    center=mouthY-.0021*soft(.005,.029,u)
    cupid=.00085*np.cos((u-.008)*252.)*ga(u,.017)
    top=center+.0068*(1-soft(.014,.028,u))+cupid
    bottom=center-.0066*(1-soft(.014,.030,u))
    return soft(bottom-.0019,bottom+.0012,y)*(1-soft(top-.0014,top+.0016,y))*lips

def microcall(p,uv):
    x,y,z=p.T;u=np.abs(x)
    lip=lip_shape(p,uv)
    face=soft(.051,.096,z)*soft(1.50,1.525,y)*(1-soft(1.705,1.738,y))
    face*=1-soft(.071,.113,u)
    # Slightly less texture on eyelids and thin under-eye skin. No baked
    # age lines: those stay in the separately loaded existing age finish.
    lid=ga(u-.032,.019)*ga(y-1.6326,.0102)*soft(.097,.139,z)
    nose=ga(u,.020)*ga(y-1.606,.028)*soft(.131,.159,z)
    lower=ga(y-1.554,.027)*(1-soft(.027,.059,u))
    def pores(scale1,scale2,ax,ay):
        Q=(x*scale1 + .23*np.sin(z*309.+ax)+.074*np.sin(y*443.))
        S=(y*scale2 + .19*np.sin(z*241.+ay)+.061*np.sin(x*417.))
        ix=np.floor(Q).astype(np.int32);iy=np.floor(S).astype(np.int32)
        rnd=hash2(ix,iy)
        z0=hash2(ix+117,iy-173)
        z1=hash2(ix-32,iy+257)
        d=((Q-ix-.50-(z0-.50)*.46)/(.88+.21*z1))**2+(S-iy-.50-(z1-.50)*.46)**2
        w=.09+.142*rnd
        pits=np.exp(-d/(w*w))
        rim=np.exp(-d/((w*1.52)**2))-.88*pits
        return (.075+.093*rnd)*rim-(.12+.19*rnd)*pits
    height=(pores(1490,1680,.7,-.32)*.78+pores(2240,2330,-.8,.24)*.46)
    # Low-amplitude broken ridges in the vermilion, not a drawn outline.
    ridge=.073*np.sin(x*4150.+.55*np.sin(y*181.+x*214.))
    ridge+=.046*np.sin(x*6458.+.67*np.sin(y*608.))
    height=height*face*(.70+.35*nose+.12*lower)*(1-.69*lid)*(1-.79*lip)+ridge*lip
    # Preserve skin tint and diffuse albedo. These are strength masks, read
    # by the portrait renderer after applying the player's existing dye.
    cheeks=ga(u-(.043 if male else .042),.0230)*ga(y-(1.5925 if male else 1.596),.0245)*soft(.088,.138,z)
    tip=ga(u,.014)*ga(y-1.592,.0145)*soft(.125,.157,z)
    temple=.14*ga(u-.052,.018)*ga(y-1.638,.025)*soft(.083,.121,z)
    variation=.96+.04*np.cos(410.*x)*np.sin(195.*y+47.*z)
    blush=np.clip(((.59 if male else .66)*cheeks+.38*tip+temple)*(1-.77*lip)*(1-.58*lid)*variation,0.,1.)
    gloss=np.clip(.92*lip+.15*nose*(1.-lip),0.,1.)
    return np.stack((.50+height,blush,gloss),axis=1)

def face_polygon_atlas():
    p=np.fromfile(W/'position.bin','<f4').reshape(-1,3)
    uv=np.fromfile(W/'uv.bin','<f4').reshape(-1,2)
    tri=np.fromfile(W/'index.bin','<u4').reshape(-1,3)
    center=p[tri].mean(axis=1)
    # Leave all non-face UV tiles at neutral so the optional atlas cannot
    # affect clothing, neck seam, torso, fingers or the lower render.
    use=(center[:,1]>1.484)&(center[:,1]<1.745)&(center[:,2]>.034)&(np.abs(center[:,0])<.116)
    bits=np.zeros((D,D,3),dtype=np.float32);bits[:,:,0]=.5
    coverage=np.zeros((D,D),dtype=bool)
    # No projected shortcuts: each pixel uses its exact barycentric
    # position on the surface triangle and the exact native UV.
    for ids in tri[use]:
        pts=uv[ids]*D
        lo=np.maximum(0,np.floor(pts.min(axis=0)).astype(int))
        hi=np.minimum(D-1,np.ceil(pts.max(axis=0)).astype(int))
        if (hi<lo).any():continue
        X,Y=np.meshgrid(np.arange(lo[0],hi[0]+1)+.5,np.arange(lo[1],hi[1]+1)+.5)
        coords=np.stack((X.ravel(),Y.ravel()),axis=1)
        ab,ac=pts[1]-pts[0],pts[2]-pts[0]
        den=ab[0]*ac[1]-ab[1]*ac[0]
        if abs(den)<1e-8:continue
        xy=coords-pts[0]
        u=(xy[:,0]*ac[1]-xy[:,1]*ac[0])/den
        v=(ab[0]*xy[:,1]-ab[1]*xy[:,0])/den
        inhabited=(u>=0)&(v>=0)&(u+v<=1)
        if not inhabited.any():continue
        X0=coords[inhabited];uv_local=X0/D
        X,Y=X0[:,0].astype(int),X0[:,1].astype(int)
        world=p[ids[0]]+(p[ids[1]]-p[ids[0]])*u[inhabited,None]+(p[ids[2]]-p[ids[0]])*v[inhabited,None]
        bits[Y,X]=microcall(world,uv_local);coverage[Y,X]=True
    # Pad the native face islands by three pixels before filtering/mipmaps.
    # This never reaches another UV island and keeps an edge from sampling
    # an abrupt neutral pore height outside the face.
    for _ in range(3):
        old=coverage.copy()
        for ax,s in ((0,-1),(0,1),(1,-1),(1,1)):
            where=np.roll(old,s,axis=ax)&~coverage
            bits[where]=np.roll(bits,s,axis=ax)[where]
            coverage[where]=True
    # Fine data steps remain beneath-visible at actual height. Quantized
    # data allows deterministic lossless compression without chroma bleed.
    bits[:,:,0]=np.round(np.clip(bits[:,:,0],0.,1.)*128.)/128.
    bits[:,:,1:]=np.round(np.clip(bits[:,:,1:],0.,1.)*100.)/100.
    return bits,coverage

def fibres(part):
    texture=readalpha(part)
    U,V=np.meshgrid((np.arange(D)+.5)/D,(np.arange(D//2)+.5)/(D//2))
    base=sample(texture,np.stack((U,V),axis=2))
    if part=='Brows':
        flow=np.sin(2*np.pi*(U*147.0+V*48.0+.38*np.sin(V*12.+U*8.)))
        cross=np.cos(2*np.pi*(U*71.-V*64.+.16*np.sin(V*28.+U*6.)))
        strands=.81+.12*flow+.07*cross
    else:
        flow=np.sin(2*np.pi*(U*123.0+V*79.0+.17*np.sin(U*20.)))
        strands=.87+.13*flow
    atlas=np.clip(base*(.79+.21*strands)
                  +.10*soft(.04,.44,base)*(1-soft(.62,.95,base))*strands,0.,1.)
    atlas=np.round(atlas*60.)/60.
    return atlas

RGB,coverage=face_polygon_atlas()
A=np.concatenate((fibres('Brows'),fibres('Lashes')),axis=0)*.75+.25
combo=np.dstack((RGB,A)).astype(np.float32)
img=bpy.data.images.new('CallFaceV24_'+SEX,D,D,alpha=True)
img.colorspace_settings.name='Non-Color';img.alpha_mode='STRAIGHT'
img.pixels.foreach_set(np.ascontiguousarray(combo[::-1]).ravel())
img.filepath_raw=str(W/'call-face-rgba.png');img.file_format='PNG';img.save();img.pack()
pbr=bpy.data.materials.new('CallSurface_'+SEX)
pbr.use_nodes=True
tex=pbr.node_tree.nodes.new('ShaderNodeTexImage');tex.image=img
tex.label='R pore height / G warmth / B gloss / A brow+lashing coverage'
(W/'call-face-audit.json').write_text(json.dumps({
 'sex':SEX,'sourceNode':BODY_FILE,'size':[D,D],'flipY':False,'linear':True,
 'mappedFacePixels':int(coverage.sum()),
 'channelRanges':[(float(np.min(combo[:,:,i])),float(np.max(combo[:,:,i]))) for i in range(4)],
 'provenance':'Original Blender microdetail and fitted CC0 MakeHuman texture masks',
},indent=2)+'\n')
bpy.ops.wm.save_as_mainfile(filepath=str(W/'call-face-v24.blend'),compress=True)
