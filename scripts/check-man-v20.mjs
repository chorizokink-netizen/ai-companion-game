import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'

const prior=process.argv[2]
if(!prior)throw Error('Usage: node scripts/check-man-v20.mjs MAN_V19_MODEL_DIRECTORY [V20_MODEL_DIRECTORY]')
const current=resolve(process.argv[3]??'public/models')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const bytes=a=>Buffer.from(a.getArray().buffer,a.getArray().byteOffset,a.getArray().byteLength)
function sameAccessors(a,b,message){
  assert.deepEqual([a.getCount(),a.getType(),a.getNormalized(),a.getComponentType()],
    [b.getCount(),b.getType(),b.getNormalized(),b.getComponentType()],message)
  assert(bytes(a).equals(bytes(b)),message)
}
function compareMesh(a,b,property){
  const aa=a.getMesh(),bb=b.getMesh()
  assert.deepEqual(aa.getExtras().targetNames,bb.getExtras().targetNames,property+' morph keys')
  const pa=aa.listPrimitives(),pb=bb.listPrimitives()
  assert.equal(pa.length,pb.length,property+' primitive count')
  for(const [i,p] of pa.entries()){
    const q=pb[i]
    if(p.getIndices())sameAccessors(p.getIndices(),q.getIndices(),property+' topology')
    assert.deepEqual(p.listSemantics(),q.listSemantics())
    for(const semantic of p.listSemantics())sameAccessors(p.getAttribute(semantic),q.getAttribute(semantic),property+' '+semantic)
    assert.equal(p.listTargets().length,q.listTargets().length)
    for(const [j,t] of p.listTargets().entries()){
      const u=q.listTargets()[j]
      assert.deepEqual(t.listSemantics(),u.listSemantics())
      for(const semantic of t.listSemantics())sameAccessors(t.getAttribute(semantic),u.getAttribute(semantic),property+' morph '+j+' '+semantic)
    }
  }
}

let clips=0,skeletalChannels=0,neutralMouthChannels=0,approvedTextures=0,approvedMeshes=0
function compareMotion(a,b,file){
  const before=a.listAnimations(),after=b.listAnimations()
  assert.deepEqual(before.map(x=>x.getName()),after.map(x=>x.getName()),file+' animation list')
  for(const [i,old] of before.entries()){
    const current=after[i],byChannel=new Map(current.listChannels().map(ch=>[
      ch.getTargetNode().getName()+'|'+ch.getTargetPath(),ch]))
    for(const ch of old.listChannels()){
      const node=ch.getTargetNode().getName(),property=ch.getTargetPath()
      const newChannel=byChannel.get(node+'|'+property)
      assert(newChannel,file+' motion channel '+node+' '+property)
      const then=ch.getSampler(),now=newChannel.getSampler()
      sameAccessors(then.getInput(),now.getInput(),node+' time samples')
      assert.equal(now.getInterpolation(),then.getInterpolation(),node+' interpolation')
      if(property!=='weights'||!node.startsWith('Male_')){
        sameAccessors(then.getOutput(),now.getOutput(),node+' preserved motion')
        skeletalChannels++
      }
    }
    const quiet=(file==='man.glb'&&old.getName()==='idle')?current.listChannels()
      .filter(ch=>ch.getTargetPath()==='weights'&&ch.getTargetNode().getName().startsWith('Male_')):[]
    for(const channel of quiet){
      const shape=channel.getTargetNode().getMesh().getExtras().targetNames
      const samples=channel.getSampler().getOutput().getArray()
      assert.equal(samples.length%shape.length,0)
      for(let j=0;j<samples.length;j++){
        if(/^(?:Mouth_|Smile)/.test(shape[j%shape.length]))assert.equal(samples[j]+0,0,'neutral idle oral channel')
      }
      neutralMouthChannels++
    }
    clips++
  }
}
const files=(await readdir(prior,{recursive:true})).filter(f=>/\.(glb|png|webp)$/.test(f))
const affected=f=>f==='man.glb'||f==='customization-v15.glb'||f==='activities/life-v12.glb'||/^outfit-man-.+\.glb$/.test(f)
for(const file of files.filter(f=>!affected(f))){
  assert((await readFile(join(prior,file))).equals(await readFile(join(current,file))),file+' approved unchanged asset')
}
const axes=['EyeShape','Nose','Lips','Jaw','Brows','Age']
const required=[
  ...axes.flatMap(axis=>['Custom'+axis,'Custom'+axis+'Neg']),
  'CustomAgeLines','PhysiqueFaceFull','PhysiqueFaceFullNeg','Identity1','Identity2','Identity3','Identity4'
]
for(const file of files.filter(affected)){
  const a=(await io.read(join(prior,file))).getRoot(),b=(await io.read(join(current,file))).getRoot()
  const byName=new Map(b.listNodes().map(node=>[node.getName(),node]))
  const textures=new Map(b.listTextures().map(t=>[t.getName(),t]))
  for(const t of a.listTextures()){
    assert(textures.has(t.getName()),t.getName()+' missing')
    assert(Buffer.from(t.getImage()).equals(Buffer.from(textures.get(t.getName()).getImage())),t.getName()+' changed')
    approvedTextures++
  }
  for(const node of a.listNodes()){
    const name=node.getName()
    if(!node.getMesh())continue
    const next=byName.get(name)
    assert(next?.getMesh(),name+' missing after rebind')
    const preserve=/(?:Female|Woman)/.test(name)||/^Hair_/.test(name)||
      file.startsWith('outfit-man-')&&!name.startsWith('Skin_M_')
    if(preserve){compareMesh(node,next,name);approvedMeshes++;continue}
    const m=next.getMesh()
    assert((m.getWeights()??[]).every(x=>x===0),name+' nonzero default face weight')
    if(name==='FaceCustomizationManBody'){
      const names=m.getExtras().targetNames??[]
      assert(required.every(k=>names.includes(k)),'Missing literal positive/negative official targets')
    }
    if(name==='FaceExpressionsManBody'){
      const names=m.getExtras().targetNames??[]
      assert(['Joy','Thought','Sadness','Surprise','ShySmile'].every(k=>names.includes(k)))
    }
  }
  compareMotion(a,b,file)
}
assert(clips>=32)
assert(neutralMouthChannels>=2)
console.log(JSON.stringify({verifiedAnimations:clips,unchangedAnimationChannels:skeletalChannels,
  checkedNeutralMouthChannels:neutralMouthChannels,unchangedEmbeddedTextures:approvedTextures,
  unchangedMeshes:approvedMeshes,unchangedModelFiles:files.filter(f=>!affected(f)).length},null,2))
