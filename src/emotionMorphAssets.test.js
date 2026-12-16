import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Group,Mesh,Points} from 'three'
import {attachEmotionMorphs,EMOTION_MORPHS} from './emotionMorphAssets.js'

const attr=(values,name='')=>Object.assign(new Float32BufferAttribute(values,3),{name})

test('loads Blender shape keys onto reordered fitted skin without replacing live mouth weights',()=>{
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',attr([2,0,0,0,0,0,1,0,0]))
  geometry.setAttribute('normal',attr([0,1,0,0,1,0,0,1,0]))
  geometry.morphAttributes.position=[attr([0,0,0,0,.01,0,0,0,0],'Mouth_Open')]
  geometry.morphTargetsRelative=true
  const body=new Mesh(geometry)
  body.name='Female_Body'
  body.morphTargetInfluences[0]=.31
  const live=body.morphTargetInfluences
  const source=new BufferGeometry()
  source.setAttribute('position',attr([1,0,0,0,0,0]))
  source.morphAttributes.position=Object.values(EMOTION_MORPHS).map(name=>attr([1,1,1,2,2,2],name))
  source.morphAttributes.normal=Object.values(EMOTION_MORPHS).map(name=>attr([.1,.1,.1,.2,.2,.2],name))
  source.morphTargetsRelative=true
  const carrier=new Points(source)
  carrier.name='FaceExpressionsWomanBody'
  const actor=new Group().add(body),shared=new Group().add(carrier)
  const untouched=new Mesh(geometry)
  untouched.name='Female_Eyes'
  actor.add(untouched)
  const api=attachEmotionMorphs(actor,shared,false)
  assert.deepEqual(api.mapped,{Body:2})
  assert.equal(untouched.geometry,geometry)
  assert.equal(body.morphTargetInfluences,live)
  assert.equal(live.length,6)
  assert.equal(live[0],.31)
  assert.equal(body.geometry.morphAttributes.position[0],geometry.morphAttributes.position[0])
  assert.deepEqual([...body.geometry.morphAttributes.position[1].array],[0,0,0,2,2,2,1,1,1])
  api.set({joy:.7,shySmile:2})
  assert.equal(live[body.morphTargetDictionary.Joy],.7)
  assert.equal(live[body.morphTargetDictionary.ShySmile],1)
  assert.equal(live[0],.31)
  api.dispose()
  assert.equal(body.geometry,geometry)
  assert.deepEqual(live,[.31])
  assert.deepEqual(body.morphTargetDictionary,{Mouth_Open:0})
})
