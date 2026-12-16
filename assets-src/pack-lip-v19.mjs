/** Package the Blender lip overlay without re-encoding a single CC0 RGB texel. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [input,mask,output]=process.argv.slice(2)
if(!input||!mask||!output||input===output)throw Error('Usage: pack-lip-v19.mjs INPUT_MAN.glb BLENDER_MASK.png OUTPUT_MAN.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const doc=await io.read(input),root=doc.getRoot()
const material=root.listMaterials().find(m=>m.getName()==='Skin_Male')
assert.equal(material.getAlphaMode(),'OPAQUE')
const tex=material.getBaseColorTexture(),src=Buffer.from(tex.getImage())
assert.deepEqual(tex.getSize(),[1024,1024])
const chunks=buf=>{
  const parts={}
  for(let i=12;i+8<=buf.length;){
    const length=buf.readUInt32LE(i+4),end=i+8+length+(length&1)
    parts[buf.toString('ascii',i,i+4)]=buf.subarray(i,end)
    i=end
  }
  return parts
}
const original=chunks(src)
assert(original['VP8 ']&&!original.ALPH)
const control=await sharp(await readFile(mask)).webp({quality:79,alphaQuality:100,effort:6}).toBuffer()
const packed=chunks(control)
assert(packed.VP8X&&packed.ALPH)
const riff=Buffer.alloc(12);riff.write('RIFF',0);riff.write('WEBP',8)
const x=Buffer.from(packed.VP8X);x[8]=16 // alpha; do not signal discarded source metadata
const rest=Buffer.concat([x,packed.ALPH,original['VP8 ']])
riff.writeUInt32LE(rest.length+4,4)
const texture=Buffer.concat([riff,rest])
assert(chunks(texture)['VP8 '].equals(original['VP8 ']))
const before=await sharp(src).removeAlpha().raw().toBuffer()
const after=await sharp(texture).removeAlpha().raw().toBuffer()
assert(before.equals(after),'Composited WebP unexpectedly changed source RGB')
tex.setImage(texture)
root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
  .setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
await writeFile(output,await io.writeBinary(doc))
console.log('Lip atlas:',texture.length,'bytes, unchanged original RGB, alpha delta',texture.length-src.length)
