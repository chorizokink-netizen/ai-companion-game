"""Named Blender facial identities plus stronger signed controls.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_identity_v15.py -- FACE_WORK
Identity 0 is the shipped fitted neutral. 1–4 are independent individuals,
not mixtures of the six cosmetic sliders. No armature bones are modified.
"""
import json
import sys
from pathlib import Path
import numpy as np
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parent))
import face_performance_v12 as base
import face_customization_v14 as v14

IDENTITIES=('Identity1','Identity2','Identity3','Identity4')
NAMES=(*v14.NAMES,'CustomAgeLines','PhysiqueFaceFull',*IDENTITIES)

# Millimetres in fitted local axes. Width, high cheek projection, low cheek
# volume, jaw width, chin length/projection, aperture, outer canthus rise,
# nose wing/length/profile, mouth width/lip volume, brow height/arch.
PROFILES={
    'Woman': (
        ( 7.5,  1.8,  5.2, -4.7, -4., -1.7, 3.8, -1.3, -2.2,-4.8,-4.6,-2.3, 3.8,  1.8,-3.3),
        ( 1.5,  7.3, -4.5,  9.0,  2.2, 5.8,-1.7,  2.8, -1.2, 2.8, 3.8, 3.0,-0.9, -2.9, 3.4),
        (-7.3,  1.7, -2.9, -7.3,  7.8, 1.1, 0.8,  1.9, -3.0, 6.8, 6.0,-3.3,-1.6,  2.1, 4.4),
        ( 9.7, -1.4,  4.3,  8.6, -5.3,-3.0,-3.0, -0.5,  3.6,-2.4,-5.7, 2.9, 2.6, -1.3,-1.4),
    ),
    'Man': (
        ( 7.3,  2.2,  5.3, -6.0, -3.8,-3.8, 2.7, -1.4, -2.5,-4.2,-4.9,-2.5, 2.5,  2.2,-2.6),
        ( 1.1,  7.8, -4.9, 11.0,  2.5, 7.1,-2.0,  2.2,  1.7, 2.2, 5.3, 3.2,-1.5, -2.6, 3.1),
        (-8.4,  3.1, -2.5, -7.2,  7.7, 1.5, 1.1,  2.6, -3.2, 7.0, 7.7,-3.3,-1.8,  1.8, 4.7),
        (10.4, -1.7,  4.5,  9.8, -5.2,-2.8,-2.9, -1.3,  3.8,-2.1,-5.6, 3.7, 2.1, -1.1,-2.1),
    ),
}
def fields(p,sex):
    x,y,z=p.T
    u=np.abs(x)
    side=np.sign(x)
    man=sex=='Man'
    mouth=1.5609 if man else 1.5700
    eye_y=1.6332 if man else 1.6325
    main=base.step(.072,.127,z)
    eye=base.band(u,.010,.022,.044,.058)*base.band(y,1.606,1.620,1.642,1.656)*base.step(.118,.139,z)
    brow=main*base.band(u,.009,.017,.052,.065)*base.band(y,1.634,1.641,1.662,1.684)
    jaw=base.band(y,1.475,1.514,1.549,1.580)*base.band(z,.044,.080,.147,.175)
    face_side=base.band(u,.020,.044,.064,.085)*main
    high=face_side*base.squeeze(y,mouth+.051,.024)
    low=face_side*base.squeeze(y,mouth+.025,.020)
    return x,y,z,u,side,mouth,eye_y,main,eye,brow,jaw,face_side,high,low

def quant(d):
    d=np.round(d*32768.)/32768.
    d[np.linalg.norm(d,axis=1)<.00014]=0.
    return d

def channel(p,sex,part,key,targets):
    x,y,z,u,sgn,mouth,eye_y,main,eye,brow,jaw,face_side,high,low=fields(p,sex)
    d=np.zeros_like(p)
    man=sex=='Man'
    if key in IDENTITIES:
        idx=IDENTITIES.index(key)
        profile=PROFILES[sex][idx]
        w,hp,lp,j,cl,cp,a,tilt,nw,nl,npf,mw,lip,bh,ba=np.array(profile)*.001
        spacing,height=((.0035,.0011),(-.00245,-.0024),(-.0038,.0030),(.0023,-.00165))[idx]
        if part=='Eyes':
            # A small orbital translation is shared by the white/iris,
            # eyelid and lash. No eye stretching or changes to the eye rig.
            d[:,0]=spacing*sgn
            d[:,1]=height
            return quant(d)
        if part=='Teeth':
            # Keep each row nested in its new mouth; only lowers follow chin.
            lower=base.step(.0004,.007,-targets.get('Mouth_Open',d)[:,1])
            d[:,0]=x*mw*18.
            d[:,1]=-cl*.43*lower
            d[:,2]=cp*.36*lower
            return quant(d)
        chin=jaw*(1-base.step(.025,.051,u))*base.step(.095,.139,z)*(1-base.step(1.530,1.557,y))
        sub=jaw*base.band(u,.018,.036,.061,.084)
        arch=base.squeeze(u,.035,.014)
        eye_center=u-.0315
        from_lid=y-eye_y
        if part in ('Body','Lashes'):
            # Lids and their lashes share the exact same aperture/tip field.
            d[:,1]+=a*np.tanh(from_lid/.0061)*eye+tilt*np.clip(eye_center/.020,-1,1)*eye
            d[:,0]+=-sgn*.26*a*np.clip(eye_center/.022,-1,1)*eye
            orbit=base.band(u,.010,.017,.049,.064)*base.band(y,eye_y-.026,eye_y-.013,eye_y+.013,eye_y+.026)*base.step(.104,.129,z)
            d[:,0]+=sgn*spacing*orbit
            d[:,1]+=height*orbit
        if part in ('Body','Brows'):
            d[:,1]+=brow*(bh+ba*arch+.58*height)
            d[:,0]+=sgn*(.66*spacing+w*.16*base.step(.039,.061,u))*brow
        if part in ('Body','Beard'):
            face_width=face_side*base.band(y,1.530,1.552,1.615,1.674)
            d[:,0]+=sgn*(w*face_width+j*sub)+x*cl*9.*chin
            d[:,1]+=-cl*chin-.15*j*sub-.19*lp*low+.13*hp*high
            d[:,2]+=hp*high+lp*low+cp*chin
        if part=='Body':
            n_y=1.600 if man else 1.603
            nasal=base.squeeze(y,n_y,.013)*(1-base.step(.010,.027,u))*base.step(.129,.155,z)
            bridge=base.band(y,1.593,1.606,1.637,1.657)*(1-base.step(.008,.023,u))*base.step(.127,.151,z)
            d[:,0]+=nw*np.tanh(x/.005)*nasal
            d[:,1]+=-nl*nasal
            d[:,2]+=npf*(.81*nasal+.25*bridge)
            slit=mouth-.0037*base.step(.005,.030,u)
            dl=y-slit
            lip_area=base.squeeze(dl,0.,.010)*(1-base.step(.023,.037,u))*base.step(.132,.156,z)
            outer=base.squeeze(u,.024,.014)
            thick=base.squeeze(np.abs(dl),.0046,.0039)
            d[:,0]+=sgn*mw*outer*lip_area
            d[:,1]+=lip*.66*np.tanh(dl/.0028)*thick*lip_area
            d[:,2]+=lip*.91*thick*lip_area
        return quant(d)
    if part=='Eyes':return d
    if key=='PhysiqueFaceFull':
        if part not in ('Body','Beard'):return d
        lower=face_side*base.band(y,1.521,1.548,1.589,1.615)
        edge=jaw*base.band(u,.024,.044,.061,.086)
        # Keep all eye, nose, mouth and hairline anchors intact.
        d[:,0]=sgn*(.0079*lower+.0038*edge)
        d[:,1]=-.0030*lower-.0022*edge
        d[:,2]=.0042*lower+.0018*edge
        return quant(d)
    if key=='CustomAgeLines':
        if part not in ('Body','Beard'):return d
        # Crow's feet and tear-trough live beside/below the eyes, not on
        # the moving lash rim. Nasolabial line follows the nose/cheek boundary.
        fold_path=.024+(.028-(y-mouth))*.51
        fold_band=base.band(y,mouth-.012,mouth-.004,mouth+.027,mouth+.039)
        fold=base.squeeze(u,fold_path,.00255)*fold_band*base.step(.106,.133,z)
        nasolabial_rim=base.squeeze(u,fold_path+.0039,.0030)*fold_band*base.step(.108,.133,z)
        crow=np.zeros_like(x)
        corners=base.band(u,.047,.052,.067,.077)*base.step(.082,.116,z)
        for k,rise in enumerate((-.54,.06,.58)):
            line=eye_y+rise*(u-.047)+(.0014 if k==1 else -.0011)
            crow+=(.75 if k==1 else .59)*base.squeeze(y,line,.00140)*corners
        tear_y=eye_y-.0145+.12*(u-.028)
        tear=base.squeeze(y,tear_y,.00185)*base.band(u,.017,.023,.042,.054)*main
        forehead=base.squeeze(y,1.674+.44*(x*x),.0025)*(1-base.step(.034,.064,u))*base.step(.092,.132,z)
        d[:,2]=-.00219*fold+.00057*nasolabial_rim-.00143*crow-.00108*tear-.00091*forehead
        return quant(d)
    v=v14.channel(p,sex,part,key,targets)
    if key=='CustomAge':
        # Move cheek mass and outer jaw down slightly, smooth young vs older
        # contour; the separate positive-only key supplies fine creases.
        if part not in ('Body','Beard','Lashes'):return d
        cheek=low*base.band(y,mouth+.006,mouth+.014,mouth+.032,mouth+.054)
        sub=jaw*base.band(u,.020,.041,.063,.083)
        d[:,0]=-sgn*.00225*cheek+sgn*.0022*sub
        d[:,1]=-.00385*cheek-.00335*sub
        d[:,2]=-.00325*cheek+.00165*sub
        # Existing matched lower/upper lids receive a small age-dependent
        # change on both the skin and lash mesh.
        lower=eye*base.squeeze(y,eye_y-.010,.007)
        upper=eye*base.squeeze(y,eye_y+.005,.006)
        d[:,1]+=.00149*lower-.00215*upper
        d[:,2]+=.00177*lower
        if part=='Lashes':d[:,2]*=.84
        return quant(d)
    gains={'CustomEyeShape':1.62,'CustomNose':1.33,'CustomLips':1.55,
           'CustomJaw':1.45,'CustomBrows':1.45}
    v=v*gains.get(key,1.)
    if key=='CustomNose' and part=='Body':
        # Let length/profile participate, not just nostril width.
        tip=base.squeeze(y,1.600 if man else 1.603,.018)*base.step(.138,.170,z)*(1-base.step(.010,.021,u))
        v[:,1]-=.0023*tip
        v[:,2]+=.0021*tip
    return quant(v)

def emit():
    smooth=base.normalized_normals
    def compact_normals(p,n,t,old):
        normal=smooth(p,n,t,old)
        return n+np.round((normal-n)*512.)/512.
    base.channel=channel
    base.normalized_normals=compact_normals
    base.NAMES=NAMES
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats={}
    for sex,prefix in [('Woman','Female'),('Man','Male')]:
        meta=json.loads((base.folder/sex.lower()/'source.json').read_text())
        stats[sex]=[]
        for part in (*base.PARTS,'Eyes'):
            key='Male_Beard_V6' if part=='Beard' else prefix+'_'+part
            if key not in meta:continue
            summary=base.emit(sex,part,key,meta[key])
            if summary:stats[sex].append(summary)
    (base.folder/'face-customization-v15.json').write_text(json.dumps({'names':NAMES,'stats':stats},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(base.folder/'face-identity-v15.blend'),compress=True)

if __name__=='__main__':
    emit()
