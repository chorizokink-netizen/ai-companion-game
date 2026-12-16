import assert from 'node:assert/strict'
import {stat,readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'

const [input,previous,contact,palm]=process.argv.slice(2)
if(!input||!previous||!contact||!palm)
  throw Error('Use check-cat-motion-v22.mjs V22.glb V21.glb BLENDER-CONTACT.json BLENDER-PALMS.json')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const bytes=a=>Buffer.from(a.getArray().buffer,a.getArray().byteOffset,a.getArray().byteLength)
const channelKey=ch=>ch.getTargetNode().getName()+'|'+ch.getTargetPath()
const file=await stat(input)
assert.ok(file.size<400000)
const [before,after]=await Promise.all([io.read(previous),io.read(input)]).then(d=>d.map(r=>r.getRoot()))
const names=new Set(after.listAnimations().map(a=>a.getName()))
assert.deepEqual([...names].sort(),['cat_sleep','cat_walk_in_place','cat_sofa_sit','cat_purr','cat_rub','cat_play','cat_petting','pet_cat_woman','pet_cat_man'].sort())
const previousUnchanged=['cat_walk_in_place','cat_sofa_sit','cat_purr','cat_rub','cat_play']
let exact=0
for(const name of previousUnchanged){
  const a=before.listAnimations().find(x=>x.getName()===name)
  const b=after.listAnimations().find(x=>x.getName()===name)
  const latest=new Map(b.listChannels().map(ch=>[channelKey(ch),ch.getSampler()]))
  assert.equal(latest.size,a.listChannels().length)
  for(const ch of a.listChannels()){
    const x=ch.getSampler(),y=latest.get(channelKey(ch))
    assert.ok(y,name+' '+channelKey(ch))
    for(const k of ['getInput','getOutput'])assert.deepEqual(bytes(x[k]()),bytes(y[k]()),name+' '+channelKey(ch))
    exact++
  }
}
function clip(id){return after.listAnimations().find(a=>a.getName()===id)}
function valueAt(ch,t){
 const s=ch.getSampler(),a=s.getInput(),b=s.getOutput()
 let i=0
 while(i<a.getCount()-1&&a.getScalar(i+1)<t)i++
 const j=Math.min(i+1,a.getCount()-1),f=i===j?0:Math.min(1,Math.max(0,(t-a.getScalar(i))/(a.getScalar(j)-a.getScalar(i))))
 return b.getScalar(i)*(1-f)+b.getScalar(j)*f
}
for(const name of ['cat_petting','pet_cat_man','pet_cat_woman']){
 const end=Math.max(...clip(name).listSamplers().map(s=>s.getInput().getMax([])[0]))
 assert.ok(Math.abs(end-3.6)<.001,name+' duration '+end)
}
const eyeKey='Cat_Details|weights'
const sleepEye=clip('cat_sleep').listChannels().find(ch=>channelKey(ch)===eyeKey)
const liveEye=clip('cat_petting').listChannels().find(ch=>channelKey(ch)===eyeKey)
assert.ok(valueAt(sleepEye,2.)>.98)
assert.ok(valueAt(liveEye,0)<.01)
for(const phase of [.35,.59])assert.ok(valueAt(liveEye,3.6*phase)>.98,'eyes should close in stroke at '+phase)
const sleep=JSON.parse(await readFile(contact,'utf8')).cat_sleep
assert.ok(sleep.every(x=>x.mattress.jawOnPawSamples>=120&&x.mattress.minJawGapMm>=-6))
assert.ok(sleep.every(x=>x.mattress.chest.minZ>=-.003&&x.mattress.hip.minZ>=-.003))
const palms=JSON.parse(await readFile(palm,'utf8'))
for(const sex of ['woman','man']){
  assert.ok(palms[sex].minHandGapMm>=-.2)
  assert.ok(palms[sex].minMaxPalmGapMm[1]<9)
  for(const phase of [.35,.59]){
    const f=Math.round(phase*3.6*30)
    assert.ok(palms[sex].frames[f].palmGapMm<4,sex+' palm contact '+phase)
  }
}
console.log(JSON.stringify({bytes:file.size,unchangedChannels:exact,contact:{woman:palms.woman.minMaxPalmGapMm,man:palms.man.minMaxPalmGapMm},
                            sleepPawSupport:[Math.min(...sleep.map(r=>r.mattress.jawOnPawSamples)),Math.max(...sleep.map(r=>r.mattress.jawOnPawSamples))]},null,2))
