/** Transport only: the source alpha pattern is baked in Blender. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [input,work,output]=process.argv.slice(2)
if(!input||!work||!output)throw Error('Usage: pack-stubble-v18.mjs INPUT_MAN.glb WORK OUTPUT_MAN.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot()
const beard=r.listNodes().find(n=>n.getName()==='Male_Beard_V6')
if(!beard)throw Error('Missing beard proxy')
const tex=beard.getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture()
const source=path.join(work,'stubble-v18.png')
let img,alphaQuality=73
for(;alphaQuality>=68;alphaQuality--){
  img=await sharp(source).webp({quality:79,alphaQuality,effort:6}).toBuffer()
  if(img.length<=tex.getImage().length)break
}
const {width,height}=await sharp(img).metadata()
const [beforeWidth,beforeHeight]=tex.getSize()
if(width!==beforeWidth||height!==beforeHeight)throw Error('The atlas no longer lines up with its original proxy')
if(img.length>tex.getImage().length)throw Error('Stubble texture exceeds prior mobile budget')
tex.setImage(img).setMimeType('image/webp')
const ext=r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const bytes=await io.writeBinary(d)
if(bytes.length>(await fs.stat(input)).size)throw Error('Male model exceeds prior mobile budget')
await fs.writeFile(output,bytes)
const sha=buffer=>createHash('sha256').update(buffer).digest('hex')
console.log(JSON.stringify({bytes:bytes.length,atlas:img.length,alphaQuality,atlasSha256:sha(img),sha256:sha(bytes)}))
