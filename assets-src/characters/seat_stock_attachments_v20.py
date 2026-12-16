"""Fit preserved game attachments to the pinned stock MPFB surface and helpers."""
import hashlib
import json
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BASE,REG,WORK=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
META=json.loads(Path(__file__).with_name('stock-mpfb2-face-v20.json').read_text())
ALIGN=np.array((0.,.9074833516693115,0.))
G=np.load(REG)
if hashlib.sha256(BASE.read_bytes()).hexdigest()!=META['objSha256']:raise RuntimeError('Unpinned MPFB stock base')
def read(name,attr,n=3,typ='<f4'):
    return np.fromfile(WORK/(name+'.'+attr+'.bin'),dtype=typ).reshape(-1,n)
def save(name,attr,v):v.astype('<f4').tofile(WORK/(name+'.'+attr+'.new'))
def unit(a):return a/np.maximum(np.linalg.norm(a,axis=-1,keepdims=True),1e-10)
def center(q):return (q.min(0)+q.max(0))/2
def radius(q):return (q.max(0)-q.min(0))/2
def group_obj():
    p=[];g={};key=None
    for line in BASE.read_text().splitlines():
        bits=line.split()
        if not bits:continue
        if bits[0]=='v':p.append(tuple(float(v) for v in bits[1:4]))
        if bits[0]=='g':key=bits[1]
        if bits[0]=='f' and key:g.setdefault(key,set()).update(int(i.split('/')[0])-1 for i in bits[1:])
    a=np.array(p)*.1+ALIGN
    return {k:a[sorted(vids)] for k,vids in g.items()}
def shell_frame(r):
    a=unit(r[1]-r[0]); n=unit(np.cross(a,r[2]-r[0]))
    b=np.cross(n,a)
    return np.stack((a,b,n)).T
def bary(q,r):
    a,b,c=r;u=b-a;v=c-a;w=q-a
    uu,vv,uv=np.dot(u,u),np.dot(v,v),np.dot(u,v)
    inv=max(1e-20,uu*vv-uv*uv)
    s,t=(np.dot(w,u)*vv-np.dot(w,v)*uv)/inv,(np.dot(w,v)*uu-np.dot(w,u)*uv)/inv
    return np.array((1-s-t,s,t))
def retarget_from_skin(part,pos,n):
    old,new=G['old_body'],G['new_body']
    tris=read('Body','INDEX',typ='<u4')
    eligible=((old[:,1]>1.598)&(old[:,1]<1.707)&(old[:,2]>.070))
    tris=tris[np.all(eligible[tris],axis=1)]
    tree=BVHTree.FromPolygons(old.tolist(),tris.tolist(),all_triangles=True)
    pn=pos.copy()
    nn=n.copy()
    for i,c in enumerate(pos):
        p0,_,j,dist=tree.find_nearest(Vector(c))
        if j is None or dist>.032:continue
        t=tris[j]
        ro,rn=old[t],new[t]
        p0=np.array(p0)
        rot=shell_frame(rn)@shell_frame(ro).T
        o=c-p0
        # The lash/brow offset is the original attachment thickness and
        # strand profile, reoriented with the newly registered skin plane.
        pn[i]=bary(p0,ro)@rn+rot@o
        nn[i]=unit(rot@n[i])
    return pn,nn
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stock=group_obj()
    info={}
    for part in ('Eyes','Lashes','Brows','Teeth'):
        pos,n=read(part,'POSITION'),read(part,'NORMAL')
        if part=='Eyes':
            p=pos.copy();nn=n.copy()
            for s,k in ((1,'helper-l-eye'),(-1,'helper-r-eye')):
                mask=pos[:,0]*s>0; cand=stock[k];a=pos[mask]
                ratio=radius(cand)/radius(a)
                p[mask]=(a-center(a))*ratio+center(cand)
                nn[mask]=unit(n[mask]/ratio)
        elif part in ('Lashes','Brows'):
            p,nn=retarget_from_skin(part,pos,n)
        else:
            p=pos.copy();nn=n.copy()
            lower=read('Teeth','OPEN')[:,1]<-.00065
            for mask,k in ((lower,'helper-lower-teeth'),(~lower,'helper-upper-teeth')):
                if not mask.any():continue
                q=stock[k]
                # Teeth geometry includes individual crowns rather than the
                # tall CC0 helper scaffold. Align only sagittal registration:
                # keep seated bite height and existing jaw animation bind.
                p[mask,2]+=center(q)[2]-center(pos[mask])[2]
        mesh=bpy.data.meshes.new('StockFittedMale'+part)
        geom=p[:,[0,2,1]]*np.array((1.,-1.,1.))
        mesh.from_pydata(geom.tolist(),[],read(part,'INDEX',typ='<u4').tolist());mesh.update()
        ob=bpy.data.objects.new(mesh.name,mesh);bpy.context.scene.collection.objects.link(ob)
        saved=np.empty((len(p),3),dtype=np.float32);mesh.vertices.foreach_get('co',saved.ravel())
        save(part,'POSITION',saved[:,[0,2,1]]*np.array((1.,1.,-1.)))
        save(part,'NORMAL',nn)
        info[part]={'count':len(p),'offsetPeakMm':float(np.max(np.linalg.norm(p-pos,axis=1))*1000),
                    'restBoundsMm':(np.stack((np.min(p,axis=0),np.max(p,axis=0)))*1000).tolist()}
    (WORK/'stock-seating-audit.json').write_text(json.dumps(info,indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK/'stock-attachments-v20.blend'),compress=True)

if __name__=='__main__':main()
