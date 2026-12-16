/** WebP and meshopt transport for Blender-authored model and clips only. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP} from '@gltf-transform/extensions'
import {dedup,mergeDocuments,reorder} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [input,human,output]=process.argv.slice(2)
if(!input||!human||!output)throw Error('Use CAT.glb HUMAN.glb OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot(),scene=r.getDefaultScene()
const source=await io.read(human)
mergeDocuments(d,source)
for(const other of r.listScenes())if(other!==scene){
  for(const n of other.listChildren())scene.addChild(n)
  other.dispose()
}
const [buffer,...others]=r.listBuffers()
const changed=new Set(['cat_sleep','cat_petting','pet_cat_woman','pet_cat_man'])
// Khronos glTF core explicitly allows normalized signed short rotation
// and weights animation outputs. Preserve all unchanged actions' float arrays.
for(const a of r.listAnimations())if(changed.has(a.getName())){
  for(const ch of a.listChannels()){
    if(!['rotation','weights'].includes(ch.getTargetPath()))continue
    const sample=ch.getSampler(),old=sample.getOutput()
    if(old.getNormalized())continue
    sample.setOutput(old.clone().setArray(Int16Array.from(old.getArray(),x=>Math.round(Math.max(-1,Math.min(1,x))*32767))).setNormalized(true))
    if(old.listParents().every(p=>p.propertyType==='Root'))old.dispose()
  }
}
for(const a of r.listAccessors())a.setBuffer(buffer)
for(const b of others)b.dispose()
for(const tex of r.listTextures()){
  const data=await sharp(tex.getImage()).webp({quality:89,alphaQuality:94,effort:6}).toBuffer()
  if(data.length<tex.getImage().length)tex.setImage(data).setMimeType('image/webp')
}
d.createExtension(EXTTextureWebP).setRequired(true)
await d.transform(dedup(),reorder({encoder:MeshoptEncoder,target:'size'}))
d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(d)
if(data.length>400000)throw Error('Cat optional pack exceeds 400 KB: '+data.length)
await fs.mkdir(path.dirname(output),{recursive:true})
await fs.writeFile(output,data)
const done=(await io.readBinary(data)).getRoot()
const triangles=done.listMeshes().reduce((s,m)=>s+m.listPrimitives().reduce((t,p)=>t+(p.getIndices()?.getCount()??0)/3,0),0)
if(triangles>=3000)throw Error('Cat including ball exceeds <3000 triangles: '+triangles)
const clips=done.listAnimations().map(anim=>[anim.getName(),anim.listChannels().length])
const wanted=['cat_sleep','cat_walk_in_place','cat_sofa_sit','cat_purr','cat_rub','cat_play','cat_petting','pet_cat_woman','pet_cat_man']
if(wanted.some(n=>!clips.some(([id])=>id===n))||clips.length!==wanted.length)throw Error('Named clip schema changed')
console.log(JSON.stringify({bytes:data.length,triangles,clips},null,2))
