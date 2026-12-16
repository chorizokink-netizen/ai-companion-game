/** Check the replacing-only-male morph contract, without rendering. */
import * as assert from 'node:assert/strict'
import {readdir} from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
const [before,after,manBase]=process.argv.slice(2)
if(!before||!after)throw Error('Usage: node check-stock-performance-v20.mjs NEUTRAL MODELS_AFTER [NEUTRAL_MAN.glb]')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const vertex=(a,b)=>{if(!a||!b){assert.equal(a,b);return}assert.equal(a.getNormalized(),b.getNormalized());assert.deepEqual(bytes(a.getArray()),bytes(b.getArray()))}
const named=(root,n)=>root.listNodes().find(o=>o.getName()===n)
const names=['Blink_Left','Blink_Right','Mouth_Open','Mouth_Wide','Mouth_Round','Smile']
const motions=['Joy','Thought','Sadness','Surprise','ShySmile']
let vertexCount=0,clips=0,carriers=0
for(const f of ['man.glb',...(await readdir(before)).filter(n=>/^outfit-man-.+\.glb$/.test(n)),'activities/life-v12.glb']){
 const [a,b]=await Promise.all([io.read(f==='man.glb'&&manBase?manBase:path.join(before,f)),io.read(path.join(after,f))]).then(v=>v.map(d=>d.getRoot()))
 for(const n of a.listNodes()){
  const name=n.getName()
  if(/^FaceExpressionsMan/.test(name))continue
  const p=n.getMesh(),q=named(b,name)?.getMesh()
  if(!p)continue
  assert.ok(q,name)
  for(const [i,x] of p.listPrimitives().entries()){
   const y=q.listPrimitives()[i]
   assert.equal(x.getMode(),y.getMode())
   vertex(x.getIndices(),y.getIndices())
   for(const k of x.listSemantics()){vertex(x.getAttribute(k),y.getAttribute(k));vertexCount++}
   if(/^FaceExpressionsWoman/.test(name)){
    assert.deepEqual(p.getExtras().targetNames,q.getExtras().targetNames)
    for(const [j,t] of x.listTargets().entries())for(const k of t.listSemantics())vertex(t.getAttribute(k),y.listTargets()[j].getAttribute(k))
   }
   if(/^(Male_(Body|Lashes|Beard_V6)|Skin_M_.*)$/.test(name)){
    assert.deepEqual(q.getExtras().targetNames,names,name)
    assert.deepEqual(q.getWeights(),names.map(()=>0))
    assert.ok(y.listTargets().every(t=>t.getAttribute('POSITION').getNormalized()))
   }
   if(name==='Male_Teeth'){
    assert.deepEqual(q.getExtras().targetNames,['Mouth_Open','Mouth_Wide','Mouth_Round'])
    assert.deepEqual(q.getWeights(),[0,0,0])
    const t=y.listTargets()[0].getAttribute('POSITION').getArray()
    let moved=0;for(let i=0;i<t.length;i+=3)if(t[i]||t[i+1]||t[i+2])moved++
    assert.ok(moved>200&&moved<600,'Only the lower denture may move in the stock viseme '+moved)
   }
  }
 }
 for(const anim of a.listAnimations()){
  const other=b.listAnimations().find(x=>x.getName()===anim.getName())
  assert.ok(other,anim.getName())
  for(const [i,ch] of anim.listChannels().entries()){
   const to=other.listChannels()[i]
   assert.equal(ch.getTargetNode().getName(),to.getTargetNode().getName())
   assert.equal(ch.getTargetPath(),to.getTargetPath())
   const x=ch.getSampler(),y=to.getSampler()
   vertex(x.getInput(),y.getInput())
   if(ch.getTargetPath()!=='weights')vertex(x.getOutput(),y.getOutput())
   else if(ch.getTargetNode().getMesh())assert.equal(y.getOutput().getCount()%y.getInput().getCount(),0)
   clips++
  }
 }
 if(f.startsWith('activities/'))for(const part of ['Body','Beard','Teeth','Lashes','Brows']){
  const n=named(b,'FaceExpressionsMan'+part),m=n.getMesh()
  assert.deepEqual(m.getExtras().targetNames,motions)
  assert.ok(m.listPrimitives()[0].listTargets().every(t=>t.getAttribute('POSITION').getNormalized()))
  carriers++
 }
}
console.log(JSON.stringify({unchangedVertexAccessors:vertexCount,matchedAnimationChannels:clips,stockMaleCarrierParts:carriers}))
