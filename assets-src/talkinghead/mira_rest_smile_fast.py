"""Bake a subtle resting smile on Mira while preserving all relative morphs."""
import math
import numpy as np

def ease(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3.-2.*t)

def bake_mira_rest_smile(body):
    keys=body.data.shape_keys.key_blocks
    base=keys[0]
    smile=keys.get('callJoyV7')
    assert smile is not None, 'v10 callJoyV7 is required'
    n=len(base.data)
    def xyz(collection):
        out=np.empty(n*3,np.float32);collection.foreach_get('co',out);return out.reshape(-1,3)
    v=xyz(base.data);joy=xyz(smile.data)
    f=np.array([.12*ease(.009,.027,abs(x))*ease(1.534,1.563,z)*(1-ease(1.608,1.633,z))*ease(.089,.118,-y) for x,y,z in v],dtype=np.float32)
    movement=(joy-v)*f[:,None]
    x,y,z=v.T
    corner=np.exp(-((np.abs(x)-.031)/.011)**2-((z-1.568)/.011)**2)
    corner*=np.array([ease(.013,.023,abs(a))*ease(.113,.140,-b) for a,b in zip(x,y)])
    # Keep the center seal neutral; add a little lift at the commissures
    # so the first still reads as welcoming before mood interpolation.
    movement[:,2]+=.0013*corner
    movement[:,0]+=.0004*corner*np.sign(x)
    for key in keys:
        a=xyz(key.data)+movement
        key.data.foreach_set('co',a.ravel())
    body.data.vertices.foreach_set('co',(v+movement).ravel())
    body.data.update()
    assert np.max(np.abs(xyz(smile.data)-xyz(base.data)-(joy-v)))<3.e-7
    return {'modifiedRestVertices':int((np.linalg.norm(movement,axis=1)>1.e-5).sum()),
            'maximumDisplacementMm':float(1000*np.max(np.linalg.norm(movement,axis=1))),
            'callJoyFactor':.12,'unchangedRelativeDeltas':True}
