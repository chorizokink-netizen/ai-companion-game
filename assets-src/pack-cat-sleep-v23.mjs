/** Transport only: replace exactly one Blender-authored GLB clip. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [input,newClip,output]=process.argv.slice(2)
if(!input||!newClip||!output||input===output)throw Error('Use V22_CAT.glb BLENDER_SLEEP.glb OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot(),b=r.listBuffers()[0]
const fresh=await io.read(newClip),fr=fresh.getRoot()
const id='cat_sleep'
const old=r.listAnimations().find(a=>a.getName()===id)
const source=fr.listAnimations().find(a=>a.getName()===id)
if(!old||!source)throw Error('Source or target is missing cat_sleep')
const byName=new Map(r.listNodes().map(n=>[n.getName(),n]))
const unused=new Set()
for(const sampler of old.listSamplers()){
  unused.add(sampler.getInput());unused.add(sampler.getOutput())
}
for(const channel of old.listChannels()){old.removeChannel(channel);channel.dispose()}
for(const sampler of old.listSamplers()){old.removeSampler(sampler);sampler.dispose()}
for(const a of unused)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
const cloned=new Map()
function copy(acc,q){
  const key=acc.getName()+':'+q
  const byMode=cloned.get(acc)??new Map()
  cloned.set(acc,byMode)
  if(byMode.has(key))return byMode.get(key)
  const src=acc.getArray()
  const encode=q==='rotation'||q==='weights'
  const out=d.createAccessor(acc.getName()).setBuffer(b).setType(acc.getType())
  out.setArray(encode?Int16Array.from(src, x=>Math.round(Math.max(-1,Math.min(1,x))*32767)):src.slice())
  out.setNormalized(encode||acc.getNormalized())
  byMode.set(key,out)
  return out
}
for(const channel of source.listChannels()){
  const target=byName.get(channel.getTargetNode().getName()),type=channel.getTargetPath()
  if(!target)throw Error('Unknown motion target '+channel.getTargetNode().getName())
  if(type==='weights'){
    const from=channel.getTargetNode().getMesh().getExtras().targetNames
    assert.deepEqual(target.getMesh().getExtras().targetNames,from)
  }
  const s=channel.getSampler(),output=s.getOutput(),times=s.getInput()
  const ref=type==='rotation'?target.getRotation():type==='translation'?target.getTranslation():
      type==='scale'?target.getScale():target.getMesh().getWeights()
  const first=output.getElement(0,[]);const rows=[]
  for(let i=0;i<output.getCount();i++)rows.push(output.getElement(i,[]))
  const eq=(a,b)=>a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<1.5e-6)
  // Blender's optimization can discard constant posed (non-bind) keys.
  // Bake without that optimization, then remove only exact bind-rest
  // transforms. Keep constant non-bind keys explicitly at both endpoints.
  if(rows.every(a=>eq(a,ref)))continue
  let inAcc,outAcc
  if(rows.every(a=>eq(a,first))&&s.getInterpolation()!=='CUBICSPLINE'){
    inAcc=d.createAccessor().setBuffer(b).setType('SCALAR')
      .setArray(new Float32Array([times.getScalar(0),times.getScalar(times.getCount()-1)]))
    const normalized=type==='rotation'||type==='weights'
    const v=[...first,...first]
    outAcc=d.createAccessor().setBuffer(b).setType(output.getType())
      .setArray(normalized?Int16Array.from(v,x=>Math.round(Math.max(-1,Math.min(1,x))*32767)):Float32Array.from(v))
      .setNormalized(normalized)
  }else{
    inAcc=copy(times,'time')
    outAcc=copy(output,type)
  }
  const sampler=d.createAnimationSampler().setInterpolation(s.getInterpolation()).setInput(inAcc).setOutput(outAcc)
  old.addSampler(sampler).addChannel(d.createAnimationChannel()
      .setTargetNode(target).setTargetPath(type).setSampler(sampler))
}
const ext=r.listExtensionsUsed().find(e=>e.extensionName==='EXT_meshopt_compression')
  ??d.createExtension(EXTMeshoptCompression)
ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(d)
if(data.length>400000)throw Error('Cat package above cap '+data.length)
await fs.mkdir(path.dirname(output),{recursive:true})
await fs.writeFile(output,data)
const reviewed=(await io.readBinary(data)).getRoot()
const original=(await io.read(input)).getRoot()
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const same=(a,b)=>{if(!a||!b){assert.equal(a,b);return}assert.equal(a.getNormalized(),b.getNormalized());assert.deepEqual(bytes(a.getArray()),bytes(b.getArray()))}
const signature=ch=>ch.getTargetNode().getName()+'.'+ch.getTargetPath()
let exact=0,geometry=0
for(const orig of original.listAnimations()){
 if(orig.getName()===id)continue
 const next=reviewed.listAnimations().find(x=>x.getName()===orig.getName())
 assert.equal(next.listChannels().length,orig.listChannels().length)
 const lookup=new Map(next.listChannels().map(ch=>[signature(ch),ch]))
 for(const ch of orig.listChannels()){
  const newCh=lookup.get(signature(ch));assert.ok(newCh)
  const oldS=ch.getSampler(),newS=newCh.getSampler()
  assert.equal(oldS.getInterpolation(),newS.getInterpolation())
  same(oldS.getInput(),newS.getInput())
  same(oldS.getOutput(),newS.getOutput());exact++
 }
}
for(const n of original.listNodes()){
 const m=n.getMesh()
 if(!m)continue
 const other=reviewed.listNodes().find(q=>q.getName()===n.getName()).getMesh()
 for(const [i,p] of m.listPrimitives().entries()){
  const q=other.listPrimitives()[i]
  assert.equal(p.getMode(),q.getMode())
  same(p.getIndices(),q.getIndices())
  assert.equal(p.getMaterial()?.getName(),q.getMaterial()?.getName())
  for(const s of p.listSemantics()){same(p.getAttribute(s),q.getAttribute(s));geometry++}
  for(const [j,t] of p.listTargets().entries())for(const s of t.listSemantics()){
   same(t.getAttribute(s),q.listTargets()[j].getAttribute(s));geometry++
  }
 }
}
for(const t of original.listTextures()){
 const q=reviewed.listTextures().find(x=>x.getName()===t.getName());assert.equal(t.getMimeType(),q.getMimeType())
 assert.deepEqual(bytes(t.getImage()),bytes(q.getImage()))
}
assert.equal(reviewed.listAnimations().length,original.listAnimations().length)
const a=reviewed.listAnimations().find(a=>a.getName()===id)
const tail2=a.listChannels().find(ch=>signature(ch)==='Cat_Tail_02.rotation')
assert.ok(tail2,'constant but non-rest mid-tail rotation must be explicit')
const lids=a.listChannels().find(ch=>signature(ch)==='Cat_Details.weights')
assert.ok(lids)
const w=lids.getSampler().getOutput()
for(let i=0;i<w.getCount();i++)assert.ok(w.getScalar(i)>.99)
console.log(JSON.stringify({bytes:data.length,unchangedChannels:exact,unchangedGeometryAccessors:geometry,sleepLidSamples:w.getCount(),
  sleepDuration:Math.max(...a.listSamplers().map(s=>s.getInput().getMax([])[0]))},null,2))
