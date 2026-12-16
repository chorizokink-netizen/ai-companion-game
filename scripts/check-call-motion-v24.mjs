import {readFile} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {AnimationMixer,LoopOnce,PropertyBinding,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder as IOdecoder} from 'meshoptimizer'

const dir=process.argv[2]??'public/models'
const buf=await readFile(path.join(dir,'activities','call-motion-v24.glb'))
const g=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'')
await IOdecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':IOdecoder})
const source=await Promise.all(['woman','man'].map(a=>io.read(path.join(dir,a+'.glb'))))
const defs={call_listen:6,call_speak:4.8}
const result={}
for(const clip of g.animations){
 assert.ok(clip.name in defs)
 assert.ok(Math.abs(clip.duration-defs[clip.name])<.001)
 const identifiers=clip.tracks.map(t=>PropertyBinding.parseTrackName(t.name).nodeName)
 for(const character of source){
  const boneNames=new Set(character.getRoot().listSkins().flatMap(sk=>sk.listJoints().map(j=>j.getName())))
  assert.ok(identifiers.every(k=>boneNames.has(k)),'motion uses names missing on a shipping rig')
 }
 assert.ok(clip.tracks.every(t=>!t.name.includes('morphTargetInfluences')),'no facial weights')
 const scene=g.scene.clone(true)
 const mixer=new AnimationMixer(scene)
 const a=mixer.clipAction(clip).setLoop(LoopOnce,1)
 a.clampWhenFinished=true;a.play()
 const world=name=>scene.getObjectByName(name).getWorldPosition(new Vector3())
 mixer.update(0)
 const hd=world('Head')
 const feet=[world('L_Foot'),world('R_Foot')]
 let maxHead=0,maxFoot=0
 for(let i=1;i<=180;i++){
  mixer.update(clip.duration/180)
  maxHead=Math.max(maxHead,world('Head').distanceTo(hd))
  maxFoot=Math.max(maxFoot,world('L_Foot').distanceTo(feet[0]),world('R_Foot').distanceTo(feet[1]))
 }
 assert.ok(maxHead<.009&&maxFoot<.001,'camera and ground stability')
 assert.ok(world('Head').distanceTo(hd)<.0002,'loop endpoints must coincide')
 result[clip.name]={duration:clip.duration,tracks:clip.tracks.length,peakHeadMm:+(maxHead*1000).toFixed(3),
                            peakFootMm:+(maxFoot*1000).toFixed(3)}
}
assert.equal(Object.keys(result).length,2)
console.log(JSON.stringify({bytes:buf.length,clips:result},null,2))
