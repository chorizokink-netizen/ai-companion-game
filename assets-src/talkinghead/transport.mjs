/** Lossless import transport for Blender; runtime GLB encode after authoring. */
import path from 'node:path'
import fs from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {dedup, dequantize, prune, textureCompress} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [mode,source,output]=process.argv.slice(2)
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder})
if (mode==='prepare'){
  const d=await io.read(source),r=d.getRoot()
  for(const a of r.listAnimations())a.dispose()
  for(const ext of r.listExtensionsUsed())if(ext.extensionName==='EXT_meshopt_compression')ext.dispose()
  // Blender reads float UVs/normals reliably. Do not edit any positions, rig, or shape deltas.
  await d.transform(dequantize())
  for(const t of r.listTextures()){
    if(t.getMimeType()==='image/webp'){
      t.setImage(await sharp(t.getImage()).png().toBuffer()).setMimeType('image/png').setURI('')
    }
  }
  for(const ext of r.listExtensionsUsed())if(ext.extensionName==='EXT_texture_webp')ext.dispose()
  await io.write(output,d)
}else if(mode==='pack'){
  const d=await io.read(source),r=d.getRoot()
  await d.transform(prune({keepAttributes:true}),dedup(),textureCompress({encoder:sharp,targetFormat:'webp',quality:88,resize:[1024,1024]}))
  d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  const bytes=await io.writeBinary(d)
  if(bytes.length>5_000_000)throw Error('5 MB cap exceeded: '+bytes.length)
  await fs.mkdir(path.dirname(output),{recursive:true})
  await fs.writeFile(output,bytes)
  console.log(path.basename(output),bytes.length)
}else throw Error('Use prepare|pack SOURCE OUTPUT')
