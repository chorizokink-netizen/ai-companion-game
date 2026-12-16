"""Bake the pinned stock MPFB2 target recipes onto the stock male face graft.

Every displacement is a registered sample of an official target. There are
no generated surface fields: masks only transition the graft at fixed rig
and clothing anchors. No texture, rig, or female data is handled here.
"""
import gzip
import hashlib
import json
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BASE,TARGETS,REGISTRATION,DATA,WORK=map(Path,sys.argv[sys.argv.index('--')+1:][:5])
META=json.loads(Path(__file__).with_name('stock-mpfb2-face-v20.json').read_text())
NAMES=tuple(META['recipes'])
OUT=WORK/'man';OUT.mkdir(parents=True,exist_ok=True)
G=np.load(REGISTRATION)
ALIGN=np.array((0.,.9074833516693115,0.))
ATTACH={}

def crc(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def smooth(a,b,X):
    t=np.clip((X-a)/(b-a),0,1);return t*t*(3-2*t)
def unit(v):return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1.e-10)
def xyz(v):return v[:,[0,2,1]]*np.array((1.,-1.,1.))
def save(p,a):a.astype('<f4').tofile(p)
def read(part,attr,size=3,dtype='<f4'):
    return np.fromfile(DATA/(part+'.'+attr+'.bin'),dtype=dtype).reshape(-1,size)

def parse_obj():
    if crc(BASE)!=META['objSha256']:raise RuntimeError('Unpinned MPFB stock base')
    verts=[];groups={};group=None
    for line in BASE.read_text().splitlines():
        bits=line.split()
        if not bits:continue
        if bits[0]=='v':verts.append(tuple(float(v) for v in bits[1:4]))
        elif bits[0]=='g':group=bits[1]
        elif bits[0]=='f' and group:
            ids=[int(f.split('/')[0])-1 for f in bits[1:]]
            groups.setdefault(group,[]).extend([(ids[0],ids[k],ids[k+1]) for k in range(1,len(ids)-1)])
    return np.array(verts),groups

def source_deltas(n):
    all={}
    for rel,sha in META['targets'].items():
        path=TARGETS/(rel+'.target.gz')
        if crc(path)!=sha:raise RuntimeError('Unpinned MPFB target: '+rel)
        d=np.zeros((n,3),dtype=np.float64)
        with gzip.open(path,'rt') as f:
            for l in f:
                if not l.strip() or l.startswith('#'):continue
                i,x,y,z=l.split()[:4]
                d[int(i)]=float(x),float(y),float(z)
        all[rel]=d
    return {name:sum(all[target]*w for target,w in recipe.items()) for name,recipe in META['recipes'].items()}

def projection(pool,mesh,p):
    tri=np.asarray(mesh,dtype=np.int32)
    tree=BVHTree.FromPolygons(pool.tolist(),tri.tolist(),all_triangles=True)
    ids=np.zeros((len(p),3),np.int32)
    weights=np.zeros((len(p),3),np.float64)
    dist=np.ones(len(p))
    for j,q in enumerate(p):
        point,_,i,di=tree.find_nearest(Vector(q))
        if i is None:continue
        a,b,c=pool[tri[i]]
        u,v,w=b-a,c-a,np.array(point)-a
        uu,vv,uv=np.dot(u,u),np.dot(v,v),np.dot(u,v)
        div=uu*vv-uv*uv
        if abs(div)<1e-18:continue
        s,t=(np.dot(w,u)*vv-np.dot(w,v)*uv)/div,(np.dot(w,v)*uu-np.dot(w,u)*uv)/div
        ids[j]=tri[i]; weights[j]=1-s-t,s,t;dist[j]=di
    return ids,weights,dist

def apply(d,ids,w):return np.sum(d[ids]*w[...,None],axis=1)

def normals(p,normal,tris):
    # Rebuild a shape-relative directional normal field at coincident cuts.
    _,back=np.unique(np.rint(p*1e5).astype(np.int32),axis=0,return_inverse=True)
    def smooth_n(x):
        r=x[tris]; faces=np.cross(r[:,1]-r[:,0],r[:,2]-r[:,0])
        vert=np.zeros((np.max(back)+1,3),dtype=np.float64)
        for j in range(3):np.add.at(vert,back[tris[:,j]],faces)
        return unit(vert)[back]
    original=smooth_n(p)
    def shift(delta):
        delta_n=smooth_n(p+delta)-original
        out=unit(normal+delta_n)-normal
        out[np.max(abs(delta_n),axis=1)<1e-9]=0
        return out
    return shift

def transfer(part,p,data,stock,raw,groups,body):
    if part in ('Body','Beard'):
        name=part.lower()
        if not np.allclose(p,G['new_'+name],atol=2e-6,rtol=0):raise RuntimeError('Stock facial registration does not match the shipped '+part)
        ids,w,gain=G[name+'_ids'],G[name+'_weights'],G[name+'_gain']
        return {key:apply(d,ids,w)*gain[:,None]*.1 for key,d in raw.items()}
    xy=p.copy()
    if part=='Brows':
        # Brow cards are a small offset above the cranial skin, not raw helpers.
        candidates=data[np.any((body[data,1]>1.59)&(body[data,1]<1.71)&(body[data,2]>.066),axis=1)]
        ids,w,dist=projection(body,candidates,p)
        gain=1-smooth(.015,.032,dist)
        ATTACH['Brows_tri']=G['body_ids'][ids].reshape(-1,9)
        ATTACH['Brows_weights']=(G['body_weights'][ids]*G['body_gain'][ids][...,None]*w[...,None]).reshape(-1,9)*gain[:,None]
        return {key:apply(d,ids,w)*gain[:,None] for key,d in stock.items()}

    # For eye, lash and teeth parts use the official helper rings directly.
    # Their target motion is evaluated on native MPFB topology, not painted.
    kinds={'Lashes':('helper-l-eyelashes-1','helper-l-eyelashes-2','helper-r-eyelashes-1','helper-r-eyelashes-2'),
           'Eyes':('helper-l-eye','helper-r-eye'),
           'Teeth':('helper-upper-teeth','helper-lower-teeth')}
    verts,tri=groups
    if part=='Eyes':
        # Independently register each actual iris globe center. Once seated
        # on the official helper the shift is zero (within float precision).
        for sign,label in ((1,'helper-l-eye'),(-1,'helper-r-eye')):
            mask=p[:,0]*sign>0
            reference=verts[np.unique(np.asarray(tri[label]).ravel())]
            med=lambda vv:(np.min(vv,axis=0)+np.max(vv,axis=0))/2
            xy[mask]+=med(reference)-med(p[mask])
    faces=np.concatenate([np.asarray(tri[k],dtype=np.int32) for k in kinds[part]],axis=0)
    if part=='Teeth':
        # The exported denture is inset from the donor helper shell: nearest
        # on the joined arch misclassifies upper teeth. Use the existing
        # jaw bind to identify rows, then register to each official row.
        opens=read('Teeth','OPEN')
        lower=opens[:,1]<-.00065
        ids=np.zeros((len(p),3),np.int32)
        w=np.zeros((len(p),3),np.float64)
        dist=np.zeros(len(p),np.float64)
        for mask,kind in ((~lower,'helper-upper-teeth'),(lower,'helper-lower-teeth')):
            ids[mask],w[mask],dist[mask]=projection(verts,np.asarray(tri[kind],dtype=np.int32),xy[mask])
    else:ids,w,dist=projection(verts,faces,xy)
    gain=(1-smooth(.011,.026,dist))[:,None]
    ATTACH[part+'_tri']=ids
    ATTACH[part+'_weights']=w*gain
    return {key:apply(d,ids,w)*gain*.1 for key,d in raw.items()}

def bake(part,p,n,tri,states):
    values=np.stack([states[k] for k in NAMES])
    active=np.any(np.max(abs(values),axis=2)>.000045,axis=0)
    if not active.any():return None
    bp=p[active]
    mesh=bpy.data.meshes.new('Stock_MPFB_Male_'+part)
    mesh.from_pydata(xyz(bp).tolist(),[],[])
    ob=bpy.data.objects.new(mesh.name,mesh);bpy.context.scene.collection.objects.link(ob)
    ob['source']='MPFB2 v2.0.15 CC0 stock target deformation'
    ob.shape_key_add(name='Basis',from_mix=False)
    save(OUT/(part+'.base.bin'),bp)
    save(OUT/(part+'.baseNorm.bin'),n[active])
    normal_map=normals(p,n,tri) if part in ('Body','Beard') else None
    peaks={}
    for k,target in zip(NAMES,values):
        key=ob.shape_key_add(name=k,from_mix=False)
        posed=np.ascontiguousarray(xyz(bp+target[active]),dtype=np.float32)
        key.data.foreach_set('co',posed.ravel())
        data=np.zeros_like(posed);key.data.foreach_get('co',data.ravel())
        authored=data[:,[0,2,1]]*np.array((1.,1.,-1.))-bp
        authored[abs(authored)<.000022]=0.
        peaks[k]=float(np.max(np.linalg.norm(authored,axis=1))*1000)
        save(OUT/(part+'.'+k+'.POSITION.bin'),authored)
        delta_n=normal_map(target)[active] if normal_map else np.zeros_like(authored)
        save(OUT/(part+'.'+k+'.NORMAL.bin'),delta_n)
    return dict(part=part,vertices=int(active.sum()),peakMm=peaks)

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    raw,groups=parse_obj()
    shapes=source_deltas(len(raw))
    raw=raw*.1+ALIGN
    source=(raw,groups)
    p=read('Body','POSITION'); tri=read('Body','INDEX',dtype='<u4')
    body=transfer('Body',p,tri,None,shapes,source,p)
    stats=[]
    for part in ('Body','Beard','Eyes','Lashes','Brows','Teeth'):
        p0=read(part,'POSITION');n=read(part,'NORMAL');t=read(part,'INDEX',dtype='<u4')
        states=body if part=='Body' else transfer(part,p0,tri,body,shapes,source,p)
        status=bake(part,p0,n,t,states)
        if status:stats.append(status)
    np.savez_compressed(WORK/'attachments-v20.npz',**ATTACH)
    (WORK/'face-customization-v15.json').write_text(json.dumps({'names':NAMES,'stats':{'Man':stats}},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK/'stock-mpfb2-face-v20.blend'),compress=True)

if __name__=='__main__':main()
