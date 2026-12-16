import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {Box3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {journeyPlan} from '../src/lifeJourney.js'

globalThis.ProgressEvent??=class ProgressEvent{}
const assets=path.resolve('public/models')
const manifest=JSON.parse(await readFile(path.join(assets,'manifest.json')))
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const fixtures=manifest.roomDesign.decor
assert.deepEqual(Object.keys(fixtures).sort(),['art','bookshelf','cat-bed','lamp','plant'])
const stationAnchor={
  room:'Anchor_Spawn',movie:'Anchor_MovieSeat',cook:'Anchor_Cook',
  paint:'Anchor_Paint',game:'Anchor_BoardGame',tea:'Anchor_Tea'
}
const poses=Object.fromEntries(Object.entries(stationAnchor).map(([name,key])=>{
  const original=manifest.room.anchors[key]
  const override=manifest.activities[name]
  const [x,y,z]=override?.pose?.world??(name==='cook'?[2.14,.008,-1.998]:original.position)
  return [name,{x,y,z,yaw:override?.pose?.yaw??original.yawYRadians}]
}))
const walks=[]
for(const [a,ap] of Object.entries(poses))for(const [b,bp] of Object.entries(poses))if(a!==b){
  walks.push(...journeyPlan(a,b,ap,bp).filter(step=>['walk','turn'].includes(step.kind)))
}
const placed=[]
for(const [id,spec] of Object.entries(fixtures)){
  const bytes=await readFile(path.join(assets,spec.file))
  const glTF=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
  assert.ok(glTF.parser.json.extensionsRequired.includes('EXT_meshopt_compression'),id+' is not packed')
  assert.equal(glTF.parser.json.textures?.length??0,0,id+' unexpectedly uses textures')
  const prop=glTF.scene.getObjectByName(spec.node)
  assert.ok(prop,id+' scene root missing')
  prop.position.set(...spec.position);prop.rotation.y=spec.yaw
  glTF.scene.updateMatrixWorld(true)
  const box=new Box3().setFromObject(prop)
  let distance=Infinity,triangles=0
  prop.traverse(o=>{if(o.isMesh)triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3})
  assert.ok(triangles>=100&&triangles<=15_000,id+' triangle count: '+triangles)
  assert.ok(box.min.x>=-3.52&&box.min.y>=0&&box.min.z>=-3.06&&box.max.x<=3.52&&box.max.y<=2.80&&box.max.z<=3.06,id+' out of room')
  for(const [old,space] of placed)assert.ok(!space.intersectsBox(box),id+' overlaps '+old)
  placed.push([id,box])
  for(const step of walks)for(let i=0;i<36;i++){
    const t=i/35
    const x=step.kind==='walk'?step.x*(1-t)+step.nx*t:step.x
    const z=step.kind==='walk'?step.z*(1-t)+step.nz*t:step.z
    distance=Math.min(distance,Math.hypot(Math.max(box.min.x-x,0,x-box.max.x),Math.max(box.min.z-z,0,z-box.max.z)))
  }
  assert.ok(distance>.24,id+' intersects the avatar path')
  console.log(id,bytes.length+' B',triangles+' triangles',distance.toFixed(3)+' m route clearance')
}
