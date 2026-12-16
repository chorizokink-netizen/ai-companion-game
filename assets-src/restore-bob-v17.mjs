/** Transport the exact archived v13 bob plus its local Blender tip bake. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {copyToDocument,prune} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,archive,work,current,output]=process.argv.slice(2)
if(!command||!archive||!work)throw Error('Usage: restore-bob-v17.mjs extract ARCHIVE WORK | inject ARCHIVE WORK CURRENT OUT')
const stable='11ed0ee79301c2bf34620d4f752ed91da51743791469ec70ebf4e96cb812248c'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const from=await fs.readFile(archive)
if(digest(from)!==stable)throw Error('Expected the original woman.glb from the approved life-v13 release.')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const source=await io.readBinary(from),src=source.getRoot().listNodes().find(n=>n.getName()==='Hair_F_Bob')
if(!src?.getMesh())throw Error('Missing archived bob')
const original=src.getMesh().listPrimitives()[0]
const raw=a=>Buffer.from(a.getArray().buffer,a.getArray().byteOffset,a.getArray().byteLength)
if(command==='extract'){
  await fs.mkdir(work,{recursive:true})
  const color=original.getAttribute('COLOR_0'),idx=original.getIndices()
  await fs.writeFile(path.join(work,'bob.json'),JSON.stringify({
    indexType:idx.getArray().constructor.name,colorType:color.getArray().constructor.name
  }))
  for(const [name,data] of [['position',original.getAttribute('POSITION')],['color',color],['indices',idx]])
    await fs.writeFile(path.join(work,name+'.bin'),raw(data))
}else if(command==='inject'){
  if(!current||!output)throw Error('Provide input and output avatar GLBs')
  const d=await io.read(current),r=d.getRoot()
  const old=r.listNodes().find(n=>n.getName()===src.getName())
  if(!old)throw Error('No current bob to replace')
  const mount=old.getParentNode(),restore=copyToDocument(d,source,[src]).get(src)
  const bob=restore.getMesh().listPrimitives()[0]
  const color=bob.getAttribute('COLOR_0'),Type=color.getArray().constructor
  const finished=await fs.readFile(path.join(work,'color-v17.bin'))
  const array=new Type(finished.buffer.slice(finished.byteOffset,finished.byteOffset+finished.byteLength))
  if(array.length!==color.getArray().length)throw Error('Blender tint array has the wrong count')
  color.setArray(array)
  const material=bob.getMaterial()
  old.dispose()
  mount.addChild(restore)
  for(const node of mount.listChildren())for(const p of node.getMesh().listPrimitives())
    p.setMaterial(material)
  await d.transform(prune({keepAttributes:true,keepSolidTextures:true,keepLeaves:true}))
  const [buffer,...extra]=r.listBuffers()
  for(const a of r.listAccessors())a.setBuffer(buffer)
  for(const b of extra)b.dispose()
  r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
    .setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  const packed=await io.writeBinary(d)
  if(packed.byteLength>from.byteLength+8192)throw Error('Restored avatar exceeded v13 mobile asset allowance: '+packed.byteLength)
  await fs.writeFile(output,packed)
  console.log(JSON.stringify({reference:stable,restored:digest(packed),bytes:packed.byteLength,
    bobPosition:digest(raw(bob.getAttribute('POSITION'))),referencePosition:digest(raw(original.getAttribute('POSITION'))),
    bobAtlas:digest(bob.getMaterial().getBaseColorTexture().getImage())},null,2))
}else throw Error('Expected extract or inject')
