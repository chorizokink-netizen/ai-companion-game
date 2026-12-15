import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute, PlaneGeometry} from 'three'
import {avatarLodReady, makeAvatarLod} from './avatar-lod.js'

test('mobile avatar LOD reduces cloth while retaining valid skin and UV indices',async()=>{
  await avatarLodReady
  const mesh=new PlaneGeometry(1.2,1.3,50,50).translate(0,.66,0)
  mesh.setAttribute('skinWeight',new Float32BufferAttribute(
    Array.from({length:mesh.attributes.position.count*4},(_,i)=>i%4===0?1:0),4))
  const original=mesh.index.array.slice()
  const lod=makeAvatarLod(mesh)
  assert.ok(lod)
  assert.ok(lod.index.count<original.length*.9)
  assert.deepEqual(mesh.index.array,original)
  for(const name of ['position','normal','uv','skinWeight'])assert.equal(lod.getAttribute(name),mesh.getAttribute(name))
  assert.ok(lod.index.array.every(i=>i<mesh.attributes.position.count))
  const hand=i=>Math.abs(mesh.attributes.position.getX(i))>.46&&mesh.attributes.position.getY(i)>.86&&mesh.attributes.position.getY(i)<1.24
  const retained=new Set(lod.index.array)
  assert.ok(original.every(i=>!hand(i)||retained.has(i)))
})

test('meshes without skin attributes keep their full geometry',async()=>{
  await avatarLodReady
  assert.equal(makeAvatarLod(new PlaneGeometry(1,1,50,50)),null)
})
