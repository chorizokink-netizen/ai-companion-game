import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene} from 'three'
import {batchRoomFurniture,buildRoomVisibility} from './room-batches.js'

test('opaque furniture is merged in world space without batching moving or transparent pieces',()=>{
  const scene=new Scene()
  scene.position.x=5
  const chair=new Group()
  chair.position.x=.5
  scene.add(chair)
  const material=new MeshBasicMaterial()
  const geometry=new BoxGeometry(.1,.1,.1)
  geometry.clearGroups()
  const mesh=()=>new Mesh(geometry,material)
  const a=mesh(), b=mesh(), tv=mesh(), glass=mesh()
  b.position.x=.3
  tv.name='Television'
  glass.material=new MeshBasicMaterial({transparent:true})
  chair.add(a,b,tv,glass)
  const [merged]=batchRoomFurniture(scene,new Set(['Television']))
  assert.ok(merged)
  assert.equal(merged.attributes.position.count,2*geometry.attributes.position.count)
  assert.ok(merged.boundingBox.min.x>.4 && merged.boundingBox.max.x<.9)
  assert.equal(a.visible,false)
  assert.equal(b.visible,false)
  assert.equal(tv.visible,true)
  assert.equal(glass.visible,true)
})

test('station frustum skips off-camera objects and restores visibility when camera turns',()=>{
  const scene=new Scene()
  const object=new Mesh(new BoxGeometry(),new MeshBasicMaterial())
  const hidden=object.clone()
  hidden.visible=false
  scene.add(object,hidden)
  object.position.set(0,0,-4)
  hidden.position.copy(object.position)
  const camera=new PerspectiveCamera(38,1,.08,30)
  const refresh=buildRoomVisibility(scene)
  refresh(camera)
  assert.equal(object.visible,true)
  camera.rotation.y=Math.PI
  refresh(camera)
  assert.equal(object.visible,false)
  camera.rotation.y=0
  refresh(camera)
  assert.equal(object.visible,true)
  assert.equal(hidden.visible,false)
})
