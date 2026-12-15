"""Generate the asset manifest from verified GLBs; run after meshopt encoding."""
from pathlib import Path
import struct, json, hashlib
repo=Path(__file__).resolve().parents[1]
models=repo/'public/models'
metrics=json.loads((repo/'assets-src/avatar-metrics.json').read_text())
room=json.loads((repo/'assets-src/room-metadata.json').read_text())
ACTOR_CLIPS=('idle','talk','walk','sit_sofa','watch_movie','cook','paint','board_game','drink_tea','wave')
def glb(name):
    b=(models/name).read_bytes()
    assert len(b)<=8_000_000 and b[:4]==b'glTF'
    j=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
    assert 'EXT_meshopt_compression' in j['extensionsRequired']
    return j
def material_slots(j,n):
    m=next(x['mesh'] for x in j['nodes'] if x.get('name')==n and 'mesh' in x)
    return list(dict.fromkeys(j['materials'][p['material']]['name'] for p in j['meshes'][m]['primitives']))
def morphs(j,n):
    m=next(x['mesh'] for x in j['nodes'] if x.get('name')==n and 'mesh' in x)
    return j['meshes'][m]['extras']['targetNames']
def targets(j,animation):
    return [j['nodes'][ch['target']['node']]['name'] for ch in animation['channels'] if ch['target']['path']=='weights']
actors={}
for key,g,p in [('woman','F','Female'),('man','M','Male')]:
    uri=key+'.glb'; j=glb(uri); body=p+'_Body'
    assert set(a['name'] for a in j['animations'])==set(ACTOR_CLIPS) and len(j['animations'])==10
    assert len(j['skins'])==1 and metrics[g]['maxActive'] <= 30000
    assert metrics[g]['maxRuntimeActive'] <= 30000
    morph_names=morphs(j,body)
    face={t:morphs(j,t) for t in dict.fromkeys(t for a in j['animations'] for t in targets(j,a))}
    h_uri='hair-'+key+'.glb'; h=glb(h_uri)
    variant={}
    for style in ('home','sweater','formal','sport'):
        o_uri=f'outfit-{key}-{style}.glb';o=glb(o_uri)
        n=f'Outfit_{g}_{style}'; skin=f'Skin_{g}_{style}'
        assert morphs(o,skin)==morph_names,(skin,morphs(o,skin),morph_names)
        variant[style]={'file':o_uri,'mesh':n,'fittedSkinMesh':skin,'colorSlots':material_slots(o,n)}
    lengths={}
    for ai in j['animations']:
        lengths[ai['name']]=round(max(j['accessors'][s['input']]['max'][0] for s in ai['samplers']),4)
    actors[key]={'file':uri,'rig':'CompanionRig','jointCount':len(j['skins'][0]['joints']),
                 'bodyMesh':body,'skinColorSlots':material_slots(j,body),'facialMorphsByMesh':face,
                 'clipDurationsSeconds':lengths,'maxActiveTriangles':metrics[g]['maxActive'],
                 'runtimeHairCardTriangles':metrics[g]['runtimeHair'],'maxRuntimeActiveTriangles':metrics[g]['maxRuntimeActive'],
                 'default':{'hair':'bob' if key=='woman' else 'crop','outfit':'home'},
                 'hairPack':h_uri,
                 'hairStyles':{s.lower():{'mesh':n,'colorSlots':material_slots(h,n)}
                               for s in ('Crop','Sweep','Bob','Tied')
                               for n in [f'Hair_{g}_{s}']},'outfits':variant}
assert room['triangles']<=60000
region=glb(room['file'])
assert set(room['anchors'])<={a.get('name') for a in region['nodes']}
assert all('TEXCOORD_1' in p['attributes'] for m in region['meshes'] for p in m['primitives'])
room['anchors']['Anchor_BoardGame']['interaction']='board_game'
room['lightmap']['flipY']=False
if (models/'window-evening.webp').exists():
    room['windowView']={'file':'window-evening.webp','colorSpace':'srgb','dimensions':[696,478]}
proproles={'drink_tea':'Prop_TeaCup','cook':'Prop_CookingSpoon','paint':'Prop_PaintBrush','board_game':'Prop_BoardPawn'}
props=glb('interaction-props.glb')
assert set(proproles.values())<={n.get('name') for n in props['nodes']}
manifest={'schemaVersion':1,'format':'glTF 2.0 GLB','meshCompression':'EXT_meshopt_compression','units':'meters','upAxis':'+Y','forwardAxis':'+Z',
          'textureMaxDimension':1024,'maxFileBytes':8000000,'rootMotion':'in-place',
          'walkGroundSpeedMetersPerSecond':.79,'animations':list(ACTOR_CLIPS),'characters':actors,'room':room,
          'interactionProps':{'file':'interaction-props.glb','meshesByClip':proproles,'gripBone':'R_Hand'},
          'files':{p.name:{'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
                   for p in sorted(models.iterdir()) if p.suffix in ('.glb','.png','.webp')}}
(models/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
