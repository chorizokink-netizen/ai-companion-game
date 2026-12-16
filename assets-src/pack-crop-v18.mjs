/** Insert the Blender male crop without changing other avatar payloads. */
import * as fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {copyToDocument,prune,textureCompress} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'
import {Color} from 'three'

const [input,crop,output]=process.argv.slice(2)
if(!input||!crop||!output||input===output)throw Error('Usage: pack-crop-v18.mjs INPUT_MAN.glb CROP.glb OUTPUT_MAN.glb (distinct paths)')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const source=await io.read(crop), groom=source.getRoot().listNodes().find(n=>n.getName()==='Hair_M_Crop')
const doc=await io.read(input),r=doc.getRoot()
const original=r.listNodes().find(n=>n.getName()===groom?.getName())
if(!original?.getMesh()||!groom?.getMesh())throw Error('Missing male short crop')
const mount=original.getParentNode()
if(mount.getName()!=='Hair_V9_RestSpace'||mount.getParentNode()?.getName()!=='Head')
  throw Error('Male short crop missing the existing bind-space mount')
const replacement=copyToDocument(doc,source,[groom]).get(groom)
const primitive=replacement.getMesh().listPrimitives()[0],material=primitive.getMaterial()
material.setAlphaMode('MASK').setAlphaCutoff(.62).setDoubleSided(true).setRoughnessFactor(.91)
  .setBaseColorFactor([...new Color('#422921').toArray(),1])
const triangles=primitive.getIndices().getCount()/3
replacement.setExtras({...replacement.getExtras(),groomMetrics:{...groom.getExtras().groomMetrics,triangles}})
original.dispose();mount.addChild(replacement)
await doc.transform(prune({keepAttributes:true,keepSolidTextures:true,keepLeaves:true}),
  textureCompress({encoder:sharp,targetFormat:'webp',quality:73,resize:[328,287],pattern:/^Crop_Alpha_V18$/,formats:/png/}),
  textureCompress({encoder:sharp,targetFormat:'webp',quality:67,resize:[158,138],pattern:/^Crop_Normal_V18$/,formats:/png/}))
const [buffer,...extra]=r.listBuffers()
for(const a of r.listAccessors())a.setBuffer(buffer)
for(const b of extra)b.dispose()
r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
  .setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
const data=await io.writeBinary(doc)
await fs.writeFile(output,data)
console.log(JSON.stringify({triangles,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),
  textures:[material.getBaseColorTexture().getImage().length,material.getNormalTexture().getImage().length]}))
