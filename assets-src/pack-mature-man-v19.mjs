/** Transport Blender's male identity conditioning without rewriting other controls. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,input,work,output]=process.argv.slice(2)
if(!['extract','inject'].includes(command)||!input||!work||command==='inject'&&(!output||input===output))
  throw Error('Use extract INPUT WORK or inject INPUT WORK OUTPUT')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot(),orphans=new Set()
if(command==='extract')await fs.mkdir(work,{recursive:true})
const parts=[]
for(const n of r.listNodes().filter(n=>n.getName().startsWith('FaceCustomizationMan')&&n.getMesh())){
  const mesh=n.getMesh(),keys=mesh.getExtras().targetNames??[]
  for(const [index,key] of keys.entries()){
    if(!/^Identity[1-4]$/.test(key))continue
    for(const [j,p] of mesh.listPrimitives().entries()){
    const x=p.listTargets()[index],name=n.getName()+'-'+j+'--'+key,dir=path.join(work,name)
    parts.push(name)
    if(command==='extract')await fs.mkdir(dir,{recursive:true})
    for(const [sem,a] of [['position',p.getAttribute('POSITION')],['identity',x.getAttribute('POSITION')],['normal',x.getAttribute('NORMAL')]]){
      if(!a)continue
      if(command==='extract'){
        const data=new Float32Array(a.getCount()*3), row=[0,0,0]
        for(let i=0;i<a.getCount();i++){a.getElement(i,row);data.set(row,i*3)}
        await fs.writeFile(path.join(dir,sem+'.bin'),Buffer.from(data.buffer))
      }else if(sem!=='position'){
        const raw=await fs.readFile(path.join(dir,sem+'.new'))
        const data=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
        const type=a.getArray().constructor
        if(data.length!==a.getArray().length)throw Error('Mature control accessor mismatch '+name)
        const max=type===Int16Array?32767:type===Int8Array?127:1
        const packed=a.getNormalized()?type.from(data,v=>Math.min(max,Math.max(-max,Math.round(v*max)))):type.from(data)
        x.setAttribute(sem==='identity'?'POSITION':'NORMAL',a.clone().setArray(packed))
        orphans.add(a)
      }
    }
    }
  }
}
if(!parts.length)throw Error('No male mature identity parts')
if(command==='extract')await fs.writeFile(path.join(work,'parts.json'),JSON.stringify(parts))
else{
  for(const a of orphans)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
  const e=r.listExtensionsUsed().find(e=>e.extensionName==='EXT_meshopt_compression')
  e.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  await io.write(output,d)
  console.log(parts, (await fs.stat(output)).size)
}
