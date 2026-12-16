/** Preserve the approved stock carriers except the three male age targets. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import sharp from 'sharp'

const [command,input,work,output]=process.argv.slice(2)
if(!['extract','inject','atlas'].includes(command)||!input||!work||command==='inject'&&(!output||output===input))
  throw Error('Use extract CARRIER WORK MAN | inject CARRIER WORK OUTPUT | atlas BLENDER_PNG OUTPUT_WEBP')
if(command==='atlas'){
  await sharp(input).webp({lossless:true,effort:6}).toFile(work)
  console.log('Age detail atlas', (await fs.stat(work)).size)
  process.exit(0)
}
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot(),orphans=new Set()
if(command==='extract')await fs.mkdir(work,{recursive:true})
const parts=[]
function binary(a,index=false){
  const n=a.getCount(),s=a.getElementSize(),out=new(index?Uint32Array:Float32Array)(n*s),row=new Array(s)
  for(let i=0;i<n;i++){a.getElement(i,row);out.set(row,i*s)}
  return Buffer.from(out.buffer)
}
for(const n of r.listNodes().filter(n=>n.getName().startsWith('FaceCustomizationMan')&&n.getMesh())){
  const mesh=n.getMesh(),keys=mesh.getExtras().targetNames??[]
  for(const [j,g] of mesh.listPrimitives().entries()){
    const label=n.getName()+'-'+j,dir=path.join(work,label)
    if(command==='extract'){
      await fs.mkdir(dir,{recursive:true})
      await fs.writeFile(path.join(dir,'BASE.bin'),binary(g.getAttribute('POSITION')))
    }
    for(const [i,key] of keys.entries()){
      // V22's optional positive mature recipe reuses this verified stock
      // head-fat positive target. It is an input read, never overwritten.
      if(key==='PhysiqueFaceFull'&&command==='extract'){
        for(const sem of ['POSITION','NORMAL']){
          const a=g.listTargets()[i].getAttribute(sem)
          if(a)await fs.writeFile(path.join(dir,key+'.'+sem+'.bin'),binary(a))
        }
        continue
      }
      if(!['CustomAge','CustomAgeNeg','CustomAgeLines'].includes(key))continue
      const t=g.listTargets()[i];parts.push({label,key})
      for(const sem of ['POSITION','NORMAL']){
        const a=t.getAttribute(sem)
        if(!a)continue
        const base=path.join(dir,key+'.'+sem)
        if(command==='extract')await fs.writeFile(base+'.bin',binary(a))
        else{
          const raw=await fs.readFile(base+'.new')
          const data=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
          const type=a.getArray().constructor
          if(data.length!==a.getArray().length)throw Error('Age accessor size mismatch '+label)
          const max=type===Int16Array?32767:127
          const row=a.getNormalized()?type.from(data,v=>Math.min(max,Math.max(-max,Math.round(v*max)))):type.from(data)
          t.setAttribute(sem,a.clone().setArray(row));orphans.add(a)
        }
      }
    }
  }
}
if(!parts.length)throw Error('No v20 stock male age carrier found')
if(command==='extract'){
  await fs.writeFile(path.join(work,'parts.json'),JSON.stringify(parts))
  const man=await io.read(output)
  const p=man.getRoot().listNodes().find(n=>n.getName()==='Male_Body').getMesh().listPrimitives()[0]
  for(const [label,a] of [['POSITION',p.getAttribute('POSITION')],['UV',p.getAttribute('TEXCOORD_0')],['INDEX',p.getIndices()]])
    await fs.writeFile(path.join(work,'SKIN.'+label+'.bin'),binary(a,label==='INDEX'))
}else{
  for(const a of orphans)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
  r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression').setRequired(true)
    .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  await io.write(output,d)
  console.log('Optional face', (await fs.stat(output)).size)
}
