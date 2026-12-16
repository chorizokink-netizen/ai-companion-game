"""Blender-only close-up corrections and articulation tuning."""
import numpy as np
from math import sin
from portrait_v2 import smooth, weights_at, weights_set

GAIN = {
    'sil':1., 'PP':1.16, 'FF':1.13, 'TH':1.13, 'DD':1.17,
    'kk':1.19, 'CH':1.22, 'SS':1.15, 'nn':1.16, 'RR':1.18,
    'aa':1.32, 'E':1.22, 'I':1.21, 'O':1.37, 'U':1.24,
}


def tune_visemes(p, delta, names, female):
    """Sculpt on the fitted face, keeping the MPFB jaw/inner-mouth membership.
    In this basis, x is side, y is up, and z points out from the face.
    Overlapping upper/lower vermilion vertices are distinguished by their
    native A displacement, not by their coincident rest-space height.
    """
    if not any(n.startswith('viseme_') for n in names):
        return {}
    idx={key:names.index('viseme_'+key) for key in GAIN}
    x,y,z=p.T
    aa0=delta[idx['aa']].copy()
    lower=smooth(.003,.010,-aa0[:,1])
    seam=(1.5673 if female else 1.5680)-.038*abs(x)
    front=smooth(.138,.151,z) if female else smooth(.126,.145,z)
    lip=front*(1-smooth(.021,.036,abs(x)))*np.exp(-((y-seam)/.0125)**2)
    inner=front*(1-smooth(.016,.029,abs(x)))*np.exp(-((y-seam)/.0048)**2)
    for name,i in idx.items():
        delta[i]*=GAIN[name]

    a=delta[idx['aa']]
    a[:,1]+=.0043*lip*(1-lower)-.0031*lip*lower
    a[:,2]+=.0028*lip*lower

    # O is protrusion + inward commissures, not another vertical A.
    o=delta[idx['O']]
    o[:,0]-=.42*x*lip
    o[:,1]+=.0019*inner*(1-lower)-.0033*inner*lower
    o[:,2]+=.0098*lip

    # U shares the pucker, but its aperture is deliberately smaller.
    u=delta[idx['U']]
    u[:,0]-=.14*x*lip
    u[:,2]+=.0042*lip

    # Bilabial seal: the inner rims meet with very slight overlap. The
    # broader vermilion compresses without burying the cupid's bow.
    m=delta[idx['PP']]
    press=inner*.94
    meeting=seam+np.where(lower>.5,.00016,-.00015)
    m[:,1]=m[:,1]*(1-press)+(meeting-y)*press
    m[:,0]*=1-.19*lip
    m[:,2]*=1-.56*lip
    m[:,2]+=.00155*inner

    # Preserve the individual consonant gestures; only add labial definition
    # for the lip-rounded CH and half-pucker R.
    for name,mix in [('CH',.00135),('RR',.0009)]:
        delta[idx[name],:,2]+=mix*lip
    # Guarantee identical motion at split UV vertices, including inner lips.
    _,first,inv=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_index=True,return_inverse=True)
    for i in idx.values():
        delta[i]=delta[i,first[inv]]
    candidates=np.flatnonzero((abs(x)<.007)&(abs(y-seam)<.0042)&(front>.76))
    lo=candidates[lower[candidates]>.8];hi=candidates[lower[candidates]<.15]
    assert len(lo)>1 and len(hi)>1
    def aperture(d):
        return float(np.median(y[hi]+d[hi,1])-np.median(y[lo]+d[lo,1]))*1000
    metrics={
        'aApertureMm':round(aperture(a),2),
        'oApertureMm':round(aperture(o),2),
        'mApertureMm':round(aperture(m),2),
        'oLipProtrusionMm':round(float(np.median(o[candidates,2]))*1000,2),
    }
    assert metrics['aApertureMm']>17 and metrics['oLipProtrusionMm']>6,metrics
    assert abs(metrics['mApertureMm'])<3.1,metrics
    return metrics


def tune_oral_helpers(delta,names,kind,open_native=None):
    """Keep dentition and tongue inside the newly scaled mouth."""
    for name,k in GAIN.items():
        i=names.index('viseme_'+name)
        delta[i]*=k
        if kind=='teeth':
            # Native opening keys distinguish whole arches. A median y split
            # can cut across closed crowns and exaggerate their white surface.
            lower=open_native[:,1]<-.006
            upper=~lower
            if name=='aa':
                delta[i,upper]=[0.,.0004,-.0031]
                delta[i,lower]=[0.,-.024,-.0066]
            elif name=='O':
                delta[i,upper]=[0.,.0033,-.0036]
                delta[i,lower]=[0.,-.0123,-.0048]
        if kind=='tongue' and name in ('aa','O'):
            delta[i,:,2]-=.0060 if name=='aa' else .0080
            delta[i,:,1]-=.0023 if name=='aa' else .0035
        if name=='PP':
            # Lip closure, not extrusion of teeth or tongue.
            delta[i,:,2]*=.48 if kind=='teeth' else .32
    return delta


def fit_marko_shoulders(outfit,binding,surface):
    """Seat the tee outside the shoulder skin at rest and in the raised hand.
    Reuse local skin weights; both seam sides receive the same correction.
    The skin of the actual neck remains intact."""
    count=0
    for ob in (outfit,binding):
        for v in ob.data.vertices:
            x,y,z=v.co
            region=float(smooth(.065,.098,abs(x))*(1-smooth(.184,.254,abs(x))))
            region*=float(smooth(1.356,1.432,z))
            if region<.002:continue
            hit,normal,face,distance=surface.tree.find_nearest(v.co)
            if hit is None or distance>.049 or normal.z<-.30:continue
            clearance=(v.co-hit).dot(normal)
            offset=min(.027,max(0.,.0105-clearance))*region
            v.co+=normal*offset
            w0=weights_at(ob,v.index);w1=surface.weights(hit,face)
            w=region*.92
            weights_set(ob,v.index,{k:w0.get(k,0)*(1-w)+w1.get(k,0)*w for k in w0.keys()|w1.keys()})
            count+=1
        ob.data.update()
    assert count>40
    return count


def feather_bob_cards(hair):
    """Tuck the binary-cut card roots behind the continuous alpha underlay.
    The original card stack stays masked and depth-sorted; only the narrow
    scalp underlayer carries true fractional coverage.
    """
    def coverage(v):
        x,y,z=v.co
        if abs(x)>.065 or y>-.094 or z<1.634 or z>1.725:return 1.
        edge=1.706-.076*float(smooth(.009,.061,abs(x-.004)))+.0021*sin(120*x+.4)
        width=.0048
        near=float(smooth(.100,.124,-y)*(1-smooth(.049,.064,abs(x))))
        near*=float(smooth(1.634,1.650,z)*(1-smooth(1.715,1.725,z)))
        fade=float(smooth(edge-.0001,edge+width,z))
        return 1-near*(1-fade)
    factors=[coverage(v) for v in hair.data.vertices]
    layer=hair.data.color_attributes.active_color
    assert layer
    if layer.domain=='POINT':
        indices=range(len(hair.data.vertices))
    else:
        assert layer.domain=='CORNER'
        indices=[l.vertex_index for l in hair.data.loops]
    touched=0
    for i,vertex in enumerate(indices):
        factor=factors[vertex]
        if factor>.999:continue
        color=layer.data[i].color
        color[3]*=factor
        layer.data[i].color=color
        touched+=1
    assert touched>20,touched
    hair.data.update()
    return touched


def relaxed_upper_lid(obj, blink_deltas):
    """Resting upper lid overlaps the iris. Preserve the existing blink seal."""
    p=np.array([tuple(v.co) for v in obj.data.vertices])
    dy=np.array([d[:,1] for d in blink_deltas])
    closing=dy[np.argmin(dy,axis=0),np.arange(len(p))]
    change=-np.clip(-closing*.26,0,.00115)
    change*=smooth(1.628,1.634,p[:,2])*(1-smooth(1.644,1.653,p[:,2]))
    change*=smooth(.012,.019,abs(p[:,0]))*(1-smooth(.043,.056,abs(p[:,0])))
    for v,d in zip(obj.data.vertices,change):v.co.z+=d
    obj.data.update()
    return change
