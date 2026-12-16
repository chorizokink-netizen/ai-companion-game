"""Readable but anatomically restrained v13 facial shape keys.
The original rigs, fitted skin, blink and speech shapes do not change.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_performance_v13.py -- FACE_WORK
"""
import sys,json
import numpy as np
from pathlib import Path
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parent))
import face_performance_v12 as base

def channel(p,sex,part,key,targets):
    x,y,z=p.T
    u=np.abs(x)
    front=base.step(.084,.130,z)
    is_man=sex=='Man'
    mouth=1.5609 if is_man else 1.5700
    lid=1.6339 if is_man else 1.6326
    eye=base.band(u,.011,.022,.044,.058)*base.step(.124,.139,z)
    lower=eye*base.squeeze(y,lid-.006,.010)*(1-base.step(lid,lid+.004,y))
    brow=front*base.band(u,.008,.017,.050,.066)*base.band(y,1.633,1.642,1.655,1.680)
    inner=base.squeeze(u,.018,.012)*brow
    outer=base.step(.032,.050,u)*brow
    corner=front*base.squeeze(u,.025 if not is_man else .030,.014)*base.squeeze(y,mouth-.002,.010)
    cheek=front*base.band(u,.020,.034,.054,.072)*base.squeeze(y,mouth+.029,.021)
    center=base.step(.136,.155,z)*(1-base.step(.020,.038,u))
    lip=center*base.squeeze(y,mouth,.010)
    dp=np.zeros_like(p)
    existing_smile=targets.get('Smile',dp.copy())
    open_mouth=targets.get('Mouth_Open',dp.copy())
    blink=targets.get('Blink_Left',dp.copy())+targets.get('Blink_Right',dp.copy())
    if part=='Teeth':
        # Speech premixes a tiny lower-row slide; at a wider visible jaw
        # aperture the fitted rows need enough separation to show real mouth
        # cavity, rather than a single white closed-looking band of teeth.
        if key=='Surprise':
            dp=.88*open_mouth
            dp[:,2]-=.0011*base.step(.0004,.007,-open_mouth[:,1])
        return dp
    if key=='Joy':
        # Zygomatic smile plus cheek-driven happy squint, not lips alone.
        dp += existing_smile*.72
        dp += blink*.12
        dp[:,0]+=np.sign(x)*.00265*corner
        dp[:,1]+=.0041*corner+.00315*cheek+.00245*lower+.00075*brow
        dp[:,2]+=.00145*cheek
    elif key=='Thought':
        # Lip press acts in opposite directions above/below the real slit.
        # The single raised eyebrow and narrower lip read ahead of iris aim.
        skew=.54+.46*np.tanh(-x/.022)
        dp += blink*.10*(.70+.30*np.tanh(x[:,None]/.030))
        dp[:,0]+=-x*.092*lip*(.76+.24*skew)-np.sign(x)*.00145*inner
        dp[:,1]+=.0044*brow*skew-.0030*inner
        dp[:,1]+=.00162*lip*np.tanh((mouth-y)/.004)
        dp[:,2]+=.0010*lip
    elif key=='Sadness':
        dp += blink*.096
        dp[:,0]+=-x*.046*corner-np.sign(x)*.00172*inner
        # The inner brow rises to a clear apex; outer brows/cheeks relax.
        dp[:,1]+=-.0062*corner-.0015*cheek+.0089*inner-.00272*outer
        dp[:,2]+=.00048*lip-.00072*cheek
    elif key=='Surprise':
        # Open at the jaw rather than peeling the lips or opening large
        # white gaps around the irises. Brows lift across their own arc.
        dp += .295*open_mouth
        dp -= .062*blink
        dp[:,0]+=-x*.115*lip
        dp[:,1]+=.0069*brow+.0011*inner-.00062*lower
        dp[:,2]+=.00065*lip
    elif key=='ShySmile':
        skew=.49+.46*np.tanh(x/.019)
        dp += existing_smile*skew[:,None]*.36
        dp += blink*.13
        dp[:,1]+=(.0028*corner+.00114*cheek)*skew+.00063*brow+.00066*lower
        dp[:,2]+=.00058*cheek*skew
    if part in ('Lashes','Brows'):
        dp[:,2]*=.55
    if part=='Beard':
        dp[:,1]*=.93
    dp=np.around(dp,5)
    dp[np.linalg.norm(dp,axis=1)<.00015]=0.
    return dp

def emit():
    # Normal deltas are quantised on the Blender side to subpixel 1/2048
    # steps. This improves the lossless mobile meshopt kernel's compression;
    # neither base normals nor original shape keys are quantised or modified.
    smooth=base.normalized_normals
    def compact_normals(p,n,t,old):
        normal=smooth(p,n,t,old)
        return n+(np.round((normal-n)*2048.)/2048.)
    base.channel=channel
    base.normalized_normals=compact_normals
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
    # The v12 pack loader/channel names are intentionally stable.
    (base.folder/'face-performance-v12.json').write_text(json.dumps({'names':base.NAMES,'stats':stats},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(base.folder/'face-performance-v13.blend'),compress=True)

if __name__=='__main__':
    emit()
