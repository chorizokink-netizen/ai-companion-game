/** Transport the Blender-baked stubble atlas without changing proxy anatomy. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [command,input,work,output]=process.argv.slice(2)
if(!command||!input||!work)throw Error('Usage: pack-stubble-v16.mjs extract|inject man.glb WORK [OUTPUT.glb]')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot()
const beard=r.listNodes().find(n=>n.getName()==='Male_Beard_V6')
if(!beard)throw Error('Missing beard proxy')
const primitive=beard.getMesh().listPrimitives()[0],material=primitive.getMaterial(),texture=material.getBaseColorTexture()
const array=a=>Buffer.from(a.getArray().buffer,a.getArray().byteOffset,a.getArray().byteLength)
if(command==='extract'){
  await fs.mkdir(work,{recursive:true})
  const map=[['position',primitive.getAttribute('POSITION')],['normal',primitive.getAttribute('NORMAL')],
    ['uv',primitive.getAttribute('TEXCOORD_0')],['indices',primitive.getIndices()]]
  for(const [name,a] of map)await fs.writeFile(path.join(work,name+'.bin'),array(a))
  const original=texture.getMimeType()==='image/webp'?'original.webp':'original.png'
  await fs.writeFile(path.join(work,original),texture.getImage())
  const [width,height]=texture.getSize()
  await fs.writeFile(path.join(work,'stubble.json'),JSON.stringify({
    indexType:primitive.getIndices().getArray().constructor.name,original,width,height
  }))
}else if(command==='inject'){
  if(!output)throw Error('Output GLB required')
  const newImage=await sharp(path.join(work,'stubble-v16.png')).webp({quality:80,alphaQuality:96,effort:5}).toBuffer()
  if(newImage.length>texture.getImage().length)throw Error('Stubble texture exceeds prior mobile budget')
  texture.setName('Fine stubble • Blender bake').setImage(newImage).setMimeType('image/webp')
  material.setAlphaMode('BLEND').setRoughnessFactor(.95).setMetallicFactor(0)
  const ext=r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
  ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  const bytes=await io.writeBinary(d)
  if(bytes.length>(await fs.stat(input)).size)throw Error('Male model exceeds prior mobile budget')
  await fs.writeFile(output,bytes)
  console.log('Male v16:',bytes.length,'GLB bytes;',newImage.length,'stubble WebP bytes')
}else throw Error('Expected extract or inject')
