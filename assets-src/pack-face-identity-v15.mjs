/** Encode Blender-authored shape keys for the optional face carrier. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {Document,NodeIO,Primitive} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization} from '@gltf-transform/extensions'
import {dedup} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [directory,output,selected]=process.argv.slice(2)
if(!directory||!output)throw Error('Usage: pack-face-identity-v15.mjs FACE_WORK OUTPUT.glb [Woman|Man]')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const {names,stats}=JSON.parse(await fs.readFile(path.join(directory,'face-customization-v15.json'),'utf8'))
const doc=new Document(),scene=doc.createScene('Customization face-key carrier'),buffer=doc.createBuffer()
const float=async filename=>{
  const data=await fs.readFile(filename)
  return new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
}
const add=(data,type)=>doc.createAccessor('').setType('VEC3').setBuffer(buffer)
  .setArray(type==='short'?Int16Array.from(data,x=>Math.max(-32767,Math.min(32767,Math.round(x*32767))))
    :type==='byte'?Int8Array.from(data,x=>Math.max(-127,Math.min(127,Math.round(x*127)))):data)
  .setNormalized(!!type)
function uniquePositions(p){
  const indices=[],seen=new Set()
  for(let i=0;i<p.length;i+=3){
    const key=[p[i],p[i+1],p[i+2]].map(n=>Math.round(n*1e5)).join(':')
    if(seen.has(key))continue
    seen.add(key);indices.push(i)
  }
  return indices
}
const subset=(array,ids)=>Float32Array.from(ids.flatMap(i=>[array[i],array[i+1],array[i+2]]))
doc.createExtension(KHRMeshQuantization).setRequired(true)

for(const [sex,items] of Object.entries(stats)){
  if(selected&&sex!==selected)continue
  for(const item of items){
    const part=item.part, label='FaceCustomization'+sex+part
    const load=k=>float(path.join(directory,sex.toLowerCase(),part+'.'+k+'.bin'))
    const position=await load('base'),normal=await load('baseNorm')
    if(position.length!==item.vertices*3||normal.length!==position.length)throw Error('Bad Blender carrier: '+label)
    const ids=uniquePositions(position),withNormals=part==='Body'||part==='Beard'
    const p=doc.createPrimitive().setMode(Primitive.Mode.POINTS).setAttribute('POSITION',add(subset(position,ids)))
    if(withNormals)p.setAttribute('NORMAL',add(subset(normal,ids),'byte'))
    const active=[]
    for(const name of names){
      if(!item.peakMm[name])continue
      const positionDelta=await load(name+'.POSITION'),normalDelta=await load(name+'.NORMAL')
      if(positionDelta.length!==position.length||normalDelta.length!==position.length)throw Error('Incompatible shape '+label+'/'+name)
      const target=doc.createPrimitiveTarget(name).setAttribute('POSITION',add(subset(positionDelta,ids),'short'))
      if(withNormals)target.setAttribute('NORMAL',add(subset(normalDelta,ids),'byte'))
      p.addTarget(target)
      active.push(name)
    }
    const mesh=doc.createMesh(label).setExtras({targetNames:active,carrierOnly:true}).setWeights(active.map(()=>0)).addPrimitive(p)
    scene.addChild(doc.createNode(label).setMesh(mesh))
  }
}
if(!scene.listChildren().length)throw Error('No selected face: '+selected)
await doc.transform(dedup())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(doc)
const budget=selected?200_000:350_000
if(data.byteLength>budget)throw Error('Customization face pack exceeds '+budget+' bytes: '+data.byteLength)
await fs.mkdir(path.dirname(output),{recursive:true})
await fs.writeFile(output,data)
console.log(JSON.stringify({bytes:data.byteLength,names,stats},null,2))
