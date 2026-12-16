import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'

const prior=process.argv[2]
if(!prior)throw Error('Usage: node scripts/check-man-v18.mjs FACES_V17_MODEL_DIRECTORY [V18_MODEL_DIRECTORY]')
const current=resolve(process.argv[3]??'public/models')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const bytes=a=>Buffer.from(a.getArray().buffer,a.getArray().byteOffset,a.getArray().byteLength)
function sameAccessors(a,b,message){
  assert.deepEqual([a.getCount(),a.getType(),a.getNormalized(),a.getComponentType()],
    [b.getCount(),b.getType(),b.getNormalized(),b.getComponentType()],message)
  assert(bytes(a).equals(bytes(b)),message)
}
const angle=(n,attr)=>n.getMesh().listPrimitives().map(p=>p.getAttribute(attr))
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
function compareAnimation(a,b,property){
  const x=a.listAnimations(),y=b.listAnimations()
  assert.deepEqual(x.map(a=>a.getName()),y.map(a=>a.getName()))
  for(const [i,old] of x.entries()){
    const next=y[i],channels=old.listChannels()
    assert.equal(channels.length,next.listChannels().length)
    for(const [j,c] of channels.entries()){
      const d=next.listChannels()[j],s0=c.getSampler(),s1=d.getSampler()
      assert.deepEqual([c.getTargetNode().getName(),c.getTargetPath(),s0.getInterpolation()],
        [d.getTargetNode().getName(),d.getTargetPath(),s1.getInterpolation()],property+' animation channel')
      sameAccessors(s0.getInput(),s1.getInput(),property+' animation input')
      sameAccessors(s0.getOutput(),s1.getOutput(),property+' animation output')
    }
  }
  return x.length
}
const files=(await readdir(prior,{recursive:true})).filter(f=>!f.includes('\\')&&f!=='manifest.json'&&/\.(glb|png|webp)$/.test(f))
const permitted=f=>f==='man.glb'||f==='customization-v15.glb'||f==='activities/life-v12.glb'||/^outfit-man-.+\.glb$/.test(f)
for(const file of files.filter(f=>!permitted(f)))
  assert((await readFile(join(prior,file))).equals(await readFile(join(current,file))),file+' changed unexpectedly')
let exactAnimations=0,exactFemaleMeshes=0,exactGarments=0,exactMaleMorphs=0
for(const file of files.filter(permitted)){
  const a=(await io.read(join(prior,file))).getRoot(),b=(await io.read(join(current,file))).getRoot()
  const byName=Object.fromEntries(b.listNodes().map(n=>[n.getName(),n]))
  exactAnimations+=compareAnimation(a,b,file)
  const isWoman=n=>/(?:Female|Woman)/.test(n.getName())
  for(const node of a.listNodes()){
    const name=node.getName()
    if(!node.getMesh())continue
    if(isWoman(node)){compareMesh(node,byName[name],name);exactFemaleMeshes++;continue}
    if(file.startsWith('outfit-man-')&&!name.startsWith('Skin_M_')){
      compareMesh(node,byName[name],name);exactGarments++;continue
    }
    const original=node.getMesh().getExtras().targetNames??[]
    assert.deepEqual(byName[name]?.getMesh().getExtras().targetNames??[],original,name+' lost facial keys')
    const primitives=node.getMesh().listPrimitives(), rebuilt=byName[name].getMesh().listPrimitives()
    if(name!=='Hair_M_Crop'){
      assert.equal(primitives.length,rebuilt.length,name+' primitive count')
      for(const [i,p] of primitives.entries()){
        const next=rebuilt[i]
        assert.equal(p.listTargets().length,next.listTargets().length,name+' target count')
        for(const [j,t] of p.listTargets().entries()){
          const delta=t.getAttribute('POSITION')
          if(delta){
            sameAccessors(delta,next.listTargets()[j].getAttribute('POSITION'),name+' morph position '+j)
            exactMaleMorphs++
          }
        }
        for(const key of ['TEXCOORD_0','JOINTS_0','WEIGHTS_0']){
          const a=p.getAttribute(key)
          if(a)sameAccessors(a,next.getAttribute(key),name+' '+key)
        }
      }
    }
    if(/^Male_Body$|^Skin_M_|^Face(?:Expressions|Customization)ManBody$/.test(name)){
      const former=angle(node,'POSITION'),present=angle(byName[name],'POSITION')
      assert(former.some((attr,i)=>!bytes(attr).equals(bytes(present[i]))),name+' missing reconstructed head')
    }
  }
}
console.log(JSON.stringify({retainedAnimationClips:exactAnimations,unchangedFemaleMeshes:exactFemaleMeshes,
  unchangedMaleGarments:exactGarments,unchangedMaleMorphDeltas:exactMaleMorphs,unchangedAssetFiles:files.filter(f=>!permitted(f)).length},null,2))
