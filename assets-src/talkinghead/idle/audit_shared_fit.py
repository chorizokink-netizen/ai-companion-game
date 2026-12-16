"""Verify posed skinning and rigid groom clearances with Blender triangle BVHs."""
import json
from pathlib import Path
import sys
import numpy as np
from mathutils.bvhtree import BVHTree

BASE=Path(sys.argv[sys.argv.index('--')+1:][0])
REPORT=Path(sys.argv[sys.argv.index('--')+1:][1])

def read_indices(root,name):
    return np.fromfile(root/(name+'.ix'),dtype='<u4').reshape(-1,3)
def read_pos(root,name,clip,t):
    return np.fromfile(root/f'{name}-{clip}-{t:.2f}.f32',dtype='<f4').reshape(-1,3)
def bvh(pos,ix):
    return BVHTree.FromPolygons(pos.tolist(),ix.tolist(),all_triangles=True,epsilon=0.)
def min_sample(hair,top,hb,tb):
    hy=hair[:,1];ty=top[:,1]
    near_hair=hair[hy<hy.min()+.050]
    if not len(near_hair):near_hair=hair
    picks=near_hair[::max(1,len(near_hair)//420)]
    near_top=top[(ty>ty.max()-.083)&(np.abs(top[:,0])<.24)]
    if not len(near_top):near_top=top
    picks2=near_top[::max(1,len(near_top)//370)]
    a=min(tb.find_nearest(v)[3] for v in picks)
    b=min(hb.find_nearest(v)[3] for v in picks2)
    return 1000*min(a,b)

result={}
for cast in ('mira','marko'):
    root=BASE/cast
    meta=json.loads((root/'review.json').read_text())
    hairs=meta['hair'];tops=meta['tops']
    ordered=['hair-'+x for x in hairs]+['top-'+x for x in tops]+['skin-body']
    indices={n:read_indices(root,n) for n in ordered}
    shoulder_index=read_indices(root,'skin-shoulder-arms')
    r=result[cast]={'motions':meta['motion'],'clips':{}}
    for clip,frames in meta['clips'].items():
        rr=r['clips'][clip]={'timeSamples':len(frames),'hairstyleTopChecks':len(frames)*len(hairs)*len(tops),'pairs':{}}
        skin_meta={}
        arm_contact={'checks':0,'intersections':[]}
        rr['bareShoulderArm']=arm_contact
        for t in frames:
            vs={n:read_pos(root,n,clip,t) for n in ordered}
            tree={n:bvh(vs[n],indices[n]) for n in ordered}
            arms=bvh(vs['skin-body'],shoulder_index)
            # Baseline skin overlaps can be part of the preexisting skin fit.
            # Review their counts separately, not as false hair complaints.
            for o in tops:
                topk='top-'+o
                c=len(tree[topk].overlap(tree['skin-body']))
                skin_meta.setdefault(o,[]).append((t,c))
            for h in hairs:
                hv=vs['hair-'+h];ht=tree['hair-'+h]
                arm_contact['checks']+=1
                hits=len(ht.overlap(arms))
                if hits:arm_contact['intersections'].append([t,h,hits])
                for o in tops:
                    ov=vs['top-'+o];ot=tree['top-'+o]
                    c=len(ht.overlap(ot))
                    k=h+'/'+o
                    pair=rr['pairs'].setdefault(k,{'minimumSampledGapMm':1000.,'intersectionSamples':[]})
                    if c:pair['intersectionSamples'].append([t,c])
                    d=min_sample(hv,ov,ht,ot)
                    if d<pair['minimumSampledGapMm']:
                        pair['minimumSampledGapMm']=round(d,4);pair['minimumObservedAt']=t
        rr['skinGarmentOverlapExistingVsMax']={n:{'neutral':v[0][1],'max':max(x[1] for x in v),'maxAt':max(v,key=lambda x:x[1])[0]} for n,v in skin_meta.items()}
        print(cast,clip,rr['hairstyleTopChecks'],'checks',
              'hair overlaps',sum(len(p['intersectionSamples']) for p in rr['pairs'].values()),
              'min sampled mm',min(p['minimumSampledGapMm'] for p in rr['pairs'].values()),
              'skin/garment baseline vs max',rr['skinGarmentOverlapExistingVsMax'],flush=True)
        REPORT.parent.mkdir(parents=True,exist_ok=True)
        REPORT.write_text(json.dumps(result,indent=2)+'\n')
