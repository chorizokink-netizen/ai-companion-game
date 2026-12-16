import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Uint8BufferAttribute} from 'three'
import {applyCallSurface,upperBodyGeometry} from './callAppearance.js'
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

test('Blender rest patch keeps original morph registration and the closed lid contact',()=>{
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute([-.02,1.64,.13,.02,1.64,.13,0,1.60,.14],3))
  geometry.setAttribute('normal',new Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3))
  geometry.setIndex([0,1,2])
  geometry.morphAttributes.position=[
    new Float32BufferAttribute([0,-.006,0,0,0,0,0,0,0],3),
    new Float32BufferAttribute([0,0,0,0,-.006,0,0,0,0],3)]
  const map={Blink_Left:0,Blink_Right:1}
  const g=applyCallSurface(geometry,{vertices:3,delta:[0,0,250,0,0,10,0,250,0,2,0,0,0,0,0,0,0,-100]},map)
  const base=geometry.attributes.position.getY(0)
  assert.ok(Math.abs(g.attributes.position.getY(0)-base-.0025)<1e-6)
  assert.equal(g.attributes.callRestPosition.getY(0),base)
  assert.ok(Math.abs(g.attributes.position.getY(0)+g.morphAttributes.position[0].getY(0)-(base-.006))<1e-6)
  assert.ok(Math.abs(g.attributes.callLipCover.getX(2)+.001)<1e-6)
  assert.ok(Math.abs(geometry.morphAttributes.position[0].getY(0)+.006)<1e-6)
  assert.equal(g.morphAttributes.position[1].getY(0),0)
})

test('the call budget keeps arm-weighted triangles below the rest-pose crop',()=>{
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute([0,.76,0,.2,.77,0,.2,.82,0,0,.27,0,.2,.27,0,.2,.31,0],3))
  geometry.setAttribute('skinIndex',new Uint8BufferAttribute([6,0,0,0,7,0,0,0,8,0,0,0,14,0,0,0,14,0,0,0,14,0,0,0],4))
  geometry.setAttribute('skinWeight',new Uint8BufferAttribute(Array.from({length:24},(_,i)=>i%4?0:255),4,true))
  geometry.setIndex([0,1,2,3,4,5])
  const g=upperBodyGeometry(geometry,1.19,new Set([6,7,8]))
  assert.deepEqual(Array.from(g.index.array),[0,1,2])
  assert.equal(g.attributes.skinIndex.getX(2),8)
})
