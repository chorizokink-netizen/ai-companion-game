import assert from 'node:assert/strict'
import {readdir,stat} from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'

const models=process.env.MODEL_DIR??'public/models'
const file=process.argv[2]??path.join(models,'activities/visemes-v24.glb')
assert.ok((await stat(file)).size<150000,'viseme carrier budget')
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const source=(await io.read(file)).getRoot()
const eight=['A','E','I','O','U','MBP','FV','Rest'].map(v=>'Viseme_'+v)
const outfits=await readdir(models)
const collection=source.listNodes()
assert.equal(collection.length,5,'two head skins, two dental bindings, one beard')
const rows=a=>{
  const dedup=new Set(),v=[0,0,0]
  for(let i=0;i<a.getCount();i++){
    a.getElement(i,v)
    dedup.add(v.map(x=>Math.round(x*1e5)).join(':'))
  }
  return dedup
}
for(const sex of ['Woman','Man']){
  const male=sex==='Man',lower=sex.toLowerCase(),prefix=male?'Male':'Female'
  const actor=(await io.read(path.join(models,lower+'.glb'))).getRoot()
  const wardrobes=await Promise.all(outfits.filter(name=>name.startsWith('outfit-'+lower+'-')).map(name=>io.read(path.join(models,name))))
  assert.equal(wardrobes.length,5)
  for(const part of ['Body','Teeth',...(male?['Beard']:[])]){
    const row=collection.find(n=>n.getName()==='FaceVisemes'+sex+part)
    const m=row.getMesh(),p=m.listPrimitives()[0],targets=p.listTargets()
    assert.deepEqual(m.getExtras().targetNames,eight)
    assert.equal(targets.length,8)
    assert.ok(p.getAttribute('NORMAL'),'Khronos morph normal requires base normal')
    const rest=targets.at(-1)
    if(male||part!=='Body'){
      assert.ok(rest.getAttribute('POSITION').getArray().every(x=>x===0),'Rest is exact bind')
      assert.ok(rest.getAttribute('NORMAL').getArray().every(x=>x===0),'Rest normals are fixed')
    }else{
      const data=rest.getAttribute('POSITION').getArray()
      assert.ok(data.some(x=>x!==0),'Female Rest closes the mouth')
      assert.ok(Array.from(data).every(x=>Math.abs(x)<160),'Female seal stays under 4.9 mm per axis')
    }
    const visible=actor.listNodes().find(n=>n.getName()===prefix+'_'+(part==='Beard'?'Beard_V6':part))
    const donor=rows(p.getAttribute('POSITION'))
    const receivers=[visible]
    if(part==='Body'){
      assert.ok(targets.slice(0,7).every(t=>t.getAttribute('POSITION').getArray().some(x=>x!==0)))
      for(const doc of wardrobes)receivers.push(doc.getRoot().listNodes().find(n=>n.getName().startsWith('Skin_')))
    }
    for(const n of receivers){
      const fit=rows(n.getMesh().listPrimitives()[0].getAttribute('POSITION'))
      for(const point of donor)assert.ok(fit.has(point),`${row.getName()} fit on ${n.getName()}`)
    }
    console.log(row.getName(),donor.size,'fully bound',receivers.length,'receivers')
  }
}
