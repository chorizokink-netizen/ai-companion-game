"""Install the exact, unsculpted MPFB2 v2.0.15 face on the existing game topology."""
import hashlib
import json
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import reconstruct_male_head_v18 as h
SHA='8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
EYE_Y_OFFSET=.9074833516693115
S=h.step


def load_source(obj):
    assert hashlib.sha256(obj.read_bytes()).hexdigest()==SHA, 'MPFB2 OBJ hash mismatch'
    p=np.asarray([list(map(float,x.split()[1:4])) for x in obj.read_text().splitlines() if x.startswith('v ')])*0.1
    assert p.shape==(19158,3)
    p[:,1]+=EYE_Y_OFFSET
    uv,tri=h.uv_data(obj)
    tree=BVHTree.FromPolygons(uv.tolist(),tri[:,:,1].tolist(),all_triangles=True,epsilon=0.)
    faces=tri[:,:,0]
    norms=np.zeros_like(p)
    vector=h.oriented(p,faces)
    for i in range(3):np.add.at(norms,faces[:,i],vector)
    return p,uv,tri,tree,h.unit(norms)


def gather(source,positions,uv):
    vertices,atlas,faces,tree,_=source
    ids=np.zeros((len(positions),3),dtype=np.int64)
    w=np.zeros((len(positions),3),dtype=np.float64)
    err=np.full(len(positions),1.,dtype=np.float64)
    for i in np.flatnonzero(positions[:,1]>1.44):
        hit,_,j,err[i]=tree.find_nearest(Vector((*uv[i],0.)))
        if hit is None:continue
        f=faces[j]
        ids[i]=f[:,0]
        w[i]=h.bary(np.asarray(hit),*atlas[f[:,1]])
    return ids,w,err


def bind_mouth_surface(source, p, uv, ids, ws):
    # The shipped surface was aggressively decimated. Its inner mouth UV
    # boundary skips portions of the original closed lip rings and cuts
    # across them. Explicitly sample the original native polyline edges
    # here; no lip coordinates are generated or sculpted.
    v,_,native_tri,_,_=source
    native=KDTree(len(v))
    for j,c in enumerate(v):native.insert(c,j)
    native.balance()
    upper=[474,473,472,471,470,5362,469,419,418,433]
    lower=[493,487,481,475,437,444,432]
    old_main={931,933,930,936,928,937,924,892,923,893,899,906,898,907,897,908,896}
    prior=np.sum(v[ids]*ws[...,None],axis=1)
    for k in sorted(old_main):
        basis=lower if k in (899,906,898,907,897,908,896) else upper
        x=prior[k,0]
        if k==931:x=-abs(prior[933,0])
        if k!=899 and abs(x)<.0008:x=p[k,0]
        loop=basis
        if x>0:
            loop=[native.find(v[j]*[-1,1,1])[1] for j in loop]
        loop=np.asarray(loop)
        ax=np.abs(v[loop,0]); right=np.clip(np.searchsorted(ax,abs(x)),1,len(ax)-1)
        frac=np.clip((abs(x)-ax[right-1])/max(1.e-10,ax[right]-ax[right-1]),0.,1.)
        i,j=loop[right-1:right+1]
        loc=np.max(np.abs(p-p[k]),axis=1)<.000008
        ids[loc]=[i,j,j]
        ws[loc]=[1.-frac,frac,0.]
    return ids,ws

def primary(source,p,uv,tri):
    ids,ws,err=gather(source,p,uv)
    ids,ws=bind_mouth_surface(source,p,uv,ids,ws)
    q=np.sum(source[0][ids]*ws[...,None],axis=1)
    x,y,z=q.T
    # Unit weight on the entire publicly compared face (nasal bridge, tip,
    # full wet/dry lips, cheek and lower-jaw front). Feather only where the
    # patch rejoins the existing back of the head, hairline, and neck.
    a=np.abs(x)
    lower=S(1.485,1.535,y)
    # The lower chin stays native well before its true forward outline.
    lower=np.maximum(lower,S(1.502,1.523,y)*S(.066,.099,z))
    zone=lower*(1.-S(1.658,1.691,y))*S(.018,.056,z)*(1.-S(.082,.109,a))
    good=1.-S(.0008,.0045,err)
    g=zone*good*S(1.448,1.493,p[:,1])
    q=p+(q-p)*g[:,None]
    # One deterministic native UV correspondent per coincident split, so
    # the stock POSITION sheet/morph map cannot unzip the same skin corner.
    _,inv=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    rep=np.full(inv.max()+1,-1,dtype=np.int64)
    for j in np.argsort(-err,kind='stable'):rep[inv[j]]=j
    k=rep[inv]
    q=q[k]; ids=ids[k]; ws=ws[k]; g=g[k]
    q[g<1.e-10]=p[g<1.e-10]
    return q,ids,ws,g


def shell(points,old,new,tri,ids,weights,gain):
    tree=BVHTree.FromPolygons(old.tolist(),tri.tolist(),all_triangles=True,epsilon=0.)
    q=points.copy()
    indices=np.zeros((len(q),9),dtype=np.int64)
    ws=np.zeros((len(q),9),dtype=np.float64)
    gs=np.zeros(len(q),dtype=np.float64)
    for k,v in enumerate(points):
        hit,_,f,dist=tree.find_nearest(Vector(v))
        if hit is None or dist>.015:continue
        facet=tri[f]
        c=h.bary(np.asarray(hit),*old[facet])
        p0=c@old[facet];p1=c@new[facet]
        n0=h.oriented(old,facet[None])[0];n0/=max(1.e-12,np.linalg.norm(n0))
        n1=h.oriented(new,facet[None])[0];n1/=max(1.e-12,np.linalg.norm(n1))
        q[k]=v+p1-p0+np.dot(v-p0,n0)*(n1-n0)
        indices[k]=ids[facet].ravel()
        ws[k]=(weights[facet]*(c*gain[facet])[:,None]).ravel()
        gs[k]=1.
    return q,indices,ws,gs


def main(work,src):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src=load_source(src)
    runs=json.loads((work/'manifest.json').read_text())
    bodymap={};beardmap={}; summary=[]
    for run in runs:
        for record in run['meshes']:
            directory=work/run['key']/record['id']
            name=record['name']
            p=h.read(directory,'POSITION')
            normal=h.read(directory,'NORMAL')
            tri=h.read(directory,'INDEX',3,'<u4')
            if name=='Male_Body':
                new,ids,ws,gs=primary(src,p,h.read(directory,'UV0',2),tri)
                maps=dict(body_ids=ids,body_weights=ws,body_gain=gs,old_body=p,new_body=new)
                shell_data=(p,new,tri,ids,ws,gs)
            elif name=='Male_Beard_V6':
                new,ids,ws,gs=shell(p,*shell_data)
                maps.update(beard_ids=ids,beard_weights=ws,beard_gain=gs,old_beard=p,new_beard=new)
            else:
                new=p.copy()
                lookup=beardmap if name.endswith('Beard') else bodymap
                for j,v in enumerate(p):
                    v1=lookup.get(h.key(v))
                    if v1 is not None:new[j]=v1[0]
            if tri is not None:
                n=h.normals(p,new,normal,tri)
            else:n=normal.copy()
            if name=='Male_Body':
                stock_n=h.unit(np.sum(src[4][ids]*ws[...,None],axis=1))
                n=h.unit(n+(stock_n-n)*gs[:,None])
                n[gs<=1.e-10]=normal[gs<=1.e-10]
            if name.startswith('Skin_M_'):
                for j,v in enumerate(p):
                    v1=bodymap.get(h.key(v))
                    if v1 is not None:n[j]=normal[j]+v1[1]
            if name in ('Male_Body','Male_Beard_V6'):
                lookup=beardmap if name=='Male_Beard_V6' else bodymap
                for j,v in enumerate(p):lookup.setdefault(h.key(v),(new[j],n[j]-normal[j]))
            if name.startswith('Face'):
                lookup=beardmap if name.endswith('Beard') else bodymap
                for j,v in enumerate(p):
                    v1=lookup.get(h.key(v))
                    if v1 is not None:n[j]=h.unit((normal[j]+v1[1])[None])[0]
            new,report=h.patch(record,directory,new,normal,n)
            summary.append({'file':run['file'],'node':name,**report})
    np.savez(work/'mpfb2-face-map.npz',**maps)
    (work/'male-v20-graft.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary),flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    main(Path(args[0]),Path(args[1]))
