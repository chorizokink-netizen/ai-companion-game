/** Lossless transport from Blender shape-key data to the optional face carrier. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {Document,NodeIO,Primitive} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {dedup} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [directory,output]=process.argv.slice(2)
if(!directory||!output)throw Error('Usage: pack-face-customization-v14.mjs FACE_WORK OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const {names,stats}=JSON.parse(await fs.readFile(path.join(directory,'face-customization-v14.json'),'utf8'))
const doc=new Document(),scene=doc.createScene('Customization face-key carrier'),buffer=doc.createBuffer()
const float=async filename=>{
  const data=await fs.readFile(filename)
  return new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
}
const add=data=>doc.createAccessor('').setType('VEC3').setBuffer(buffer).setArray(data)
for(const [sex,items] of Object.entries(stats)){
  for(const item of items){
    const part=item.part, label='FaceCustomization'+sex+part
    const load=k=>float(path.join(directory,sex.toLowerCase(),part+'.'+k+'.bin'))
    const position=await load('base'),normal=await load('baseNorm')
    if(position.length!==item.vertices*3||normal.length!==position.length)throw Error('Bad Blender carrier: '+label)
    const p=doc.createPrimitive().setMode(Primitive.Mode.POINTS)
      .setAttribute('POSITION',add(position)).setAttribute('NORMAL',add(normal))
    const active=[]
    for(const name of names){
      if(!item.peakMm[name])continue
      const positionDelta=await load(name+'.POSITION'),normalDelta=await load(name+'.NORMAL')
      if(positionDelta.length!==position.length||normalDelta.length!==position.length)throw Error('Incompatible shape '+label+'/'+name)
      p.addTarget(doc.createPrimitiveTarget(name).setAttribute('POSITION',add(positionDelta)).setAttribute('NORMAL',add(normalDelta)))
      active.push(name)
    }
    const mesh=doc.createMesh(label).setExtras({targetNames:active,carrierOnly:true}).setWeights(active.map(()=>0)).addPrimitive(p)
    scene.addChild(doc.createNode(label).setMesh(mesh))
  }
}
await doc.transform(dedup())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(doc)
if(data.byteLength>200_000)throw Error('Customization face package exceeds 200 KB: '+data.byteLength)
await fs.mkdir(path.dirname(output),{recursive:true})
await fs.writeFile(output,data)
console.log(JSON.stringify({bytes:data.byteLength,names,stats},null,2))
