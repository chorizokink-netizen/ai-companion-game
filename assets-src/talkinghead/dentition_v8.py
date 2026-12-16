"""Blender-only incisal dressing and surprise-pose dental seating."""
import numpy as np
from portrait_v2 import welded
from portrait_v7 import points, ramp


def apply_dentition_v8(body, arm, objects, out, cast):
    dental = next(o for o in objects if o.name.endswith('_Teeth'))
    keys = dental.data.shape_keys
    n = len(dental.data.vertices)
    p = points(keys.reference_key,n)
    aa = points(keys.key_blocks['viseme_aa'],n)-p
    unique, _, by_vertex, conn, _ = welded(dental)
    seen=set()
    sculpt=np.zeros_like(p)
    surprise=np.zeros_like(p)
    jaw=np.zeros_like(p)
    arch=([],[])
    for seed in range(len(unique)):
        if seed in seen:continue
        region=[]; queue=[seed]
        while queue:
            i=queue.pop()
            if i in seen:continue
            seen.add(i);region.append(i);queue.extend(conn[i]-seen)
        ids=np.flatnonzero(np.isin(by_vertex,region))
        q=p[ids]
        x,y,z=q.T
        cx=float(x.mean())
        lower=np.median(aa[ids,2])<-.006
        gums=len(region)<34
        if not gums:
            arch[lower].append(ids)
            # Restore subtle rounded-square incisors instead of exposing
            # tapered low-poly caps. Caps shorten and broaden slightly,
            # mostly at the anterior six crowns; roots are unchanged.
            edge = ramp(-.0001,.0032,z-z.mean()) if lower else ramp(-.0001,.0032,z.mean()-z)
            front = 1-float(ramp(.012,.025,abs(cx)))
            side=(x-cx)/max(.001,np.max(np.abs(x-cx)))
            sculpt[ids,0]=(x-cx)*(.13 if lower else .18)*edge*front
            sculpt[ids,2]=(-1 if lower else 1)*(.00024+.00045*(1-side*side))*edge*front
        # The facial surprise originally pulled the lips off two nearly
        # coincident rows. Seat the lower row with the opening jaw, and
        # the upper row behind the lip at an ordinary enamel reveal.
        surprise[ids,1]=(.0028 if cast=='mira' else .0007) if lower else (.0025 if cast=='mira' else .0038)
        surprise[ids,2]=(-.0029 if cast=='mira' else -.0014) if lower else (.0008 if cast=='mira' else .00235)
        # The imported generic jaw key classifies individual *vertices*
        # of central incisors by proximity. Some upper tips follow the
        # lower jaw while their roots stay put, literally stretching the
        # crown into a fang; assign one rigid transform per healed arch.
        if lower:jaw[ids]=[0.,.013,-.0185]

    assert list(map(len,arch))==[10,10],list(map(len,arch))
    # Offset all existing absolute shape coordinates alike, hence no change
    # to the 52/15 neutral-to-shape delta fields.
    for block in keys.key_blocks:
        old=points(block,n)
        block.data.foreach_set('co',(p+sculpt+jaw if block.name=='jawOpen' else old+sculpt).ravel())
    shot=dental.shape_key_add(name='callSurpriseV7',from_mix=False)
    shot.data.foreach_set('co',(p+sculpt+surprise).ravel())
    dental.data.update()

    # Keep the accepted eyebrow/eye surprise. Edit only the existing
    # mouth region to a soft O, with smoothly blended corners and lips.
    bkeys=body.data.shape_keys
    bn=len(body.data.vertices)
    bp=points(bkeys.reference_key,bn)
    bm=bkeys.key_blocks['callSurpriseV7']
    before=points(bm,bn)
    x,y,z=bp.T
    mid=1.570 if cast=='mira' else 1.560
    front=ramp(.100,.145,-y)
    center=np.exp(-(x/.0174)**2)*front
    up=np.exp(-((z-(mid+.0050))/.0041)**2)
    lo=np.exp(-((z-(mid-.0078))/.0063)**2)
    corners=np.exp(-((np.abs(x)-.019)/.009)**2-((z-mid)/.009)**2)*front
    movement=np.zeros_like(bp)
    movement[:,2]=center*(.00085*up-.0037*lo)
    movement[:,0]=np.sign(x)*.00115*corners
    movement[:,1]=center*(-.0009*up-.0010*lo)
    bm.data.foreach_set('co',(before+movement).ravel())
    body.data.update()
    return {'upperAndLowerCrowns':list(map(len,arch)), 'surpriseDentalTarget':shot.name,
            'maximumCrownRestOffsetMm':round(1000*float(np.linalg.norm(sculpt,axis=1).max()),3),
            'lowerRowSurpriseSeatMm':2.9 if cast=='mira' else 1.4,'rigidDentalJawOpen':True,'maximumMouthAdjustmentMm':round(1000*float(np.linalg.norm(movement,axis=1).max()),3)}
