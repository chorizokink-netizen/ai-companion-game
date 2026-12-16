import test from 'node:test'
import assert from 'node:assert/strict'
import {apparentAge,facePresets,facialFields,heightScale,matchingFacePreset,normalizeAppearance,skinTones,usesAppearanceCarrier,usesFaceMorphs} from './avatarCustomization.js'

test('legacy avatars keep their skin swatch and get neutral face, height and build',()=>{
  const legacy=normalizeAppearance({skin:'#663c32'})
  assert.equal(legacy.skin,'#6c4638')
  assert.equal(legacy.beard,'stubble')
  assert.equal(normalizeAppearance({beard:'shaved'}).beard,'shaved')
  assert.equal(legacy.height,175)
  assert.equal(legacy.physique,'standard')
  assert.equal(usesFaceMorphs(legacy.face),false)
  assert.equal(usesFaceMorphs({...legacy.face,identity:3}),true)
  assert.equal(usesAppearanceCarrier(legacy),false)
  assert.equal(usesAppearanceCarrier({...legacy,physique:'full'}),true)
  assert.equal(usesAppearanceCarrier({...legacy,physique:'lean'}),true)
  assert.equal(skinTones.length,6)
})
test('untrusted profile fields clamp independently and never manufacture a default morph load',()=>{
  assert.deepEqual(normalizeAppearance({face:{jaw:-4,age:6,brows:NaN},height:200,physique:'invalid'}),{
    face:{eyeShape:0,nose:0,lips:0,jaw:-1,brows:0,age:1,identity:0},height:184,physique:'standard',skin:'#c38e76',beard:'stubble',
  })
  assert.equal(heightScale(166),166/175)
  assert.equal(heightScale(184),184/175)
  assert.equal(heightScale(undefined),1)
  assert.equal(normalizeAppearance({height:'184'}).height,175)
})
test('five presets each span adult ages with distinct shape-key mixes',()=>{
  for(const gender of ['female','male']){
    const presets=facePresets(gender)
    assert.equal(presets.length,5)
    assert.equal(new Set(presets.map(JSON.stringify)).size,5)
    for(const [i,preset] of presets.entries()){
      assert.equal(matchingFacePreset(gender,preset),i)
      assert.equal(preset.identity,i)
      assert.ok(apparentAge(preset)>=25&&apparentAge(preset)<=45)
      for(const field of facialFields)assert.ok(Math.abs(preset[field])<=1)
    }
    assert.equal(matchingFacePreset(gender,{...presets[2],jaw:.966}),-1)
  }
})
