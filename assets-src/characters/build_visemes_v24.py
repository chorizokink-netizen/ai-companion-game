"""Blender speech-only relative shapes, backed by official CC0 MPFB2 poses.

blender --factory-startup --background --threads 4 --python-exit-code 1 \
 --python assets-src/characters/build_visemes_v24.py -- WORK OBJ MALE-MAP.npz TEETH-MAP.npz VISEMES.zip
"""
import hashlib
import json
from pathlib import Path
import sys
import zipfile
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import reconstruct_male_head_v18 as h
from face_v8 import normalized_normals

NAMES=['A','E','I','O','U','MBP','FV','Rest']
RECIPE={
 'A':{'viseme_aa':.81},
 'E':{'viseme_E':.79,'viseme_I':.08},
 'I':{'viseme_I':.90},
 'O':{'viseme_O':.82,'viseme_aa':.085},
 'U':{'viseme_U':.89},
 'MBP':{'viseme_PP':.63},
 'FV':{'viseme_FF':.77},
 'Rest':{'viseme_sil':1.}
}
PIN_OBJ='8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
PIN_ZIP='a69ab6fb95ddd5f56f70acc7e859f5f9c6ae613c527d577ea1571eff2183d29e'
def pin(f,d):
    if hashlib.sha256(f.read_bytes()).hexdigest()!=d:raise ValueError('Unverified CC0 input '+str(f))
def read(p,n,d=3,dtype='<f4'):
    f=p/(n+'.bin')
    return np.fromfile(f,dtype).reshape(-1,d) if f.exists() else None
def write(p,n,v):v.astype('<f4').tofile(p/(n+'.bin'))
def local(p):return np.column_stack((p[:,0],-p[:,2],p[:,1]))
def gltf(p):return np.column_stack((p[:,0],p[:,2],-p[:,1]))
S=h.step
def band(t,a,b,c,d):return S(a,b,t)*(1.-S(c,d,t))

def profiles(zip_path):
    with zipfile.ZipFile(zip_path) as z:
        meta=json.loads(z.read('packs/visemes02.json'))
        arts={}
        used={}
        for name in sorted({s for d in RECIPE.values() for s in d}):
            f='targets/visemes/'+name+'.target'
            assert meta[name]['license']=='CC0',name
            payload=z.read(f)
            used[name]={'name':f,'sha256':hashlib.sha256(payload).hexdigest(),'license':'CC0-1.0','author':meta[name].get('author','')}
            d=np.zeros((19158,3),dtype=float)
            for row in payload.decode().splitlines():
                p=row.split()
                if len(p)>=4 and not p[0].startswith('#'):d[int(p[0])]=np.asarray(list(map(float,p[1:4])))*.1
            arts[name]=d
    return {k:sum(arts[name]*w for name,w in r.items()) for k,r in RECIPE.items()},used

def female_correspondence(p,uv,model):
    atlas,faces= h.uv_data(model)
    tree=BVHTree.FromPolygons(atlas.tolist(),faces[:,:,1].tolist(),all_triangles=True,epsilon=0.)
    # Fitted human head UV authority, as used in the existing MPFB2 graft.
    ids=np.zeros((len(p),3),dtype=np.int64)
    w=np.zeros((len(p),3),dtype=float)
    front=band(p[:,1],1.496,1.539,1.590,1.607)*S(.081,.128,p[:,2])*(1.-S(.048,.074,abs(p[:,0])))
    for i in np.flatnonzero(front>.0003):
        q,_,j,err=tree.find_nearest(Vector((*uv[i],0.)))
        if q is None or err>.005:continue
        row=faces[j]
        ids[i]=row[:,0]
        w[i]=h.bary(np.asarray(q),*atlas[row[:,1]])*front[i]*(1.-S(.0007,.005,err))
    return ids,w

def welded(delta,p):
    _,idx=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    total=np.zeros((idx.max()+1,3))
    np.add.at(total,idx,delta)
    return (total/np.bincount(idx)[:,None])[idx]

def transfer(arr,ids,w):return np.sum(arr[ids]*w[...,None],axis=1)

def normal_delta(p,n,t,d):
    q=normalized_normals(p+d,n,t,p)-n
    active=np.linalg.norm(d,axis=1)>.00004
    if np.any(active):
        # Limit the support to adjacent facial normal rows, then quantize to
        # tiny angular increments without touching neutral normals.
        linked=np.unique(t[np.any(active[t],axis=1)])
        include=np.zeros(len(d),dtype=bool);include[linked]=True
        q[~include]=0.
    else:q[:]=0.
    return np.rint(q*1024.)/1024.


def female_seal(p,t,baseline,d,label):
    # The neutral game face has a visible slit between its *forward* wet
    # rolls (even though the deep inner lining is almost already shut).
    # Closing the visible rolls separately avoids lifting the whole chin,
    # crossing the two surfaces, or inserting a dark artificial seam.
    x,y,z=p.T
    u=np.abs(x)
    lateral=(1.-S(.018,.028,u))
    lower=S(.014,.028,-baseline[:,1])
    ylo=np.interp(u,[0,.0052,.0104,.0158,.022,.028],
                    [1.566406,1.567270,1.568282,1.56835,1.56814,1.5676])
    yhi=np.interp(u,[0,.0052,.0104,.0158,.022,.028],
                    [1.570920,1.570805,1.570235,1.57005,1.56879,1.5678])
    low=lower*lateral*np.exp(-((y-ylo)/.0070)**2)*S(.148,.155,z)
    high=(1.-lower)*lateral*np.exp(-((y-yhi)/.0064)**2)*S(.149,.158,z)
    # A delicate sub-millimeter slit remains between two overlapping-in-
    # depth contours, so the mouth reads shut without clipping together.
    gap=np.maximum(0,(yhi-ylo)-.00025)
    if label=='MBP':
        # The stock labial press already overlaps most of Rest's closure.
        # Relax its upper-lip rollover in depth, not the philtrum shape.
        d[:,2]*=1.-.52*high
        gap=np.maximum(0,gap*.45)
    turn=np.zeros_like(d)
    turn[:,1]=gap*(low*.53-high*.47)
    # Bring the forward lower vermilion just to the natural upper edge.
    # This correction leaves the inner mouth and the dental rows unchanged.
    depth=np.interp(u,[0,.0052,.0104,.0158,.022,.028],
                    [.00392,.00328,.00349,.00310,.00180,0.])
    if label=='Rest':turn[:,2]=depth*(.75*low-.21*high)
    else:turn[:,2]=depth*(.40*low-.13*high)
    start=p+d
    result,_=h.direction_guard(start,start+welded(turn,p),t,[np.zeros_like(p)])
    return result-p

def body_v24(work,src,facemap,attachment,zip_path):
    pin(src,PIN_OBJ);pin(zip_path,PIN_ZIP)
    src_keys,used=profiles(zip_path)
    male=np.load(facemap);helper=np.load(attachment)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    records=json.loads((work/'sources.json').read_text())
    report={'carriers':[],'recipe':RECIPE,'sources':used,'measurements':{}}
    ma=helper['Teeth_tri'];mw=helper['Teeth_weights']
    male_lower_ref=abs(np.min(transfer(src_keys['A'],ma,mw)[:,1]))
    skin_rows={}
    for r in records:
        name,sex,part=[r[k] for k in ('name','gender','part')]
        folder=work/name
        p=read(folder,'POSITION')
        n=read(folder,'NORMAL')
        t=read(folder,'INDEX',3,'<u4')
        if sex=='man' and part in ('Body','Beard'):
            k=part.lower()
            # v22's verified topology-preserving adult cheek/jaw retarget
            # moved up to 9.3 mm at the lower cheeks, with the original
            # stock lip region held. v20 registration rows remain valid.
            if p.shape!=male['new_'+k].shape or np.max(np.abs(p-male['new_'+k]))>.011:
                raise ValueError('Male v20 neutral binding changed: '+name)
            ids=male[k+'_ids'];w=male[k+'_weights']*male[k+'_gain'][:,None]
        elif part=='Body':
            ids,w=female_correspondence(p,read(folder,'UV0',2),src)
        ob=bpy.data.objects.new(name,bpy.data.meshes.new(name))
        ob.data.from_pydata(local(p).tolist(),[],t.tolist());ob.data.update()
        bpy.context.scene.collection.objects.link(ob)
        ob.shape_key_add(name='Basis',from_mix=False)
        out={}
        stats={}
        for label,pose in src_keys.items():
            shape='Viseme_'+label
            d=np.zeros_like(p,dtype=float)
            if label!='Rest':
                if part=='Body':
                    d=transfer(pose,ids,w)
                    x,y,z=p.T
                    oral=band(y,1.533,1.547,1.581,1.600)*S(.115,.145,z)*(1.-S(.028,.052,np.abs(x)))
                    support=band(y,1.499,1.520,1.603,1.620)*S(.068,.095,z)*(1.-S(.054,.075,np.abs(x)))
                    baseline=read(folder,'Mouth_Open')
                    legacy=np.zeros_like(d)
                    if sex=='woman':
                        # Adapt the donor deformation to the fitted adult
                        # woman without transplanting any neutral blend.
                        d*=np.asarray([.93,.89,.73])
                        if label=='A':d[:,2]*=.84
                        if label in ('O','U'):
                            legacy=baseline*np.asarray([0.,.135 if label=='O' else .100,.055])
                    else:
                        # Use the shipped, approved official jaw binding as
                        # the physical base for the lower rim in A. Applying
                        # native aa twice folds the decimated lower rim.
                        if label=='A':
                            legacy=baseline*.70
                            d*=np.asarray([.28,.045,.08])
                        elif label in ('E','I','O','U'):
                            amt={'E':.18,'I':.10,'O':.155,'U':.095}[label]
                            legacy=baseline*np.asarray([0.,amt,amt*.36])
                    if label in ('O','U'):
                        d[:,0]-=x*oral*(.087 if label=='O' else .182)
                    if label=='I':
                        d[:,0]+=x*oral*.065
                    d=welded(d*support[:,None],p)
                    legacy=welded(legacy*support[:,None],p)
                    safe=p+legacy
                    q,guard=h.direction_guard(safe,safe+d,t,[np.zeros_like(p)])
                    d=q-p
                elif part=='Beard':
                    # Conform stubble to the actual optimized male skin
                    # after guarded mouth shaping, keeping the nude shell
                    # offset rather than separately animating its surface.
                    ids_,w_,motions=skin_rows['beard']
                    d=transfer(motions[label],ids_,w_)
                elif sex=='man':
                    d=transfer(pose,ma,mw)
                    # A shallow setback preserves the worn tooth rim at
                    # the lip edge rather than a conspicuous white slab.
                    d[:,2]*=.93
                    if label in ('O','U','E','I'):
                        low=np.abs(transfer(src_keys['A'],ma,mw)[:,1])>.001
                        d[low,1]-={'O':.0018,'U':.0015,'E':.0017,'I':.0008}[label]
                else:
                    ref=transfer(pose,ma,mw)
                    y=read(folder,'Mouth_Open')
                    lower=np.abs(y[:,1])>.001
                    ratio=np.clip(abs(np.min(ref[:,1]))/max(male_lower_ref,1.e-6),0.,1.15)
                    d[lower]=y[lower]*ratio*.78
                    if label=='FV':d[lower,1]*=.79
                    if label in ('O','U'):
                        d[lower,1]-=.0011 if label=='O' else .0012
                    if label in ('O','U'):d[lower,2]-=.00055
            if sex=='woman' and part=='Body' and label in ('Rest','MBP'):
                d=female_seal(p,t,read(folder,'Mouth_Open'),d,label)
            d[np.linalg.norm(d,axis=1)<.000090]=0.
            d=np.rint(d*40000.)/40000.
            baked=ob.shape_key_add(name=shape,from_mix=False)
            baked.data.foreach_set('co',local(p+d).ravel())
            coords=np.empty_like(p)
            baked.data.foreach_get('co',coords.ravel())
            actual=gltf(coords)-p
            actual[np.linalg.norm(d,axis=1)==0]=0
            dn=normal_delta(p,n,t,actual)
            out[shape]=actual,dn
            stats[label]={'peakMm':round(1000*float(np.max(np.linalg.norm(actual,axis=1))),3),
                          'moved':int(np.count_nonzero(np.any(np.abs(actual)>0,axis=1)))}
            baked.value=0.
        if sex=='man' and part=='Body':
            other=read(work/'man-Beard','POSITION')
            tree=BVHTree.FromPolygons(p.tolist(),t.tolist(),all_triangles=True,epsilon=0.)
            anchor_ids=np.zeros((len(other),3),dtype=np.int64)
            anchor_weights=np.zeros((len(other),3),dtype=float)
            for i,point in enumerate(other):
                q,_,j,dist=tree.find_nearest(Vector(point))
                if q is None or dist>.015:continue
                ids_=t[j]
                anchor_ids[i]=ids_
                anchor_weights[i]=h.bary(np.asarray(q),*p[ids_])
            skin_rows['beard']=(anchor_ids,anchor_weights,{k:out['Viseme_'+k][0] for k in NAMES})
        nonzero=np.logical_or.reduce([np.any(np.abs(a)>0,axis=1)|np.any(np.abs(b)>0,axis=1) for a,b in out.values()])
        if any(nonzero):
            dest=work/'out'/name;dest.mkdir(parents=True,exist_ok=True)
            write(dest,'POSITION',p[nonzero])
            write(dest,'NORMAL',h.unit(n[nonzero]))
            for shape,(a,b) in out.items():
                write(dest,shape+'-POSITION',a[nonzero]);write(dest,shape+'-NORMAL',b[nonzero])
            report['carriers'].append({**r,'vertices':int(nonzero.sum())})
        report['measurements'][name]=stats
    (work/'viseme-v24-audit.json').write_text(json.dumps(report,indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(work/'viseme-v24-review.blend'),compress=True)

if __name__=='__main__':
    body_v24(*map(Path,sys.argv[sys.argv.index('--')+1:]))
