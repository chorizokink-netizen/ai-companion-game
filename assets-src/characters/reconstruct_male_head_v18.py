"""Reconstruct the male donor in Blender from the pinned CC0 MakeHuman mesh.

  node assets-src/rebase-male-head-v18.mjs extract RELEASE_V17 WORK
  blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/reconstruct_male_head_v18.py -- WORK MAKEHUMAN_BASE_OBJ
  node assets-src/rebase-male-head-v18.mjs inject RELEASE_V17 WORK OUT

The existing skin UV preserves the measured correspondence to the mh08
facial surface even where the shipped topology was decimated. The neck,
scalp, ears and lid attachments remain the fitted release coordinates.
"""
import json
import sys
import hashlib
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from face_v8 import normalized_normals

TARGETS={
    'head-rectangular':.56,'head-fat-decr':.33,
    'l-cheek-bones-incr':.27,'r-cheek-bones-incr':.27,
    'l-cheek-inner-decr':.33,'r-cheek-inner-decr':.33,
    'l-cheek-volume-decr':.39,'r-cheek-volume-decr':.39,
    'chin-bones-incr':.25,'chin-height-incr':.15,'chin-jaw-drop-incr':.44,
    'chin-prominent-incr':.22,'chin-width-incr':.60,
    'mouth-scale-depth-decr':.97,'mouth-scale-horiz-incr':.26,
    'mouth-upperlip-volume-decr':.72,'mouth-lowerlip-volume-decr':.71,
    'nose-greek-incr':.34,'nose-scale-depth-incr':.30,'nose-scale-vert-incr':.20,
    'nose-width2-decr':.25,'nose-nostrils-angle-down':.16,
    'l-ear-scale-depth-incr':.20,'r-ear-scale-depth-incr':.20,
    'l-ear-shape-round':.16,'r-ear-shape-round':.16,
}

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0.,1.);return v*v*(3.-2.*v)
def band(t,a,b,c,d):return step(a,b,t)*(1.-step(c,d,t))
def read(p,name,n=3,dtype='<f4'):
    f=p/(name+'.bin')
    return np.fromfile(f,dtype).reshape(-1,n) if f.exists() else None
def write(p,name,x):x.astype('<f4').tofile(p/(name+'.new'))
def local(p):return np.column_stack((p[:,0],-p[:,2],p[:,1]))
def coords(key,data):
    key.data.foreach_set('co',local(data).ravel())
    x=np.zeros_like(data,dtype=np.float32);key.data.foreach_get('co',x.ravel())
    return np.column_stack((x[:,0],x[:,2],-x[:,1]))
def key(p):return tuple(np.rint(p*100000.).astype(int))
def unit(a):
    return a/np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1.e-10)

def uv_data(source):
    uv=[];faces=[];g=None
    for line in source.read_text().splitlines():
        a=line.split()
        if not a:continue
        if a[0]=='g':g=a[1]
        elif a[0]=='vt':uv.append((float(a[1]),1.-float(a[2]),0.))
        elif a[0]=='f' and g=='body':
            ids=[tuple(int(t)-1 for t in s.split('/')[:2]) for s in a[1:]]
            for j in range(1,len(ids)-1):faces.append([ids[0],ids[j],ids[j+1]])
    tex=np.asarray(uv);tri=np.asarray(faces)
    xy=tex[tri[:,:,1],:2]
    uv_area=(xy[:,1,0]-xy[:,0,0])*(xy[:,2,1]-xy[:,0,1])-(xy[:,1,1]-xy[:,0,1])*(xy[:,2,0]-xy[:,0,0])
    tri=tri[np.abs(uv_area)>1.e-10]
    return tex,tri

def bary(q,a,b,c):
    v0=b-a;v1=c-a;v2=q-a
    x=v0@v0;y=v0@v1;z=v1@v1;r=v0@v2;s=v1@v2;den=x*z-y*y
    if abs(den)<1.e-16:return np.asarray((1.,0.,0.))
    b=(z*r-y*s)/den;c=(x*s-y*r)/den
    return np.asarray((1.-b-c,b,c))

def verify(source):
    lock=json.loads((HERE/'makehuman-v18'/'source-lock.json').read_text())
    for item in lock['files']:
        p=source if item['local']=='base.obj' else HERE/'makehuman-v18'/item['local']
        if hashlib.sha256(p.read_bytes()).hexdigest()!=item['sha256']:raise ValueError('Unpinned input: '+str(p))

def donor(source):
    verify(source)
    raw=json.loads((HERE/'mh08-fitted.json').read_text())['Male']
    src=np.asarray(raw['verts'],dtype=np.float64)[:,[0,2,1]]*[1,1,-1]
    result=src.copy()
    for name,value in TARGETS.items():
        data=np.loadtxt(HERE/'makehuman-v18'/(name+'.target'))
        result[data[:,0].astype(int)]+=raw['scale']*value*data[:,1:4]
    tex,tris=uv_data(source)
    uv_bvh=BVHTree.FromPolygons(tex.tolist(),tris[:,:,1].tolist(),all_triangles=True,epsilon=0.)
    return src,result,tex,tris,uv_bvh

def area_gate(p):
    x,y,z=p.T;u=np.abs(x)
    front=step(.024,.077,z)*(1.-step(.072,.090,u))
    lower=band(y,1.486,1.533,1.605,1.631)
    # Orbital lids and temple are untouched. The bridge can adopt the donor
    # independently, only inside the small medial triangle between both eyes.
    nose=band(y,1.571,1.588,1.629,1.652)*(1.-step(.012,.025,u))*step(.126,.152,z)
    relief=.54*band(u,.073,.082,.097,.109)*band(y,1.550,1.574,1.624,1.645)*band(z,.007,.021,.072,.089)
    return np.maximum.reduce((front*lower,nose,relief))

def transfer(p,uv,model):
    src,target,tex,tris,tree=model
    g=area_gate(p)
    raw=np.empty_like(p,dtype=float);raw[:]=p
    dist=np.ones(len(p))
    for i in np.flatnonzero(g>0):
        q,_,j,err=tree.find_nearest(Vector((*uv[i],0.)))
        if q is None or err>.005:continue
        vv=tris[j]
        w=bary(np.asarray(q),*tex[vv[:,1]])
        old=w@src[vv[:,0]];new=w@target[vv[:,0]]
        delta=np.linalg.norm(old-p[i])
        weight=g[i]*(1.-step(.012,.027,delta))*(1.-step(.0008,.004,err))
        # Face replacement is a registered donor, not a local warp added to
        # the previous cheek. A mild actual transition protects oral seams.
        raw[i]=(1.-weight)*p[i]+weight*new
        dist[i]=err
    # Preserve merged surface continuity across duplicated UV-cut vertices.
    _,inv=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    total=np.zeros((np.max(inv)+1,3));count=np.bincount(inv)
    np.add.at(total,inv,raw-p)
    return p+(total/count[:,None])[inv],g,dist

def oriented(p,tri):
    t=p[tri]
    return np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0])

def direction_guard(p,q,tri,samples):
    # The donor is registered through UV charts. Limit the few locally
    # ambiguous corners at the lip/nostril sewing edges rather than allow a
    # thin triangle to turn over. Coincident UV copies are capped together.
    _,weld=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    t=tri.astype(int);wt=weld[t];n=int(weld.max())+1
    d=(q-p).astype(np.float64);state_count=len(samples);protected=set()
    bases=[oriented(p+shape,t) for shape in samples]
    moved=np.max(np.linalg.norm(d[t],axis=2),axis=1)>.00008
    candidates=np.flatnonzero(moved);ct=t[candidates];cw=wt[candidates]
    for j in range(13):
        bad=np.zeros(len(candidates),dtype=bool)
        for v,base in zip(samples,bases):
            old=base[candidates];new=oriented(p+d+v,ct)
            u=np.linalg.norm(old,axis=1);w=np.linalg.norm(new,axis=1)
            dot=np.einsum('ij,ij->i',old,new)/np.maximum(u*w,1.e-13)
            bad|=((dot<.36)|(w<.32*u))&(u>1.e-8)
        if not bad.any():break
        affected=np.unique(cw[bad]);protected.update(affected.tolist())
        flags=np.zeros(n,dtype=bool);flags[affected]=True
        ring=np.unique(wt[np.any(flags[wt],axis=1)]);caps=np.ones(n)
        caps[ring]=.89;caps[affected]=.59
        d*=caps[weld][:,None]
    return p+d,len(protected)

def sample_shapes(p,folder,item,work,runs):
    yield np.zeros_like(p)
    for i in range(len(item['targets'])):
        v=read(folder,f'{i}-POSITION')
        if v is not None and np.max(np.abs(v))>.0005:yield v
    # Test the shared signed controls and identities in their existing base
    # coordinate atlas (no transform is ever applied to these deltas).
    ref={}
    for i,v in enumerate(p):ref.setdefault(key(v),[]).append(i)
    for run in runs:
        for record in run['meshes']:
            if record['name'] not in ('FaceCustomizationManBody','FaceExpressionsManBody'):continue
            f=work/run['key']/record['id'];carrier=read(f,'POSITION')
            rows=[ref.get(key(row),[]) for row in carrier]
            for i,sem in enumerate(record['targets']):
                value=read(f,f'{i}-POSITION')
                if value is None:continue
                delta=np.zeros_like(p)
                for k,indices in enumerate(rows):
                    for j in indices:delta[j]=value[k]
                if np.max(np.abs(delta))<.0005:continue
                yield delta
                if sem.startswith('Custom') and sem!='CustomAgeLines':yield -delta

def rotate_delta(n,q,d):
    # Minimal rotation of each prior morph normal offset into the new neutral
    # face frame, allowing old expression deformation to retain its shading.
    a=unit(n);b=unit(q);v=np.cross(a,b)
    c=np.sum(a*b,axis=1);vx=np.cross(v,d);vvx=np.cross(v,vx)
    return d+vx+vvx/np.maximum(1.+c,1.e-5)[:,None]

def patch(item,folder,output_p,current_n,new_n):
    p=read(folder,'POSITION')
    q=output_p
    ob=bpy.data.objects.new(item['name'],bpy.data.meshes.new(item['name']))
    ob.data.from_pydata(local(p).tolist(),[],[])
    bpy.context.scene.collection.objects.link(ob)
    ob.shape_key_add(name='Basis',from_mix=False)
    shape=ob.shape_key_add(name='MakeHuman_Adult_Donor_Head_V18',from_mix=False)
    q=coords(shape,q)
    write(folder,'POSITION',q)
    moved=np.linalg.norm(q-p,axis=1)>1.e-7
    if current_n is not None and new_n is not None:
        qp=current_n.copy();qp[moved]=new_n[moved];write(folder,'NORMAL',qp)
    for i,sem in enumerate(item['targets']):
        morph=read(folder,f'{i}-POSITION')
        if morph is None:continue
        sculpt=ob.shape_key_add(name=sem,from_mix=False)
        coords(sculpt,q+morph)
        # Position deltas themselves are deliberately left byte-identical.
        n=read(folder,f'{i}-NORMAL')
        if n is not None and current_n is not None and new_n is not None:
            nn=n.copy();nn[moved]=rotate_delta(current_n[moved],new_n[moved],n[moved])
            write(folder,f'{i}-NORMAL',nn)
    return q,{'verticesChanged':int(moved.sum()),'peakMm':round(float(np.max(np.linalg.norm(q-p,axis=1)))*1000,3)}

def normals(p,q,n,tris):
    if n is None:return n
    return normalized_normals(q.astype(np.float64),n.astype(np.float64),tris,p.astype(np.float64)).astype(np.float32)

def main(work,source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    runs=json.loads((work/'manifest.json').read_text())
    points=donor(source); skin_map={}; beard_map={}; summary=[]
    skin_surface=None
    for run in runs:
        for i in run['meshes']:
            f=work/run['key']/i['id']
            p=read(f,'POSITION');n=read(f,'NORMAL');name=i['name']
            tri=read(f,'INDEX',3,'<u4')
            if name=='Male_Body' or name.startswith('Skin_M_'):
                q,g,dist=transfer(p,read(f,'UV0',2),points)
                if name!='Male_Body':
                    # Use exact original coordinate matches to preserve face
                    # carrier bindings equally across all fitted shapes.
                    for k,v in enumerate(p):
                        mapped=skin_map.get(key(v))
                        if mapped is not None:q[k]=mapped[0]
                guard=0
                if name=='Male_Body':
                    q,guard=direction_guard(p,q,tri,list(sample_shapes(p,f,i,work,runs)))
                nn=normals(p,q,n,tri)
                q,z=patch(i,f,q,n,nn)
                if name=='Male_Body':z['foldGuardVertices']=guard
                for k,v in enumerate(p):skin_map.setdefault(key(v),(q[k],n[k],nn[k]))
                if name=='Male_Body':
                    tree=BVHTree.FromPolygons(p.tolist(),tri.tolist(),all_triangles=True,epsilon=0.)
                    skin_surface=(tree,p,q,tri)
                z['donorMatched']=int(np.sum((g>0)&(dist<.003)))
            elif name=='Male_Beard_V6':
                tree,x,y,faces=skin_surface
                q=p.copy()
                for k,v in enumerate(p):
                    hit,normal,j,gap=tree.find_nearest(Vector(v))
                    if hit is None or gap>.011:continue
                    f0=faces[j]
                    w=bary(np.asarray(hit),*x[f0])
                    p0=w@x[f0];p1=w@y[f0]
                    if np.linalg.norm(p1-p0)<1.e-7:continue
                    old=np.cross(x[f0[1]]-x[f0[0]],x[f0[2]]-x[f0[0]]);old/=max(1.e-10,np.linalg.norm(old))
                    new=np.cross(y[f0[1]]-y[f0[0]],y[f0[2]]-y[f0[0]]);new/=max(1.e-10,np.linalg.norm(new))
                    shell=np.dot(v-p0,old)
                    q[k]=v+p1-p0+shell*(new-old)
                nn=normals(p,q,n,tri)
                q,z=patch(i,f,q,n,nn)
                for k,v in enumerate(p):beard_map[key(v)]=(q[k],n[k],nn[k])
            else:
                q=p.copy();nn=n.copy();map_=beard_map if name.endswith('Beard') else skin_map
                matched=0
                for k,v in enumerate(p):
                    v1=map_.get(key(v))
                    if v1 is None:continue
                    q[k]=v1[0];nn[k]=unit((n[k]+v1[2]-v1[1])[None])[0]
                    matched+=1
                q,z=patch(i,f,q,n,nn);z['matchedPoints']=matched
            summary.append({'file':run['file'],'node':name,**z})
    bpy.ops.wm.save_as_mainfile(filepath=str(work/'makehuman-donor-head-v18.blend'),compress=True)
    (work/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary),flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    main(Path(args[0]),Path(args[1]))
