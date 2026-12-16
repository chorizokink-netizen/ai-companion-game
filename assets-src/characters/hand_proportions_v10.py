"""Blender background sculpt for the mobile hand, with fitted finger pivots."""
import json
import sys
from pathlib import Path
import numpy as np
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from hand_idle_v9 import DT, DIGITS, adjust_normals, read, step, unit, write

work=Path(sys.argv[sys.argv.index('--')+1])

def load(dir,key,meta):
    arrays=meta['arrays']
    def arr(name,n=3):return read(dir,key,name,arrays[name],n)
    p,n,tris=arr('POSITION'),arr('NORMAL'),arr('indices')
    joints,weights=arr('JOINTS_0',4),arr('WEIGHTS_0',4)
    if meta['jointWeightsNormalized']:weights=weights.astype(float)/np.iinfo(DT[arrays['WEIGHTS_0']]).max
    point={j['name']:np.asarray(j['p']) for j in meta['joints']}
    lookup={j['name']:i for i,j in enumerate(meta['joints'])}
    return p,n,tris,joints,weights,point,lookup

def centers(sex):
    folder=work/sex
    key,meta=next(iter(json.loads((folder/'source.json').read_text()).items()))
    p,_,_,j,w,point,lookup=load(folder,key,meta)
    keep=np.unique(np.rint(p*1e5),axis=0,return_index=True)[1]
    p,j,w=p[keep],j[keep],w[keep]
    result={}
    for side in 'LR':
        for digit in DIGITS:
            ids=[f'{side}_{digit}_{k}' for k in (1,2,3)]
            middle=[]
            for name in ids:
                strength=np.sum((j==lookup[name])*w,axis=1)
                good=strength>.48
                middle.append(np.average(p[good],axis=0,weights=strength[good]**2))
            a,b,c=middle
            # Segment centers are not the hinges. Estimate start of the first
            # phalanx, then sample the skin center between adjacent segments.
            # Thumb metacarpal begins at the palm, further back than its mean.
            starts=(a-(.49 if digit!='Thumb' else .58)*(b-a),a*.45+b*.55,b*.43+c*.57)
            for name,start in zip(ids,starts):result[name]=.91*start+.09*point[name]
    return result

sculpt={'woman':centers('woman'),'man':centers('man')}
measurements={}
for dir in sorted(work.iterdir()):
    if not (dir/'source.json').exists():continue
    for name,meta in json.loads((dir/'source.json').read_text()).items():
        sex='woman' if name.startswith(('Female','Skin_F_')) else 'man'
        p,n,tris,j,w,point,lookup=load(dir,name,meta)
        centers_bone=sculpt[sex]
        target={}
        result=p.copy()
        summary={}
        for side in 'LR':
            hand=side+'_Hand'
            wrist=point[hand]
            names=lambda digit:[f'{side}_{digit}_{k}' for k in (1,2,3)]
            f=np.array(Vector(centers_bone[names('Middle')[0]]-wrist).normalized())
            across=centers_bone[names('Pinky')[0]]-centers_bone[names('Index')[0]]
            lateral=unit(across-f*np.dot(across,f))
            thickness=unit(np.cross(f,lateral))
            basis=np.stack((f,lateral,thickness),axis=1)
            shape=np.asarray((.90,.92,.95) if sex=='woman' else (.86,.91,.94))
            def hand_transform(x):
                local=(x-wrist)@basis
                # Smooth first 24 mm of the transition so the wrist and cuffs
                # retain their original section and stay fitted in every pose.
                weight=step(-.004,.026,local[...,0])
                return (((local*(shape-1))*weight[...,None])@basis.T)
            handweights=np.sum(np.isin(j,[lookup[hand]]+[lookup[n] for digit in DIGITS for n in names(digit)])*w,axis=1)
            handblend=step(.02,.78,handweights)
            result += hand_transform(p)*handblend[:,None]
            def extra(x,digit):
                points=names(digit)
                root=centers_bone[points[0]]
                axis=unit(centers_bone[points[2]]-root)
                length=(x-root)@axis
                coeff={'Index':.135,'Middle':.054,'Ring':.042,'Pinky':.012,'Thumb':.0}[digit]
                return (np.maximum(length,0.)*coeff*step(0,.009,length))[...,None]*axis
            for digit in DIGITS:
                digit_bones=names(digit)
                influence=np.sum(np.isin(j,[lookup[n] for n in digit_bones])*w,axis=1)
                result -= extra(p,digit)*influence[:,None]
                for nkey in digit_bones:
                    anchor=centers_bone[nkey]
                    target[nkey]=list(anchor+hand_transform(anchor)-extra(anchor,digit))
            strong=handweights>.64
            distance=lambda pts: float(np.max((pts[strong]-wrist)@f)*100)
            idx=np.sum(np.isin(j,[lookup[n] for n in names('Index')])*w,axis=1)>.72
            ix=unit(centers_bone[names('Index')[2]]-centers_bone[names('Index')[0]])
            index_extent=lambda pts:float(np.ptp(pts[idx]@ix)*100)
            summary[side]={'handCm':[distance(p),distance(result)],'indexCm':[index_extent(p),index_extent(result)]}
        normal=adjust_normals(p,result,n,tris)
        for a,val in (('POSITION',result),('NORMAL',normal)):write(dir,name,a,meta['arrays'][a],val)
        (dir/'finger-rest.json').write_text(json.dumps(target))
        measurements[dir.name]=summary
(work/'metrics.json').write_text(json.dumps(measurements,indent=2))
