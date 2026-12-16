"""Blender v19 male rest-pose correction on the pinned MakeHuman donor.

Run v18's extractor against v18 public/models, run this script in Blender,
then use the v18 injector to pack the eight matched files. The shipping
male rig, scale, expressions, and UV / pigment contract are left intact.
"""
import json
from pathlib import Path
import sys
import numpy as np
from mathutils.kdtree import KDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import reconstruct_male_head_v18 as donor_v18

WORK = Path(sys.argv[sys.argv.index('--')+1])
SOURCE = Path(sys.argv[sys.argv.index('--')+2])
BODY = WORK/'man-glb'/'Male_Body-0'
p0 = donor_v18.read(BODY,'POSITION')
uv0 = donor_v18.read(BODY,'UV0',2)
jaw0 = donor_v18.read(BODY,'2-POSITION')
S = donor_v18.step
B = donor_v18.band
REPORT = {'oralAnchors':[]}
# Allow the original pinned, verified neutral donor to be sampled, but do
# not repeat the v18 whole-face warp: v19 intentionally edits two regions.



def symmetric_oral(p, w):
    # Mutual reflection matches after welding are robust to UV splitting
    # and keep the two thin upper/lower mouth tissues separate.
    wp, inv = np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    total = np.zeros((len(wp),3))
    np.add.at(total,inv,p)
    v=total/np.bincount(inv)[:,None]
    ww=np.zeros(len(v));np.maximum.at(ww,inv,w)
    ids=np.flatnonzero(ww>0)
    tree=KDTree(len(ids))
    for j in ids:tree.insert(v[j],int(j))
    tree.balance()
    out=v.copy()
    mirror=np.array([-1.,1.,1.])
    count=0
    for j in ids:
        x=v[j]
        if abs(x[0])<.00027:
            out[j,0]*=1.-ww[j]
            continue
        _,k,d=tree.find(x*mirror)
        if k==j or d>.00165 or tree.find(v[k]*mirror)[1]!=j:continue
        fraction=min(ww[j],ww[k])
        out[j]=(1.-fraction)*x+fraction*.5*(x+v[k]*mirror)
        count+=1
    return p+(out-v)[inv],count


def sculpt(p,uv,model):
    x,y,z=p.T
    a=np.abs(x)
    front=S(.112,.147,z)
    oral=front*B(y,1.533,1.547,1.565,1.576)*(1.-S(.026,.036,a))
    q,count=symmetric_oral(p,oral)
    # Region starts in the dedicated oral strip; front vermilion and lining
    # are joined at a very thin slit. Do not mix the two by projected Y alone.
    if len(p)==len(p0) and np.array_equal(p,p0):
        jaw=jaw0[:,1]
    else:
        # The authoritative body pass propagates exact positions by weld.
        # This fallback applies only to extra points in fitted LODs.
        jaw= -.035*(1.-S(1.553,1.562,y))
    lower=S(.006,.027,-jaw)
    inside=1.-S(.014,.023,a)
    seam=np.interp(a,[0,.006,.013,.023],[1.55842,1.55860,1.55848,1.55770])
    closed=inside*np.exp(-((y-seam)/.0038)**2)
    diff=np.zeros_like(q)
    diff[:,1]+=oral*(.00019*lower*closed-.000065*(1.-lower)*closed)
    # Recess the lower outer roll, not the wet edge. Relax the hard corner
    # capsules while retaining the natural taper in the commissures.
    roll=np.exp(-((y-1.5500)/.0059)**2)*(1.-S(.012,.024,a))
    diff[:,2]+=oral*(-.00220*lower*roll+.00070*lower*closed)
    corner=B(a,.016,.021,.024,.032)*B(y,1.549,1.554,1.560,1.565)*S(.127,.143,z)
    diff[:,1]+=.00065*corner
    diff[:,2]+=.00060*corner
    # Shorten the nasal cartilaginous third, leaving the orbital keys intact.
    # Top ridge, broad tip dome, and alar lobules get distinct smooth forms.
    nasal=B(y,1.576,1.584,1.606,1.623)*(1.-S(.022,.035,a))*S(.143,.162,z)
    tip=np.exp(-((y-1.5908)/.0070)**2-(a/.0115)**2)
    ala=B(a,.005,.009,.014,.021)*np.exp(-((y-1.5855)/.0042)**2)
    dorsum=np.exp(-((y-1.6026)/.0084)**2-(a/.010)**2)
    columella=np.exp(-((y-1.5850)/.0054)**2-(a/.0072)**2)
    diff[:,1]+=nasal*(.00365*tip+.00125*ala+.00110*columella)
    diff[:,2]+=nasal*(.00090*tip+.00130*ala-.00205*dorsum)
    diff[:,0]+=nasal*np.sign(x)*(.00055*ala-.00035*tip)
    q+=diff
    # Keep UV seam copies exactly coincident even with non-identical UVs.
    _,inv=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    total=np.zeros((np.max(inv)+1,3));np.add.at(total,inv,q-p)
    q=p+(total/np.bincount(inv)[:,None])[inv]
    if p is p0 or len(p)==len(p0) and np.array_equal(p,p0):
        REPORT['mutualOralMirrorVertices']=count
    gate=np.maximum(oral,nasal)
    return q,gate,np.zeros(len(p))


prior_guard = donor_v18.direction_guard


def guarded(p,q,tri,samples):
    q,n=prior_guard(p,q,tri,samples)
    rows={
      'upperVermilionCrest':[946,938,943,948,940,999,170,662],
      'upperVermilionWetMargin':[931,933,929,934,930,936,928,937,924,892,923,893,922,246],
      'lowerVermilionWetMargin':[899,906,898,907,897,908,896,909,894,912,888],
      'lowerVermilionCrest':[900,903,885,904,886,914,882,917,881,919,250],
      'lowerVermilionBoundary':[902,883,915,916,1222,1215,1216],
      'nasalTipAndAla':[969,230,990,989,968,997,998,983,965]
    }
    for label,idx in rows.items():
        for i in idx:
            REPORT['oralAnchors'].append({'part':label,'vertex':i,'before':p[i].tolist(),
                'position':q[i].tolist(),'uv':uv0[i].tolist(),'mouthOpenDeltaY':float(jaw0[i,1])})
    REPORT['protectedWelds']=n
    return q,n


donor_v18.transfer=sculpt
donor_v18.direction_guard=guarded
donor_v18.main(WORK,SOURCE)
(WORK/'male-v19-landmarks.json').write_text(json.dumps(REPORT,indent=2)+'\n')
