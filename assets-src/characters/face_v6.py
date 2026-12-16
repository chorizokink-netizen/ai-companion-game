"""Blender 4.3 offline facial sculpt, hairstyle-independent.

blender -b -t 4 --python face_v6.py -- EXTRACTED CC0_BASE_TARGETS CC0_AGE_TARGETS
The source geometry is the signed-off MakeHuman MH08 mesh.  Blender's
BVHTree transfers the official 25-to-90 age macro deltas to each mobile
retopology, localised to the face, preserving hairline, eye fit and rig.
Analytic falloffs are sculpt brushes in the same rest coordinates for
all meshes (glTF x/right, y/up, +z/front). Texture baking uses Blender images.
"""
import bpy
import json
import sys
import numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1)
    return v*v*(3-2*v)

def band(x,a,b,c,d):
    return step(a,b,x)*(1-step(c,d,x))

def unit(a):
    return a/np.maximum(np.linalg.norm(a,axis=-1,keepdims=True),1e-12)

def sculpt(p,male,part):
    x,y,z=p.T
    u=np.abs(x)
    r=p.copy()
    if male:
        # Keep the 5.x shoulder fit in the baked model, so attachment cloaks
        # and tee silhouettes align with the shirt fit at runtime.
        shoulder=band(y,1.14,1.36,1.43,1.51)*(1-step(.22,.39,u))
        neck=band(y,1.409,1.450,1.487,1.526)*band(u,0,.020,.071,.112)
        r[:,0]+=x*(.13*shoulder+.22*neck)
        jaw=band(y,1.488,1.527,1.560,1.616)*band(u,.010,.038,.071,.104)*band(z,.014,.066,.148,.176)
        ramus=band(y,1.494,1.531,1.570,1.618)*band(u,.028,.050,.071,.104)*band(z,.012,.052,.109,.137)
        chin=band(y,1.500,1.524,1.538,1.554)*(1-step(.035,.050,u))*step(.105,.142,z)
        cheeks=band(y,1.552,1.568,1.591,1.616)*band(u,.031,.053,.072,.089)*band(z,.049,.091,.119,.146)
        r[:,0]+=np.sign(x)*(.0071*jaw+.0011*ramus+.0030*chin*step(.002,.021,u)-.0018*cheeks)
        r[:,1]-=.0040*chin+.0011*ramus*(1-step(1.530,1.554,y))
        r[:,2]+=.0053*chin+.0010*ramus-.0028*cheeks
        # Brow ridge above orbital rim; lips and eye aperture are untouched.
        brow=np.exp(-((y-(1.642-.011*step(.027,.062,u)))/.0095)**2)*band(u,.010,.020,.049,.068)*step(.096,.126,z)
        glabella=band(y,1.625,1.638,1.646,1.661)*(1-step(.009,.027,u))*step(.128,.152,z)
        r[:,2]+=.0050*brow+.0038*glabella
        throat=band(y,1.420,1.442,1.459,1.482)*step(.052,.073,z)
        larynx=np.exp(-((y-1.452)/.010)**2)*(1-step(.004,.019,u))
        tendon=1-step(.005,.014,np.abs(u-(.028+.18*(y-1.457))))
        r[:,2]+=throat*(.0094*larynx+.00165*tendon)
        if part=='Brows':
            taper=band(u,.010,.023,.042,.063)
            r[:,1]+=taper*((r[:,1]-1.640)*.37-.0004)
            r[:,2]+=.0007+.0004*taper
    else:
        # Mature cheek planes, defined jaw and slightly longer chin. Keep
        # original eye shape, hairline, mouth expression and identity.
        cheek=band(y,1.558,1.573,1.598,1.626)*band(u,.021,.045,.066,.086)*band(z,.052,.098,.126,.159)
        zyg=band(y,1.589,1.609,1.619,1.641)*band(u,.032,.049,.064,.082)*band(z,.055,.098,.133,.154)
        chin=band(y,1.508,1.526,1.538,1.555)*(1-step(.027,.044,u))*step(.101,.139,z)
        jaw=band(y,1.508,1.534,1.555,1.589)*band(u,.018,.036,.053,.080)*band(z,.037,.070,.116,.148)
        r[:,0]+=np.sign(x)*(.0016*jaw+.0011*zyg-.0021*cheek)
        r[:,1]-=.0028*chin
        r[:,2]+=.0028*chin+.0021*zyg-.0032*cheek
    return r

class NativeAge:
    def __init__(self,male,src,age_dir):
        v=[]; f=[]; group=''
        for ln in (src/'base.obj').read_text().splitlines():
            p=ln.split()
            if not p: continue
            if p[0]=='v': v.append(tuple(map(float,p[1:4])))
            if p[0]=='g': group=p[1]
            if p[0]=='f' and group=='body':
                ids=[int(t.split('/')[0])-1 for t in p[1:]]
                f.extend((ids[0],ids[k],ids[k+1]) for k in range(1,len(ids)-1))
        v=np.asarray(v,dtype=np.float64)
        ids=np.unique(f)
        profiles=(('asian-male',.80),('caucasian-male',.20)) if male else (('caucasian-female',1.),)
        def get(target,suffix):
            dest=np.zeros_like(v)
            source=(src if suffix=='young' else age_dir)/(target+'-'+suffix+'.target')
            for ln in source.read_text().splitlines():
                p=ln.split()
                if len(p)==4 and p[0].isdigit():dest[int(p[0])]=tuple(map(float,p[1:]))
            return dest
        def xyz(c):
            zmin=c[ids,1].min()
            return np.column_stack((c[:,0],c[:,1]-zmin,c[:,2]))*(1.75/(c[ids,1].max()-zmin))
        young=sum((get(k,'young')*w for k,w in profiles))
        old=sum((get(k,'old')*w for k,w in profiles))
        before=xyz(v+young)
        after=xyz(v+young+(old-young)*(((30 if male else 29)-25)/65))
        tris=[t for t in f if max(before[i,1] for i in t)>1.48]
        self.tree=BVHTree.FromPolygons(before.tolist(),tris,all_triangles=True)
        self.tris=tris
        self.p=[Vector(p) for p in before]
        self.delta=after-before
    def __call__(self,p,part):
        out=np.zeros_like(p)
        if part=='Teeth': return out # the custom chin/jaw edits preserve the oral cavity
        for i in np.flatnonzero((p[:,1]>1.485)&(p[:,1]<1.679)&(p[:,2]>.029)):
            po,_,idx,dist=self.tree.find_nearest(Vector(p[i]),.037)
            if idx is None:continue
            tri=self.tris[idx]
            w=barycentric_transform(po,*(self.p[q] for q in tri),Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)))
            out[i]=np.sum(np.array(w)[:,None]*self.delta[list(tri)],axis=0)
        x,y,z=p.T
        # This build edits faces only. A compact falloff preserves body/clothes
        # and the existing scalp cap landmarks shared by all hairstyles.
        mask=band(y,1.485,1.521,1.639,1.679)*step(.029,.090,z)
        # Keep the elliptical eyelid seam aligned to original eyes and lashes.
        orbital=np.exp(-((y-(1.615 if p[:,1].max()<1.74 and part=='Lashes' else 1.618))/.013)**2-((np.abs(x)-.033)/.024)**2)*step(.09,.12,z)
        return out*(mask*(1-.82*orbital))[:,None]

DT={'Float32Array':np.float32,'Uint32Array':np.uint32,'Uint16Array':np.uint16,'Uint8Array':np.uint8}
def read(dir,name,key,types,dims=-1):
    a=np.fromfile(dir/f'{name}.{key}.bin',dtype=DT[types[key]])
    return a.reshape(-1,dims) if dims>0 else a

def normalized_normals(p,n,tris,old_p):
    # Relative reconstruction compensates for age/brush surfaces without
    # overwriting authored smooth/custom glTF normals.
    _,gx=np.unique(np.rint(old_p*1e5).astype(np.int32),axis=0,return_inverse=True)
    def loop_normals(points):
        tri=points[tris]
        faces=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        vert=np.zeros((np.max(gx)+1,3))
        for i in range(3):np.add.at(vert,gx[tris[:,i]],faces)
        return unit(vert)[gx]
    return unit(n+loop_normals(p)-loop_normals(old_p))

def patch(dir,name,types,male,age):
    readv=lambda key,n=3:read(dir,name,key,types,n)
    write=lambda key,a: np.asarray(a,dtype=DT[types[key]]).tofile(dir/f'{name}.{key}.new')
    p=readv('POSITION')
    n=readv('NORMAL')
    t=readv('indices',3)
    part=name.split('_')[-1]
    d=age(p,part)
    q=sculpt(p+d,male,part)
    nn=normalized_normals(q,n,t,p)
    write('POSITION',q)
    write('NORMAL',nn)
    for k in range(6):
        key=f'{k}-POSITION'
        if key not in types:break
        dp=readv(key)
        qp=sculpt(p+dp+d,male,part)
        write(key,qp-q)
        key=f'{k}-NORMAL'
        if key in types:
            dn=readv(key)
            changed=np.max(np.abs(dp),axis=1)>1.e-7
            morph_normals=normalized_normals(qp,unit(n+dn),t,p+dp)-nn
            unchanged=(np.max(np.abs(dn),axis=1)<1.e-7)&~changed
            morph_normals[unchanged]=0
            write(key,morph_normals)
    return p,q,nn,t

def paint_mask(p,n):
    x,y,z=np.moveaxis(p,-1,0)
    u=np.abs(x)
    _,ny,nz=np.moveaxis(n,-1,0)
    # A short boxed beard, with a second separately-faded moustache lobe.
    lean=.0010*np.sin(x*147+z*85)+.0007*np.sin(y*440+x*210)
    upper=1.542+.040*step(.026,.075,u)+lean
    lower=1.502+.025*step(.025,.075,u)+lean*.65
    cheek=step(lower,lower+.010,y)*(1-step(upper-.008,upper+.006,y))*step(.023,.078,z)
    cheek*=step(-.80,-.31,ny)*step(-.28,.13,nz)
    sideburn=band(y,1.548,1.574,1.618,1.641)*band(u,.052,.062,.077,.089)*band(z,.016,.047,.076,.107)
    whisker=band(y,1.568,1.573,1.581,1.588)*(1-step(.024,.037,u))*step(.129,.145,z)
    whisker*=step(.001,.006,u)*step(.13,.5,nz)
    lip=(1-step(.022,.032,u))*band(y,1.544,1.550,1.568,1.572)*step(.136,.148,z)
    cheek*=1-.99*lip
    return np.maximum.reduce([cheek,sideburn*.85,whisker*.76])

def raster(p,n,uv,t,h,w):
    # Blender image pixels use bottom-left, while the shipped UVs use top-left.
    mask=np.zeros((h,w),np.float32)
    xyz=np.zeros((h,w,3),np.float32)
    for pts in t:
        if np.max(p[pts,1])<1.486 or np.min(p[pts,1])>1.653 or np.max(p[pts,2])<.011:continue
        a,b,c=uv[pts]*[w,h]-.5
        mn=np.maximum(np.floor(np.min([a,b,c],axis=0)).astype(int),0)
        mx=np.minimum(np.ceil(np.max([a,b,c],axis=0)).astype(int),[w-1,h-1])
        if np.any(mx<mn):continue
        xs,ys=np.meshgrid(np.arange(mn[0],mx[0]+1),np.arange(mn[1],mx[1]+1))
        q0=b-a;q1=c-a
        det=q0[0]*q1[1]-q0[1]*q1[0]
        if abs(det)<1.e-5:continue
        u=((xs-a[0])*q1[1]-(ys-a[1])*q1[0])/det
        v=((ys-a[1])*q0[0]-(xs-a[0])*q0[1])/det
        ok=(u>=-.007)&(v>=-.007)&(u+v<=1.007)
        lo=ys[ok]; xx=xs[ok]; yy=h-1-lo
        q=np.stack((1-u[ok]-v[ok],u[ok],v[ok]),axis=1)
        pos=q@p[pts]
        value=paint_mask(pos,unit(q@n[pts]))
        better=value>mask[yy,xx]
        mask[yy[better],xx[better]]=value[better]
        xyz[yy[better],xx[better]]=pos[better]
    return mask,xyz

def image_pixels(path):
    im=bpy.data.images.load(str(path),check_existing=False)
    w,h=im.size
    out=np.empty(w*h*4,dtype=np.float32)
    im.pixels.foreach_get(out)
    return im,out.reshape(h,w,4)

def save_image(im,pix,path):
    im.pixels.foreach_set(np.asarray(pix,dtype=np.float32).reshape(-1))
    im.update()
    im.filepath_raw=str(path)
    im.file_format='PNG'
    im.save()

def beard_bake(dir,meta,p,q,n,t):
    key='Male_Body'
    media=dir/meta['texture']
    skin,pix=image_pixels(media)
    h,w,_=pix.shape
    uv=read(dir,key,'TEXCOORD_0',meta,2)
    mask,pos=raster(q,n,uv,t,h,w)
    rng=np.random.default_rng(20261216)
    # Whiskers follow the downward growth direction, angled at jaw sides.
    # A root tint baked into skin and a raised semi-transparent fiber map
    # together give readable two-day growth rather than painted hard edges.
    seed=rng.random((h,w),dtype=np.float32)
    strand=np.maximum.reduce([seed*.84,np.roll(seed,1,axis=0)*.66,np.roll(seed,-1,axis=1)*.34])
    coarse=.82+.18*np.sin(pos[:,:,0]*184+pos[:,:,1]*224+np.sin(pos[:,:,2]*171))
    root=mask*coarse*(.21+.18*np.maximum((strand-.52)/.48,0))
    pix[:,:,:3]*=1-root[:,:,None]*np.array([.92,.74,.58],dtype=np.float32)
    save_image(skin,pix,dir/'skin-v6.png')
    # Crop empty atlas space for the separate beard proxy (~240² typical).
    yy,xx=np.nonzero(mask>1.e-4)
    if not len(yy):raise ValueError('empty beard mask')
    y0,y1=max(0,yy.min()-3),min(h,yy.max()+4)
    x0,x1=max(0,xx.min()-3),min(w,xx.max()+4)
    alpha=mask*coarse*(.23+.46*step(.48,.83,strand))
    region=(slice(y0,y1),slice(x0,x1))
    small=np.zeros((y1-y0,x1-x0,4),dtype=np.float32)
    variation=seed[region]*.063*(mask[region]>.002)
    small[:,:,:3]=np.stack((.128+variation,.089+variation*.61,.067+variation*.58),axis=-1)
    small[:,:,3]=alpha[region]
    im=bpy.data.images.new('Beard fibers V6',width=x1-x0,height=y1-y0,alpha=True)
    im.alpha_mode='STRAIGHT'
    save_image(im,small,dir/'beard-v6.png')

    face_ids=[]
    for tri in t:
        test=np.vstack((q[tri],q[tri].mean(axis=0)))
        test_n=unit(np.vstack((n[tri],n[tri].mean(axis=0))))
        if paint_mask(test,test_n).max()>.003:face_ids.append(tri)
    tri=np.asarray(face_ids,dtype=np.int32)
    ids,remap=np.unique(tri,return_inverse=True)
    names={}
    def write(attr,data,dtype=None):
        typ=dtype or meta[attr]
        names[attr]=typ
        np.asarray(data,dtype=DT[typ]).tofile(dir/f'Male_Beard_V6.{attr}.bin')
    # Small lift prevents z-fighting even when the mouth and chin deform.
    qoff=q[ids]+n[ids]*.00098
    write('POSITION',qoff)
    write('NORMAL',n[ids])
    uv2=uv[ids].copy()
    uv2[:,0]=(uv2[:,0]*w-x0)/(x1-x0)
    uv2[:,1]=(uv2[:,1]*h-(h-y1))/(y1-y0)
    write('TEXCOORD_0',np.clip(uv2,0,1))
    write('indices',remap,'Uint16Array')
    for key2 in ('JOINTS_0','WEIGHTS_0'):
        write(key2,read(dir,key,key2,meta,4)[ids])
    for k in range(6):
        kn=f'{k}-NORMAL'
        kp=f'{k}-POSITION'
        dp=np.fromfile(dir/f'{key}.{kp}.new',dtype=np.float32).reshape(-1,3)[ids]
        dn=np.fromfile(dir/f'{key}.{kn}.new',dtype=np.float32).reshape(-1,3)[ids]
        write(kp,dp+dn*.00098)
        write(kn,dn)
    (dir/'beard.json').write_text(json.dumps(names))
    print('Beard proxy:',len(tri),'triangles; atlas:',small.shape[:2],flush=True)

def thicker_brows(dir,meta):
    im,pix=image_pixels(dir/meta['texture'])
    a=pix[:,:,3]
    pix[:,:,3]=np.power(np.maximum(a,0),.64)
    pix[:,:,:3]*=.87
    save_image(im,pix,dir/'brows-v6.png')

if __name__=='__main__':
    raw,src,old=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
    ages={g:NativeAge(g,src,old) for g in (False,True)}
    for directory in sorted(raw.iterdir()):
        male=directory.name=='man' or directory.name.startswith('outfit-man-')
        for name,meta in json.loads((directory/'source.json').read_text()).items():
            args=patch(directory,name,meta,male,ages[male])
            if name=='Male_Body': beard_bake(directory,meta,*args)
            elif name=='Male_Brows': thicker_brows(directory,meta)
        print('Baked',directory.name,flush=True)
