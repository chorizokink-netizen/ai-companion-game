/** Transport only: exact runtime bind streams in; Blender shape deltas out. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {Document,NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS,EXTMeshoptCompression,KHRMeshQuantization} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,input,work]=process.argv.slice(2)
if(!['extract','pack'].includes(command)||!input||!work)throw Error('Use extract MODEL_DIR WORK or pack WORK OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const labels=['A','E','I','O','U','MBP','FV','Rest'].map(v=>'Viseme_'+v)
if(command==='extract'){
  await fs.mkdir(work,{recursive:true})
  const manifest=[]
  for(const [gender,prefix,parts] of [['woman','Female',['Body','Teeth']],['man','Male',['Body','Teeth','Beard']]]){
    const doc=await io.read(path.join(input,gender+'.glb'))
    for(const part of parts){
      const o=doc.getRoot().listNodes().find(n=>n.getName()===prefix+'_'+(part==='Beard'?'Beard_V6':part))
      const mesh=o?.getMesh(),p=mesh?.listPrimitives()[0]
      if(!p)throw Error('Missing '+prefix+' '+part)
      const name=gender+'-'+part,dir=path.join(work,name)
      await fs.mkdir(dir,{recursive:true})
      const rows={POSITION:p.getAttribute('POSITION'),NORMAL:p.getAttribute('NORMAL'),UV0:p.getAttribute('TEXCOORD_0'),INDEX:p.getIndices()}
      for(const id of ['Mouth_Open','Mouth_Wide','Mouth_Round']){
        const i=(mesh.getExtras().targetNames??[]).indexOf(id)
        if(i>=0)rows[id]=p.listTargets()[i].getAttribute('POSITION')
      }
      for(const [label,a] of Object.entries(rows)){
        if(!a)continue
        const n=a.getCount(),k=a.getElementSize(),data=new (label==='INDEX'?Uint32Array:Float32Array)(n*k),row=new Array(k)
        for(let i=0;i<n;i++){a.getElement(i,row);data.set(row,i*k)}
        await fs.writeFile(path.join(dir,label+'.bin'),Buffer.from(data.buffer))
      }
      manifest.push({gender,part,name})
    }
  }
  await fs.writeFile(path.join(work,'sources.json'),JSON.stringify(manifest,null,2))
}else{
  const d=new Document(),buffer=d.createBuffer(),s=d.createScene('Deferred painted speech silhouettes')
  const rows=JSON.parse(await fs.readFile(path.join(input,'viseme-v24-audit.json'),'utf8')).carriers
  const get=async f=>{const b=await fs.readFile(f);return new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))}
  const acc=(a)=>d.createAccessor().setType('VEC3').setArray(a).setBuffer(buffer)
  d.createExtension(KHRMeshQuantization).setRequired(true)
  const quant=(a,normal=false)=>acc(normal?Int8Array.from(a,x=>Math.round(Math.max(-1,Math.min(1,x))*127)):
      Int16Array.from(a,x=>Math.round(Math.max(-1,Math.min(1,x))*32767))).setNormalized(true)
  for(const row of rows){
    const dir=path.join(input,'out',row.name)
    const p=d.createPrimitive().setMode(0).setAttribute('POSITION',acc(await get(path.join(dir,'POSITION.bin'))))
      .setAttribute('NORMAL',quant(await get(path.join(dir,'NORMAL.bin')),true))
    for(const v of labels){
      p.addTarget(d.createPrimitiveTarget(v)
        .setAttribute('POSITION',quant(await get(path.join(dir,v+'-POSITION.bin'))))
        .setAttribute('NORMAL',quant(await get(path.join(dir,v+'-NORMAL.bin')),true)))
    }
    const stem='FaceVisemes'+(row.gender==='man'?'Man':'Woman')+row.part
    const m=d.createMesh(stem).addPrimitive(p).setWeights(labels.map(()=>0)).setExtras({targetNames:labels})
    s.addChild(d.createNode(stem).setMesh(m))
  }
  d.getRoot().setDefaultScene(s)
  d.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  await fs.mkdir(path.dirname(work),{recursive:true})
  await io.write(work,d)
  const bytes=(await fs.stat(work)).size
  if(bytes>150000)throw Error('Optional viseme pack crossed 150 KB: '+bytes)
  console.log(work,bytes,rows.map(r=>r.name+':'+r.vertices).join(', '))
}
