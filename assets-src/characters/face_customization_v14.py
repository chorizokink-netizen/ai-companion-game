"""Six bounded, additive appearance shape keys on both fitted Blender heads.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_customization_v14.py -- FACE_WORK
Signed [-1,1] inputs describe two directions from the shipped neutral head.
"""
import json
import sys
from pathlib import Path
import bpy
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parent))
import face_performance_v12 as base

NAMES=('CustomEyeShape','CustomNose','CustomLips','CustomJaw','CustomBrows','CustomAge')

def channel(p,sex,part,key,targets):
    x,y,z=p.T
    u=np.abs(x)
    side=np.sign(x)
    man=sex=='Man'
    mouth=1.5609 if man else 1.5700
    eye_y=1.6332 if man else 1.6325
    main=base.step(.084,.130,z)
    eye_front=base.step(.118,.142,z)
    eye=base.band(u,.011,.021,.044,.058)*base.band(y,1.606,1.623,1.641,1.651)*eye_front
    brow_center=1.645+(.0045*base.squeeze(u,.035,.020))-(.0045*base.step(.046,.060,u))
    brow=main*base.band(u,.009,.018,.052,.065)*base.band(y,1.631,1.639,1.662,1.684)
    nose_x=base.band(u,.000,.004,.013,.028)
    muzzle=base.band(y,mouth-.028,mouth-.013,mouth+.014,mouth+.028)*main
    mandible=base.band(y,1.477 if man else 1.490,1.511,1.549,1.584)*base.band(z,.044,.078,.147,.175)
    delta=np.zeros_like(p)
    if part=='Teeth':
        if key=='CustomJaw':
            lower=base.step(.0004,.007,-targets.get('Mouth_Open',delta)[:,1])
            delta[:,0]=x*.137*lower
            delta[:,1]=-.0018*lower
            delta[:,2]=.0015*lower
        return delta
    if key=='CustomEyeShape':
        # Negative = long almond; positive = rounder, vertically wider
        # aperture. Keep lateral canthi tied to the actual lids/lashes.
        outer=base.step(.035,.052,u)
        delta[:,0]=-side*(u-.032)*.115*eye
        delta[:,1]=((y-eye_y)*.28-.0016*outer)*eye
        delta[:,2]=.00082*eye
    elif key=='CustomNose':
        if part!='Body':return delta
        wing=base.squeeze(y,1.600 if man else 1.603,.013)*nose_x*base.step(.125,.151,z)
        bridge=base.band(y,1.586,1.601,1.635,1.657)*(1-base.step(.009,.025,u))*base.step(.121,.150,z)
        tip=base.squeeze(y,1.600 if man else 1.602,.009)*(1-base.step(.010,.022,u))*base.step(.153,.167 if not man else .160,z)
        # Negative narrows/softens; positive gives a fuller, projecting tip.
        delta[:,0]=side*.0044*wing
        delta[:,1]=-.00165*tip
        delta[:,2]=.0064*tip+.00275*bridge
    elif key=='CustomLips':
        if part in ('Lashes','Brows','Beard'):return delta
        slit=mouth-.0040*base.step(.006,.029,u)
        remaining=y-slit
        contour=base.squeeze(remaining,.0,.009)*(1-base.step(.023,.037,u))*base.step(.134,.155,z)
        thickness=base.squeeze(np.abs(remaining),.0050,.0036)
        delta[:,0]=side*.00155*base.squeeze(u,.021,.012)*contour
        # Increase vermilion volume without forcing the closed lip line open.
        delta[:,1]=.0031*np.tanh(remaining/.0028)*thickness*contour
        delta[:,2]=.00365*thickness*contour
    elif key=='CustomJaw':
        if part in ('Lashes','Brows'):return delta
        square=mandible*base.band(u,.013,.039,.057,.086)
        chin=mandible*(1-base.step(.024,.043,u))*base.step(.091,.142,z)*(1-base.step(1.528,1.559,y))
        # Preserve neck width; the side jaw and chin carry the square change.
        delta[:,0]=side*(.0069*square+.0018*chin*base.step(.003,.019,u))
        delta[:,1]=-.0031*square-.0043*chin
        delta[:,2]=.0042*chin
    elif key=='CustomBrows':
        if part in ('Lashes','Beard'):return delta
        arch=base.squeeze(u,.036,.014)
        delta[:,1]=(.0059*arch-.0017*(1-arch))*brow
        delta[:,1]+=.22*(y-brow_center)*brow
        delta[:,0]=side*.0021*base.step(.029,.053,u)*brow
        delta[:,2]=.0010*arch*brow
    elif key=='CustomAge':
        # 25–45 is subtle: mild lower-lid heaviness, cheek volume down,
        # localized nasolabial and forehead crease geometry. No textures.
        lower=eye*base.squeeze(y,eye_y-.011,.007)
        upper=eye*base.squeeze(y,eye_y+.005,.006)
        cheek=main*base.band(u,.016,.034,.064,.079)*base.band(y,mouth+.003,mouth+.015,mouth+.041,mouth+.066)
        jaw=mandible*base.band(u,.021,.040,.060,.086)*base.step(.062,.103,z)
        taper=base.band(y,mouth-.006,mouth+.003,mouth+.030,mouth+.042)
        fold_path=.028+(.023-(y-mouth))*.42
        folds=base.squeeze(u,fold_path,.0029)*taper*base.step(.106,.133,z)
        forehead=base.squeeze(y,1.678,.0035)*(1-base.step(.041,.060,u))*base.step(.092,.13,z)
        delta[:,0]=-side*.00175*cheek+side*.00145*jaw
        delta[:,1]=-.00255*cheek-.00235*jaw+.0011*lower-.00194*upper
        delta[:,2]=-.00235*cheek+.00165*lower-.0010*folds-.00075*forehead+.00155*jaw
    if part=='Lashes':
        delta[:,2]*=.84
    if part=='Beard':
        delta[:,1]*=.95
    delta=np.round(delta*32768.)/32768.
    delta[np.linalg.norm(delta,axis=1)<.00015]=0.
    return delta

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
        for part in base.PARTS:
            key='Male_Beard_V6' if part=='Beard' else prefix+'_'+part
            if key not in meta:continue
            summary=base.emit(sex,part,key,meta[key])
            if summary:stats[sex].append(summary)
    (base.folder/'face-customization-v14.json').write_text(json.dumps({'names':NAMES,'stats':stats},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(base.folder/'face-customization-v14.blend'),compress=True)

if __name__=='__main__':
    emit()
