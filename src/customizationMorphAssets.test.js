import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,AnimationMixer,BufferGeometry,Float32BufferAttribute,Group,Mesh,NumberKeyframeTrack,Points} from 'three'
import {attachEmotionMorphs} from './emotionMorphAssets.js'
import {attachCustomizationMorphs,CUSTOM_FACE_MORPHS} from './customizationMorphAssets.js'

const attr=(values,name='')=>Object.assign(new Float32BufferAttribute(values,3),{name})

function buildFixture(){
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',attr([2,0,0,0,0,0,1,0,0]))
  geometry.setAttribute('normal',attr([0,1,0,0,1,0,0,1,0]))
  geometry.morphAttributes.position=[attr([0,0,0,0,.01,0,0,0,0],'Mouth_Open')]
  geometry.morphTargetsRelative=true
  const body=new Mesh(geometry)
  body.name='Female_Body'
  body.morphTargetInfluences[0]=.31
  const normal=attr([0,.1,0,0,.2,0])
  function pack(id,keys){
    const g=new BufferGeometry()
    g.setAttribute('position',attr([1,0,0,0,0,0]))
    g.morphAttributes.position=keys.map(name=>attr([1,1,1,2,2,2],name))
    g.morphAttributes.normal=keys.map(()=>normal)
    const p=new Points(g)
    p.name=id
    return new Group().add(p)
  }
  return {geometry,body,actor:new Group().add(body),live:body.morphTargetInfluences,
    customize:pack('FaceCustomizationWomanBody',Object.values(CUSTOM_FACE_MORPHS)),
    express:pack('FaceExpressionsWomanBody',['Joy'])}
}

test('signed face customization and emotion morphs coexist and can unload in either order',()=>{
  for(const order of ['expressions-first','customization-first']){
    const {geometry,body,actor,live,customize,express}=buildFixture()
    let style,emotion
    if(order==='expressions-first'){
      emotion=attachEmotionMorphs(actor,express)
      emotion.set({joy:.76})
      style=attachCustomizationMorphs(actor,customize)
    }else{
      style=attachCustomizationMorphs(actor,customize)
      emotion=attachEmotionMorphs(actor,express)
      emotion.set({joy:.76})
    }
    style.set({jaw:-.83,nose:1.75,age:-2})
    assert.equal(body.morphTargetInfluences,live)
    assert.equal(live.length,8)
    assert.equal(live[0],.31)
    assert.equal(live[body.morphTargetDictionary.CustomJaw],-.83)
    assert.equal(live[body.morphTargetDictionary.CustomNose],1)
    assert.equal(live[body.morphTargetDictionary.CustomAge],-1)
    assert.equal(live[body.morphTargetDictionary.Joy],.76)
    assert.deepEqual([...body.geometry.morphAttributes.position[body.morphTargetDictionary.CustomJaw].array],[0,0,0,2,2,2,1,1,1])
    if(order==='expressions-first'){
      emotion.dispose()
      assert.equal(live[body.morphTargetDictionary.CustomJaw],-.83)
      style.dispose()
    }else{
      style.dispose()
      assert.equal(live[body.morphTargetDictionary.Joy],.76)
      emotion.dispose()
    }
    assert.equal(body.geometry,geometry)
    assert.deepEqual(live,[.31])
    assert.deepEqual(body.morphTargetDictionary,{Mouth_Open:0})
  }
})

test('identity presets are exclusive and age creases appear only above the neutral age',()=>{
  const {body,actor,live}=buildFixture()
  const labels=[...Object.values(CUSTOM_FACE_MORPHS),'CustomAgeLines','PhysiqueFaceFull',
    'Identity1','Identity2','Identity3','Identity4']
  const g=new BufferGeometry()
  g.setAttribute('position',attr([1,0,0,0,0,0]))
  g.morphAttributes.position=labels.map(name=>attr([1,1,1,2,2,2],name))
  const p=new Points(g)
  p.name='FaceCustomizationWomanBody'
  const style=attachCustomizationMorphs(actor,new Group().add(p))
  style.set({identity:4,age:-.8,fullness:.65,jaw:-.31})
  const at=key=>live[body.morphTargetDictionary[key]]
  assert.equal(at('Identity4'),1)
  assert.equal(at('Identity1'),0)
  assert.equal(at('CustomAge'),-.8)
  assert.equal(at('CustomAgeLines'),0)
  assert.equal(at('PhysiqueFaceFull'),.65)
  assert.equal(at('CustomJaw'),-.31)
  style.set({identity:1,age:.8,fullness:-.4,nose:-1})
  assert.equal(at('CustomNose'),-.70)
  assert.equal(at('Identity1'),1)
  assert.equal(at('Identity4'),0)
  assert.equal(at('CustomAgeLines'),.8)
  assert.equal(at('PhysiqueFaceFull'),-.4)
  style.set({identity:55})
  assert.equal(at('Identity1'),0)
  style.dispose()
})

test('restores signed customization after a GLTF whole-array animation samples the appended slots',()=>{
  const {body,actor,live,customize}=buildFixture()
  const mixer=new AnimationMixer(actor)
  const track=new NumberKeyframeTrack('Female_Body.morphTargetInfluences',[0,1],[.12,.73])
  mixer.clipAction(new AnimationClip('idle',1,[track])).play()
  mixer.update(.10)
  const style=attachCustomizationMorphs(actor,customize)
  style.set({jaw:-.65,age:.8,nose:.45})
  const customAge=body.morphTargetDictionary.CustomAge
  assert.equal(live[customAge],.8)
  for(const sample of [.23,.13,.29]){
    mixer.update(sample)
    assert.notEqual(live[customAge],.8,'Three wrote into an appended slot')
    const animated=live[0]
    style.restore()
    assert.equal(live[0],animated,'restore must not change authored speech or blink')
    assert.equal(live[customAge],.8)
    assert.equal(live[body.morphTargetDictionary.CustomJaw],-.65)
    assert.equal(live[body.morphTargetDictionary.CustomNose],.45)
  }
  style.dispose()
})

test('male MPFB2 ends activate independent official targets with positive weights',()=>{
  const {body,actor,live}=buildFixture()
  body.name='Male_Body'
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',attr([1,0,0,0,0,0]))
  const keys=['CustomNose','CustomNoseNeg','CustomAge','CustomAgeNeg','CustomAgeLines','Identity2']
  geometry.morphAttributes.position=keys.map((name,i)=>attr([i+1,0,0,0,0,0],name))
  const carrier=new Points(geometry)
  carrier.name='FaceCustomizationManBody'
  const style=attachCustomizationMorphs(actor,new Group().add(carrier),true)
  const get=key=>live[body.morphTargetDictionary[key]]
  style.set({identity:0,nose:0,age:0})
  assert(keys.every(name=>get(name)===0))
  style.set({identity:2,nose:-1,age:.4})
  assert.equal(get('CustomNose'),0)
  assert.equal(get('CustomNoseNeg'),1)
  assert.equal(get('CustomAge'),.4)
  assert.equal(get('CustomAgeNeg'),0)
  assert.equal(get('CustomAgeLines'),.4)
  assert.equal(get('Identity2'),1)
  style.set({nose:.65,age:-.7})
  assert.equal(get('CustomNose'),.65)
  assert.equal(get('CustomNoseNeg'),0)
  assert.equal(get('CustomAge'),0)
  assert.equal(get('CustomAgeNeg'),.7)
  assert.equal(get('CustomAgeLines'),0)
  style.dispose()
})
