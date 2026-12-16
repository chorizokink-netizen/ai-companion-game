"""Bake exact official CC0 MPFB2 facial targets onto the existing game rig.

Blender -- WORK FACE-MAP.npz ATTACHMENTS.npz OFFICIAL-ZIP-DIRECTORY [SAVE.blend]
Input and output arrays use glTF coordinates (+Y up, +Z forwards).
"""
import bpy
import hashlib
import json
import numpy as np
from pathlib import Path
import sys
import zipfile
from mathutils.kdtree import KDTree

work,facemap,attachment,archive=map(Path,sys.argv[sys.argv.index('--')+1:][:4])
args=sys.argv[sys.argv.index('--')+1:]
sys.path.insert(0,str(Path(__file__).resolve().parent))
from face_v8 import normalized_normals

pins={
 'faceunits01':('d113107bd7eb59f3af4df6fc0ec29bfcc593f496d0b336aec14f086a80ce7146','faceunits'),
 'visemes02':('a69ab6fb95ddd5f56f70acc7e859f5f9c6ae613c527d577ea1571eff2183d29e','visemes'),
}
packs={}
licenses={}
for name,(sha,directory) in pins.items():
    p=archive/(name+'.zip')
    if hashlib.sha256(p.read_bytes()).hexdigest()!=sha:
        raise ValueError('Unpinned input pack '+name)
    packs[directory]=(zipfile.ZipFile(p),name)
used={}
def read_target(name):
    family='visemes' if name.startswith('viseme_') else 'faceunits'
    zipped,pack=packs[family]
    catalog=json.loads(zipped.read('packs/'+pack+'.json'))
    asset=catalog[name]
    if asset['license']!='CC0':raise ValueError('Non-CC0 mesh target '+name)
    file='targets/'+family+'/'+name+'.target'
    b=zipped.read(file)
    used[name]={'pack':pack,'path':file,'sha256':hashlib.sha256(b).hexdigest(),
                'license':'CC0-1.0','author':asset.get('author','')}
    result=np.zeros((19158,3),dtype=np.float64)
    for line in b.decode().splitlines():
        p=line.split()
        if p and not p[0].startswith('#'):
            result[int(p[0])]=list(map(float,p[1:4]))
    # Official targets dt follow OBJ X/Y/Z in metric decimetres.
    return result*.1

live={
 'Blink_Left':{'eyeBlinkLeft':1.},
 'Blink_Right':{'eyeBlinkRight':1.},
 'Mouth_Open':{'viseme_aa':1.},
 'Mouth_Wide':{'viseme_E':.82},
 'Mouth_Round':{'viseme_O':.82},
 'Smile':{'mouthSmileLeft':.55,'mouthSmileRight':.55},
}
# MPFB2 face units are designed to mix like regular Blender shape keys;
# these five app moods only weight the official units, never sculpt vertices.
emote={
 'Joy':{'mouthSmileLeft':.64,'mouthSmileRight':.64,
        'cheekSquintLeft':.43,'cheekSquintRight':.43,'jawOpen':.105},
 'Thought':{'browOuterUpLeft':.54,'browDownRight':.22,
            'eyeSquintRight':.16,'mouthPressLeft':.46,'mouthPressRight':.37},
 'Sadness':{'browInnerUp':.62,'browDownLeft':.19,'browDownRight':.19,
            'mouthFrownLeft':.56,'mouthFrownRight':.56},
 'Surprise':{'browInnerUp':.49,'browOuterUpLeft':.48,'browOuterUpRight':.48,
             'eyeWideLeft':.43,'eyeWideRight':.43,'jawOpen':.36,
             'mouthFunnel':.12},
 'ShySmile':{'mouthSmileLeft':.49,'mouthSmileRight':.25,
             'mouthDimpleLeft':.19,'cheekSquintLeft':.25,'cheekSquintRight':.22}
}
source={name:read_target(name) for name in sorted({s for v in [*live.values(),*emote.values()] for s in v})}
profiles={name:sum(source[s]*w for s,w in unit.items()) for name,unit in {**live,**emote}.items()}
face=np.load(facemap)
extra=np.load(attachment)
live_by_part={p:list(live) for p in ('Body','Lashes','Beard_V6')}
live_by_part.update(Teeth=['Mouth_Open','Mouth_Wide','Mouth_Round'],Brows=[])
for part in ('Lashes','Teeth','Brows'):
    assert part+'_tri' in extra and part+'_weights' in extra, 'Missing ' + part + ' stock helper registration'

def vectors(directory,name,dtype='<f4'):
    return np.fromfile(directory/(name+'.bin'),dtype).reshape(-1,3)
def write(directory,name,data):
    data.astype('<f4').tofile(directory/(name+'.bin'))
def local(p):return np.column_stack((p[:,0],-p[:,2],p[:,1]))
def gltf(p):return np.column_stack((p[:,0],p[:,2],-p[:,1]))
def applicable(part,arr):
    if part in ('Body','Beard_V6'):
        stem='body' if part=='Body' else 'beard'
        ids,weights, gain=face[stem+'_ids'],face[stem+'_weights'],face[stem+'_gain']
        return np.sum(arr[ids]*weights[...,None],axis=1)*gain[:,None]
    return np.sum(arr[extra[part+'_tri']]*extra[part+'_weights'][...,None],axis=1)

primary={}
report={'carriers':[],'files':{},'sources':used,'liveRecipe':live,'emotionsRecipe':emote}
inputs=json.loads((work/'performance-input.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
for run in inputs:
    file=run['file']
    for entry in run['entries']:
        part=entry['part']
        directory=Path(entry['dir'])
        p=vectors(directory,'POSITION')
        n=vectors(directory,'NORMAL')
        tri=vectors(directory,'INDEX','<u4')
        if file=='man.glb':
            if part in ('Beard_V6','Body'):
                stem='body' if part=='Body' else 'beard'
                expect=face['new_'+stem]
                if len(expect)!=len(p) or np.max(np.abs(expect-p))>2.e-6:
                    raise ValueError('Unregistered source body '+part)
            if part in ('Teeth','Lashes','Brows'):
                assert len(extra[part+'_tri'])==len(p)
            keyed={name:applicable(part,arr) for name,arr in profiles.items()}
            if part=='Body':
                # Fitted wardrobes use the same head but may slice away
                # vertices below the collar; keep exact bind correspondence.
                kd=KDTree(len(p))
                for i,v in enumerate(p):kd.insert(v,i)
                kd.balance()
            primary[part]=keyed
        else:
            assert part=='Body'
            rows=[kd.find(v)[1:] for v in p]
            i=np.array([i for i,d in rows]);d=np.array([d for i,d in rows])
            use=(d<.000015)
            keyed={name:primary[part][name][i]*use[:,None] for name in live}
            if np.count_nonzero(use&(p[:,1]>1.54))<300:
                raise ValueError('Wardrobe face does not match official neutral: '+entry['id'])
        geom=bpy.data.meshes.new(entry['id']+' geometry')
        geom.from_pydata(local(p).tolist(),[],tri.tolist());geom.update()
        ob=bpy.data.objects.new(('Base ' if file=='man.glb' else file+' ')+entry['id'],geom)
        bpy.context.scene.collection.objects.link(ob)
        root=ob.shape_key_add(name='Basis',from_mix=False)
        neutral=np.zeros_like(p)
        root.data.foreach_get('co',neutral.ravel())
        stage={}
        for name in list(live_by_part[part])+ (list(emote) if file=='man.glb' else []):
            shp=ob.shape_key_add(name=name,from_mix=False)
            # Tiny sub-30µm samples are removed for pack weight only.
            a=keyed[name].copy()
            a[np.linalg.norm(a,axis=1)<.000030]=0
            moved=np.any(a!=0,axis=1)
            a=np.around(a*40000.)/40000.
            shp.data.foreach_set('co',local(p+a).ravel())
            shp.value=0.
            result=np.zeros_like(p);shp.data.foreach_get('co',result.ravel())
            delta=gltf(result-neutral)
            pn=normalized_normals(p+delta,n,tri,p)-n
            pn=np.rint(pn*512.)/512.
            # Clip compression limits only on angular changes, not pose
            # displacements. Flat zero shape stays exactly unchanged.
            if name in live:
                write(directory,name+'.POSITION',delta)
                write(directory,name+'.NORMAL',pn)
            else:
                stage[name]=(delta,pn)
            report['files'].setdefault(file,{}).setdefault(part,{})[name]={
                'moved':int(moved.sum()),'peakMm':round(1000*float(np.max(np.linalg.norm(delta,axis=1))),3)}
        if file=='man.glb':
            nonzero=np.logical_or.reduce([np.any(np.abs(d)>1.e-8,axis=1)|np.any(np.abs(dn)>1.e-8,axis=1) for d,dn in stage.values()])
            if np.any(nonzero):
                tag='Beard' if part=='Beard_V6' else part
                d=work/'carriers'/tag;d.mkdir(parents=True,exist_ok=True)
                write(d,'POSITION',p[nonzero])
                for name,(delta,nr) in stage.items():
                    write(d,name+'.POSITION',delta[nonzero])
                    write(d,name+'.NORMAL',nr[nonzero])
                report['carriers'].append({'part':tag,'vertices':int(nonzero.sum())})

if len(args)>4:
    bpy.ops.wm.save_as_mainfile(filepath=args[4],compress=True)
for directory,(z,n) in packs.items():z.close()
(work/'performance.json').write_text(json.dumps(report,indent=2)+'\n')
