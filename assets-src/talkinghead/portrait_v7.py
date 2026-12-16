"""Blender-only v7 expression sculpt and diffuse complexion finish."""
from pathlib import Path
import json
import sys
import bpy
import numpy as np
sys.path.insert(0,str(Path(__file__).parent))

V6=('callBrowKnit','callBrowLift','callHalfSmile','callSquint')
RECIPES={
 'callJoyV7':{'mouthSmileLeft':.92,'mouthSmileRight':.98,'mouthUpperUpLeft':.22,'mouthUpperUpRight':.23,
   'cheekSquintLeft':.72,'cheekSquintRight':.74,'eyeSquintLeft':.34,'eyeSquintRight':.36},
 'callSadV7':{'browInnerUp':1.08,'mouthFrownLeft':.94,'mouthFrownRight':.91,
   'mouthShrugLower':.13,'eyeSquintLeft':.18,'eyeSquintRight':.17},
 'callSurpriseV7':{'browInnerUp':.90,'browOuterUpLeft':.98,'browOuterUpRight':.93,
   'eyeWideLeft':.82,'eyeWideRight':.77,'mouthFunnel':.43,'mouthPucker':.16,'viseme_O':.22},
 'callThoughtV7':{'browDownRight':.69,'browOuterUpLeft':.54,'eyeSquintRight':.23,
   'mouthPressLeft':.67,'mouthPressRight':.60,'mouthClose':.25,'mouthLeft':.12},
}


def points(key, count):
    buf=np.empty(count*3,dtype=np.float32)
    key.data.foreach_get('co',buf)
    return buf.reshape(-1,3)


def ramp(a,b,v):
    t=np.clip((v-a)/(b-a),0,1)
    return t*t*(3-2*t)


def field(name,p,avatar,kind):
    x,y,z=p.T
    ax=np.abs(x)
    f=np.clip((-y-.086)/.035,0,1)
    g=lambda q,c,w:np.exp(-((q-c)/w)**2)
    mm=1.570 if avatar=='mira' else 1.560
    lipcorner=g(ax,.026,.008)*g(z,mm+.002,.011)*f
    browband=g(z,1.653,.019)*f
    d=np.zeros_like(p)
    if name=='callJoyV7' and kind=='skin':
        # AU6 + AU12: raised cheek pad and broad upward lip corners.
        cheek=g(ax,.044,.022)*g(z,1.601,.016)*f
        d[:,2]+=.0027*cheek+.0029*lipcorner
        d[:,1]-=.0023*cheek
        d[:,0]+=.0013*np.sign(x)*lipcorner
    if name=='callSadV7':
        if kind in ('skin','brows'):
            d[:,2]+=.0048*g(ax,.016,.013)*browband
            d[:,2]-=.0014*g(ax,.055,.014)*browband
        if kind=='skin':
            d[:,2]-=.0041*lipcorner
            d[:,0]-=.0012*np.sign(x)*lipcorner
    if name=='callSurpriseV7' and kind in ('skin','brows'):
        d[:,2]+=.0048*g(ax,.037,.026)*browband
    if name=='callSurpriseV7' and kind=='skin':
        # A rounded, slightly open mouth rather than a lifted/gritted upper lip.
        d[:,2]-=.0017*g(ax,0,.015)*g(z,mm+.008,.006)*f
        d[:,2]-=.0023*g(ax,0,.015)*g(z,mm-.007,.006)*f
    if name=='callThoughtV7':
        if kind in ('skin','brows'):
            d[:,2]-=.0032*(x<0)*g(ax,.030,.021)*browband
            d[:,2]+=.0015*(x>0)*g(ax,.039,.021)*browband
        if kind=='skin':
            center=g(ax,0,.027)*g(z,mm,.005)*f
            d[:,1]-=.0009*center
    return d


def sculpt(body,objects,cast):
    audit={}
    for o in objects:
        if o==body:kind='skin'
        elif '_Brows' in o.name:kind='brows'
        elif '_Lashes' in o.name:kind='lashes'
        else:continue
        keys=o.data.shape_keys
        if not keys:continue
        for n in V6:
            if k:=keys.key_blocks.get(n):o.shape_key_remove(k)
        count=len(o.data.vertices)
        rest=points(keys.reference_key,count)
        audit[o.name]={}
        for name,recipe in RECIPES.items():
            motion=field(name,rest,cast,kind)
            for k,amount in recipe.items():
                target=keys.key_blocks.get(k)
                if kind=='brows' and not k.startswith('brow'):continue
                if kind=='lashes' and not k.startswith('eye'):continue
                if target is not None:motion+=amount*(points(target,count)-rest)
            size=np.linalg.norm(motion,axis=1)
            motion*=ramp(.00025,.00055,size)[:,None]
            peak=float(size.max())
            if peak<.0005:continue
            blend=o.shape_key_add(name=name,from_mix=False)
            blend.data.foreach_set('co',(rest+motion).ravel())
            audit[o.name][name]={'peakMm':round(peak*1000,3),'vertices':int((size>.00043).sum())}
    assert set(audit[body.name])==set(RECIPES),audit
    return audit


def main():
    args=sys.argv[sys.argv.index('--')+1:]
    source,target=map(Path,args[:2])
    cast=target.name.split('.')[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    objects=[o for o in bpy.context.scene.objects if o.type=='MESH' and any(m.type=='ARMATURE' for m in o.modifiers)]
    body=next(o for o in objects if o.name.startswith('Skin_'))
    tone={}
    if '--moods-only' not in args:
        if cast=='mira':
            from mira_tone_v7 import apply_mira_tone
            tone=apply_mira_tone(body,arm,objects,target.parent)
        else:
            from marko_tone_v7 import apply_marko_tone
            tone=apply_marko_tone(body,arm,objects,target.parent)
    audit={'morphs':sculpt(body,objects,cast),'tone':tone}
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*objects,arm]:o.select_set(True)
    bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
        export_animations=False,export_try_sparse_sk=True,export_morph=True,export_morph_normal=False,
        export_morph_tangent=False,export_yup=True)
    target.with_suffix('.metrics.json').write_text(json.dumps(audit,indent=2)+'\n')

if __name__=='__main__':main()
