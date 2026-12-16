import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
import {Matrix4,Quaternion} from 'three'
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const weights=`eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawRight jawOpen mouthClose mouthFunnel mouthPucker mouthLeft mouthRight mouthSmileLeft mouthSmileRight mouthFrownLeft mouthFrownRight mouthDimpleLeft mouthDimpleRight mouthStretchLeft mouthStretchRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthPressLeft mouthPressRight mouthLowerDownLeft mouthLowerDownRight mouthUpperUpLeft mouthUpperUpRight browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight noseSneerLeft noseSneerRight tongueOut`.split(' ')
const visemes='sil PP FF TH DD kk CH SS nn RR aa E I O U'.split(' ').map(n=>'viseme_'+n)
const names=[...weights,...visemes].sort()
const bones=['Hips','Spine','Spine1','Spine2','Neck','Head','HeadTop_End']
for(const s of ['Left','Right']){
  for(const name of ['Eye','Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase','Toe_End'])bones.push(s+name)
  for(const d of ['Thumb','Index','Middle','Ring','Pinky'])for(let i=1;i<=4;i++)bones.push(s+'Hand'+d+i)
}
const refSource=process.argv[2]
const refs=refSource?new Map((await io.read(refSource)).getRoot().listNodes().map(n=>[n.getName(),n])):null
const quat=n=>new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(n.getWorldMatrix()))).normalize()
const delta=(node,name)=>{
  const m=node.getMesh(),idx=m.getExtras().targetNames.indexOf(name)
  assert.ok(idx>=0,node.getName()+' missing '+name)
  const arr=m.listPrimitives()[0].listTargets()[idx].getAttribute('POSITION')?.getArray()
  let max=0
  for(const v of arr)max=Math.max(max,Math.abs(v))
  return max
}
const audit=[]
for(const cast of ['mira','marko']){
  const file='public/avatars/'+cast+'.glb',payload=await fs.readFile(file)
  assert.ok(payload.length<=1_800_000)
  const root=(await io.readBinary(payload)).getRoot()
  const scene=root.getDefaultScene()
  assert.deepEqual(scene.listChildren().map(n=>n.getName()),['Armature'])
  const nodes=new Map(root.listNodes().map(n=>[n.getName(),n]))
  for(const name of bones)assert.ok(nodes.has(name),'missing '+name)
  const angle=refs?Math.max(...bones.map(n=>quat(nodes.get(n)).angleTo(quat(refs.get(n)))))*180/Math.PI:null
  if(angle!==null)assert.ok(angle<.15,'reference local basis changed: '+angle+'°')
  assert.equal(root.listAnimations().length,0,'TalkingHead supplies its own motion')
  assert.ok(root.listSkins().every(s=>s.listJoints().some(x=>x.getName()==='Hips')))
  const meshes=root.listNodes().filter(n=>n.getMesh())
  const skin=meshes.find(n=>n.getName().startsWith('Skin_'))
  const teeth=meshes.find(n=>n.getName().endsWith('_Teeth'))
  const tongue=nodes.get('Tongue')
  const eyes=meshes.find(n=>n.getName().endsWith('_Eyes'))
  for(const node of [skin,teeth,tongue]){
    assert.deepEqual([...node.getMesh().getExtras().targetNames].sort(),names)
    for(const n of ['viseme_aa','viseme_O','viseme_PP'])assert.ok(delta(node,n)>.001,n+' flat on '+node.getName())
  }
  for(const n of ['eyeBlinkLeft','eyeBlinkRight','mouthSmileLeft','mouthSmileRight'])assert.ok(delta(skin,n)>.005)
  for(const n of weights.filter(n=>n.startsWith('eyeLook')))assert.ok(delta(eyes,n)>.001)
  assert.ok(eyes.getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture(),'missing iris atlas')
  const tailoring=nodes.get(cast==='mira'?'Mira_Bob_Root_Underlay':'Marko_Crewneck_Binding')
  assert.ok(tailoring?.getSkin()&&tailoring.getMesh().listPrimitives()[0].getAttribute('COLOR_0'),'missing skinned portrait detail')
  assert.ok(delta(tongue,'tongueOut')>.02)
  assert.ok(skin.getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture(),'missing game skin atlas')
  assert.ok(meshes.find(n=>n.getName().startsWith('Hair_')).getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture(),'missing hair atlas')
  assert.ok(meshes.some(n=>n.getName().startsWith('Outfit_')&&n.getSkin()))
  audit.push({cast,bytes:payload.length,sha256:createHash('sha256').update(payload).digest('hex'),
    mixamoBoneCount:bones.length,referenceWorldBasisMaxDegrees:angle,morphCounts:{arkit:weights.length,oculus:visemes.length}})
}
console.log(JSON.stringify(audit,null,2))
