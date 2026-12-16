import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Uint8BufferAttribute} from 'three'
import {upperBodyGeometry} from './callAppearance.js'
test('call mesh drops only hidden geometry and keeps morph and skin semantic rows together',()=>{
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute([0,0,0,1,0,0,0,1,0,0,1.3,1,1,1.4,1,1,1.5,1],3))
  geometry.setAttribute('skinWeight',new Uint8BufferAttribute(Array.from({length:24},(_,i)=>i),4,true))
  geometry.morphAttributes.position=[new Float32BufferAttribute(Array.from({length:18},(_,i)=>i),3)]
  geometry.setIndex([0,1,2,3,4,5]);geometry.addGroup(0,3,0);geometry.addGroup(3,3,1)
  const g=upperBodyGeometry(geometry)
  assert.equal(geometry.index.count,6)
  assert.equal(g.index.count,3)
  assert.equal(g.attributes.position.count,3)
  assert.deepEqual(Array.from(g.morphAttributes.position[0].array),[9,10,11,12,13,14,15,16,17])
  assert.deepEqual(Array.from(g.attributes.skinWeight.array),[12,13,14,15,16,17,18,19,20,21,22,23])
  assert.equal(g.attributes.skinWeight.normalized,true)
  assert.deepEqual(g.groups,[{start:0,count:0,materialIndex:0},{start:0,count:3,materialIndex:1}])
})
