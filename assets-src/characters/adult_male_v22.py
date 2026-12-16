"""Install masculine lower-face stock modifiers while locking the approved central face."""
import gzip,hashlib,json,sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import reconstruct_male_head_v18 as h

WORK,STOCK,REG=map(Path,sys.argv[sys.argv.index('--')+1:][:3])
RECIPE=json.loads((HERE/'stock-adult-v22.json').read_text())
runs=json.loads((WORK/'manifest.json').read_text())
reg=np.load(REG)
S=h.step

def raw_deltas():
    result=np.zeros((19158,3),dtype=np.float64)
    for k,item in RECIPE['targets'].items():
        file=STOCK/(k+'.target.gz')
        if hashlib.sha256(file.read_bytes()).hexdigest()!=item['sha256']:
            raise ValueError('Unpinned MPFB2 target: '+k)
        data=np.loadtxt(gzip.open(file,'rt'))
        result[data[:,0].astype(int)]+=.1*item['weight']*data[:,1:4]
    return result

def lock_central(p):
    x,y,z=p.T; u=np.abs(x)
    # Native mouth (including the wet rings) and nose do not receive neutral
    # sculpt. Feather only over neighbouring cheek and down onto the chin.
    mouth=(1-S(.027,.047,u))*h.band(y,1.538,1.547,1.574,1.582)*S(.115,.131,z)
    nose=(1-S(.023,.043,u))*h.band(y,1.569,1.578,1.634,1.654)*S(.119,.137,z)
    upper=1-S(1.605,1.619,y)
    return upper*(1-np.maximum(mouth,nose))

def brow_profile(p):
    # A wider strip of the same official brow card. Existing texture, dye,
    # UVs and tapered ends remain. No vertex under either eyelid changes.
    x,y,_=p.T;u=np.abs(x)
    q=p.copy()
    for side in (-1,1):
        m=x*side>0
        subset=p[m]
        xx=np.abs(subset[:,0]); yy=subset[:,1]
        l,r=xx.min(),xx.max()
        axis=np.linspace(l,r,14)
        w=np.exp(-((xx[None,:]-axis[:,None])/.0033)**2)
        center=w@yy/np.maximum(np.sum(w,axis=1),1.e-9)
        target=np.interp(xx,axis,center)
        strength=.39*h.band(xx,l,l+.005,r-.006,r)
        q[m,1]+=(yy-target)*strength
    return q

def olddir(item,run):return WORK/run['key']/item['id']
def transfer(n,q,norm,oldmap):
    for i,x in enumerate(n):
        calibrated=oldmap.get(h.key(x))
        if calibrated is not None:q[i], before, after = calibrated
        else:continue
        if norm is not None:
            norm[i]=h.unit((norm[i]+after-before)[None])[0]
    return q,norm

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    source=raw_deltas()
    by_part={};notes=[]
    for run in runs:
        for record in run['meshes']:
            d=olddir(record,run)
            prefix=record['name']
            p,n=h.read(d,'POSITION'),h.read(d,'NORMAL')
            tri=h.read(d,'INDEX',3,'<u4')
            q=p.copy()
            guard=0
            if prefix=='Male_Body':
                base=reg['new_body']
                if not np.allclose(p,base,rtol=0,atol=2e-6):raise ValueError('Approved male stock registration is not exact')
                ids=reg['body_ids'];w=reg['body_weights'];g=reg['body_gain']
                raw=np.sum(source[ids]*w[...,None],axis=1)*g[:,None]*lock_central(p)[:,None]
                # Uploading mobile skins duplicates UV vertices. Keep a single
                # final coordinate per weld so sparse face carriers always map.
                _,which=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
                reps=np.full(which.max()+1,-1,dtype=np.int64)
                for i,k in enumerate(which):reps[k]=i
                raw=raw[reps[which]]
                q,guard=h.direction_guard(p,p+raw,tri,list(h.sample_shapes(p,d,record,WORK,runs)))
                n2=h.normals(p,q,n,tri)
                delta=q-p
                canopy=BVHTree.FromPolygons(p.tolist(),tri.tolist(),all_triangles=True,epsilon=0.)
                anchor=(p,tri,canopy,delta)
                group='Body'
            elif prefix=='Male_Beard_V6':
                # Transport the guarded skin delta, including exactly the
                # unchanged nose/lip border, with the original beard clearance.
                skin,faces,index,delta=anchor
                for i,v in enumerate(p):
                    hit,_,j,dist=index.find_nearest(Vector(v))
                    if j is None or dist>.015:continue
                    xyz=faces[j]
                    q[i]+=h.bary(np.asarray(hit),*skin[xyz])@delta[xyz]
                n2=h.normals(p,q,n,tri)
                group='Beard'
            elif prefix=='Male_Brows':
                q=brow_profile(p);n2=h.normals(p,q,n,tri)
                group='Brows'
            else:
                group=None
                k=next((x for x in ('Body','Beard','Brows') if prefix.endswith(x)),None)
                if prefix.startswith('Skin_M_'):k='Body'
                q,n2=transfer(p,q,n.copy() if n is not None else None,by_part[k])
            q,info=h.patch(record,d,q,n,n2)
            if group:by_part[group]={h.key(pr):(qr, nr, rr) for pr,qr,nr,rr in zip(p,q,n,n2)}
            notes.append({'node':prefix,'file':run['file'],'guarded':guard,**info})
    (WORK/'adult-v22-audit.json').write_text(json.dumps(notes,indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK/'adult-male-v22.blend'),compress=True)

if __name__=='__main__':main()
