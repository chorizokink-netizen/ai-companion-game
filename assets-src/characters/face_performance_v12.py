"""Soft facial keys authored in Blender's mesh/shape key data.

blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_performance_v12.py -- /tmp/face-v12
"""
import sys,json
from pathlib import Path
import numpy as np
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from face_v8 import band, step, normalized_normals

NAMES=('Joy','Thought','Sadness','Surprise','ShySmile')
PARTS=('Body','Brows','Lashes','Beard','Teeth')
folder=Path(sys.argv[sys.argv.index('--')+1])

def squeeze(x,center,width):
    return np.exp(-((x-center)/width)**2)

def channel(p,sex,part,key,targets):
    x,y,z=p.T
    u=np.abs(x)
    front=step(.084,.130,z)
    is_man=sex=='Man'
    mouth=1.5609 if is_man else 1.5700
    lid=1.6339 if is_man else 1.6326
    eye=band(u,.011,.022,.044,.058)*step(.124,.139,z)
    lower=eye*squeeze(y,lid-.006,.010)*(1-step(lid,lid+.004,y))
    brow=front*band(u,.008,.017,.050,.066)*band(y,1.633,1.642,1.655,1.680)
    inner=(1-step(.021,.040,u))*brow
    outer=step(.032,.050,u)*brow
    corner=front*squeeze(u,.025 if not is_man else .030,.014)*squeeze(y,mouth-.002,.010)
    cheek=front*band(u,.020,.034,.054,.072)*squeeze(y,mouth+.029,.021)
    center=step(.136,.155,z)*(1-step(.020,.038,u))
    lip=center*squeeze(y,mouth,.010)
    dp=np.zeros_like(p)
    existing_smile=targets.get('Smile',dp.copy())
    open_mouth=targets.get('Mouth_Open',dp.copy())
    blink=targets.get('Blink_Left',dp.copy())+targets.get('Blink_Right',dp.copy())
    # Eyelid and brow motion use the same local field on the actual lid/lash and
    # eyebrow meshes. Manual offsets stay well below the fully closed blink.
    if part=='Teeth':
        # Follow the same authored lower-tooth motion; the surprise jaw opens
        # only a few millimetres and remains playable with live speech.
        return .083*open_mouth if key=='Surprise' else dp
    if key=='Joy':
        dp += existing_smile*.47
        dp[:,1]+=.0027*corner+.00125*cheek+.0008*lower+.0016*brow
        dp[:,2]+=.00070*cheek
    elif key=='Thought':
        skew=.70+.30*np.tanh(-x/.023)
        dp += blink*.068*(.72+.28*np.tanh(x[:,None]/.030))
        dp[:,0]+=-x*.052*lip*(.76+.24*skew)-np.sign(x)*.0014*inner
        dp[:,1]+=.00065*cheek*skew+.0025*brow*skew-.0029*inner
        dp[:,1]+=.00092*lip*np.tanh((mouth-y)/.004)
        dp[:,2]+=.00125*lip
    elif key=='Sadness':
        dp += blink*.072
        dp[:,0]+=-x*.044*corner-np.sign(x)*.0012*inner
        dp[:,1]+=-.0038*corner-.0009*cheek+.0051*inner-.00225*outer
        dp[:,2]+=.00065*lip-.0006*cheek
    elif key=='Surprise':
        dp += .083*open_mouth
        dp -= .066*blink
        dp[:,0]+=-x*.094*lip
        dp[:,1]+=.0047*brow+.0011*inner-.00062*lower
        dp[:,2]+=.00072*lip
    elif key=='ShySmile':
        skew=.66+.25*np.tanh(x/.022)
        dp += existing_smile*skew[:,None]*.52
        dp += blink*.09
        dp[:,1]+=(.0028*corner+.00095*cheek)*skew+.0014*brow+.00055*lower
        dp[:,2]+=.00062*cheek*skew
    if part in ('Lashes','Brows'):
        dp[:,2]*=.55
    if part=='Beard':
        # Individual beard cards remain on the same anatomical surface as skin.
        dp[:,1]*=.89
    dp=np.around(dp,5)
    dp[np.linalg.norm(dp,axis=1)<.00015]=0.
    return dp

def emit(sex,part,key,meta):
    base=folder/sex.lower()
    def read(attr,n=3,kind=np.float32):
        return np.fromfile(base/f'{key}.{attr}.bin',kind).reshape(-1,n)
    p=read('POSITION');n=read('NORMAL')
    if not len(p):return None
    indices=read('indices',kind=np.uint16 if meta['indices']=='Uint16Array' else np.uint32)
    targets={name:read(f'key_{i}') for i,name in enumerate(meta['targets']) if (base/f'{key}.key_{i}.bin').exists()}
    states=[channel(p,sex,part,name,targets) for name in NAMES]
    moving=np.any(np.array(states)!=0.,axis=(0,2))
    if not moving.any():return None
    mesh=bpy.data.meshes.new(f'FaceExpressions{sex}{part}')
    def blender_points(coords):
        return np.stack((coords[:,0],-coords[:,2],coords[:,1]),axis=1)
    mesh.from_pydata(blender_points(p[moving]).tolist(),[],[])
    ob=bpy.data.objects.new(mesh.name,mesh);bpy.context.scene.collection.objects.link(ob)
    ob['joint_hint']='Head'
    ob.shape_key_add(name='Basis',from_mix=False)
    pp=p[moving]
    pp.astype('<f4').tofile(base/f'{part}.base.bin')
    for sem,delta in zip(NAMES,states):
        keyset=ob.shape_key_add(name=sem,from_mix=False)
        coords=blender_points(pp+delta[moving])
        keyset.data.foreach_set('co',coords.ravel())
        original=blender_points(pp)
        out=np.zeros_like(coords);keyset.data.foreach_get('co',out.ravel())
        authored=out-original
        np.stack((authored[:,0],authored[:,2],-authored[:,1]),axis=1).astype('<f4').tofile(base/f'{part}.{sem}.POSITION.bin')
        nn=normalized_normals(p+delta,n,indices,p)-n
        nn[np.max(np.abs(nn),axis=1)<.0002]=0
        nn[moving].astype('<f4').tofile(base/f'{part}.{sem}.NORMAL.bin')
    norm=n[moving];norm.astype('<f4').tofile(base/f'{part}.baseNorm.bin')
    return {'part':part,'vertices':int(moving.sum()),'peakMm':{a:float(round(np.max(np.linalg.norm(d,axis=1))*1000,3)) for a,d in zip(NAMES,states)}}

if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats={}
    for sex,prefix in [('Woman','Female'),('Man','Male')]:
        meta=json.loads((folder/sex.lower()/'source.json').read_text())
        stats[sex]=[]
        for part in PARTS:
            key='Male_Beard_V6' if part=='Beard' else prefix+'_'+part
            if key not in meta:continue
            summary=emit(sex,part,key,meta[key])
            if summary:stats[sex].append(summary)
    (folder/'face-performance-v12.json').write_text(json.dumps({'names':NAMES,'stats':stats},indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(folder/'face-performance-v12.blend'),compress=True)
