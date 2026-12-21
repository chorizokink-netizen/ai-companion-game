"""Conservative CPU-only refinement of the mouth's existing luma texture.

This module does not import a face detector, change color planes, synthesize
teeth, or sharpen skin. The caller supplies pixel-space 478-point FaceMesh
coordinates, and keeps the original unmodified chroma planes.
"""
from functools import partial

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

OUTER = (61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321,
         405, 314, 17, 84, 181, 91, 146)
INNER = (78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318,
         402, 317, 14, 87, 178, 88, 95)


def smooth(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _feather(vertices, left, top, shape, margin, radius):
    image = Image.new("1", shape[::-1])
    pos = np.rint(vertices - (left, top)).astype(int)
    ImageDraw.Draw(image).polygon([tuple(p) for p in pos], fill=1)
    support = np.asarray(image, dtype=bool)
    return support, smooth(margin, margin + radius, ndi.distance_transform_edt(support))


def enhance_luma(y, cb, cr, points, *, strength=1.0):
    """Return optional (yslice, xslice, new-Y, receipt); no-op returns None.

    y/cb/cr are limited-range 8-bit YUV420 planes; the function never mutates
    its inputs. Rectangular ROI includes the zero-difference protected border.
    """
    if points is None or not np.isfinite(points).all() or strength == 0:
        return None
    if y.ndim != 2 or cb.shape != cr.shape or cb.shape != tuple(z//2 for z in y.shape):
        raise ValueError("Expected planar YUV420")
    if len(points) < 468 or not 0 <= strength <= 1:
        raise ValueError("Invalid landmark topology or strength")
    points = np.asarray(points, dtype=np.float32)
    outer, inner = points[list(OUTER)], points[list(INNER)]
    axis = outer[10] - outer[0]
    width = np.linalg.norm(axis)
    if not 19 <= width <= 0.4*y.shape[1]:
        return None
    vertical = np.array((-axis[1], axis[0]))/width
    width_unit = 75.0/width
    gap = float(np.dot(inner[15]-inner[5], vertical))*width_unit
    # True closed lips and near-closed detection jitter are a strict no-op.
    aperture = float(smooth(2.1, 8.0, gap))
    if not aperture:
        return None
    pad = 7
    left, top = np.maximum(0, np.floor(outer.min(axis=0)).astype(int)-pad)
    right, bottom = np.minimum(y.shape[::-1], np.ceil(outer.max(axis=0)).astype(int)+pad+1)
    xx, yy = slice(left, right), slice(top, bottom)
    orig = y[yy, xx]
    scope, a = _feather(outer,left,top,orig.shape,1.0,3.0/width_unit)
    _, cavity = _feather(inner,left,top,orig.shape,0.8,2.1/width_unit)
    # Verify the inner mask lies within the safe, eroded outer support.
    cavity = cavity * a
    lips = a*(1-cavity)
    luma = orig.astype(np.float32)
    # Mid-band and high microcontrast, both derived exclusively from this frame.
    # Limit support to existing textures: no denoising pass, no replacement.
    g = partial(ndi.gaussian_filter, luma, mode="reflect", truncate=2.75)
    sigma = float(np.clip(width/78.0, .66, 1.52))
    fine = luma - g(.60*sigma)
    micro = g(.60*sigma) - g(1.33*sigma)
    detail = 1.16*fine + .88*micro

    # Recall that these gates modulate gain, not color. Cavity shadows get
    # subtle existing detail only; dark pixels remain dark. Chromatic tongue
    # and bright, less chromatic teeth are treated differently.
    U = cb[(np.arange(top,bottom)//2)[:,None],(np.arange(left,right)//2)[None,:]].astype(np.float32)
    V = cr[(np.arange(top,bottom)//2)[:,None],(np.arange(left,right)//2)[None,:]].astype(np.float32)
    # Slightly soften only gate estimates to avoid visible 4:2:0 box boundaries.
    chroma = ndi.gaussian_filter(np.hypot(U-128,V-128), .65)
    warmth = ndi.gaussian_filter(V-128,.65)
    enamel = smooth(100,166,luma) * (1-smooth(18,42,chroma))
    tongue = smooth(55,102,luma) * smooth(9,27,warmth) * (1-enamel)
    lit_lip = smooth(55,84,luma)*(1-smooth(179,219,luma))
    dark_cavity = smooth(31,68,luma)
    texture = smooth(.43,1.65,np.abs(detail)) * (1-.85*smooth(10,30,np.abs(detail)))
    gain = cavity*(.22*dark_cavity+.80*enamel+.34*tongue) + lips*.38*lit_lip
    delta = strength*aperture*texture*gain*detail

    # Avoid edge halos, additional clipping, and artificial enamel highlights.
    lo = np.minimum(luma, np.maximum(19,ndi.minimum_filter(luma,size=3)-1.5))
    hi = np.maximum(luma, np.minimum(232,ndi.maximum_filter(luma,size=3)+1.5))
    out = np.rint(np.clip(luma + np.clip(delta,-6,6),lo,hi)).astype(np.uint8)
    changed = out!=orig
    if np.any(changed & ~scope):
        raise AssertionError("Mouth boundary leak")
    changed_pels = int(changed.sum())
    eff = out.astype(np.float32)-orig
    roi_a = cavity >= .45
    before_h = luma - g(1.33*sigma)
    after_h = out - ndi.gaussian_filter(out.astype(np.float32),1.33*sigma,mode="reflect",truncate=2.75)
    by_zone={}
    for name,q in (("enamel",roi_a & (enamel>=.46)),("tongue",roi_a & (tongue>=.42)),
                   ("shadow",roi_a & (luma<73)),("lips", (lips>=.55) & (cavity<.15))):
        n = int(q.sum())
        by_zone[name] = (
            n,
            float(np.sum(before_h[q]**2)),
            float(np.sum(after_h[q]**2)),
            float(np.sum(eff[q]))
        )
    return yy,xx,out,{"gap":float(gap),"outer":outer.tolist(),"inner":inner.tolist(),
                      "rect":[int(left),int(top),int(right),int(bottom)],
                      "changedPixels":changed_pels,
                      "maxDelta":int(np.abs(eff).max(initial=0)),
                      "signedLumaSum":float(eff.sum()),
                      "byZone":by_zone}
