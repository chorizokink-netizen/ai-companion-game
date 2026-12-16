/** Pack Blender-authored male lip deltas, and clear the idle-only Smile track. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [phase,models,work,output]=process.argv.slice(2)
if(!['extract','inject'].includes(phase)||!models||!work)throw Error('Use extract|inject model-dir work-dir [out-dir]')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const files=['man.glb',...(await fs.readdir(models)).filter(name=>/^outfit-man-.+\.glb$/.test(name)),
 'customization-v15.glb','activities/life-v12.glb']
const choose=(doc)=>doc.getRoot().listNodes().filter(n=>/^(?:Male_Body|Male_Beard_V6|Skin_M_.+|Face(?:Expressions|Customization)Man(?:Body|Beard))$/.test(n.getName()))
const attrs=['POSITION','NORMAL']

function decoded(a){
  const n=a.getCount(),k=a.getElementSize(),data=new Float32Array(n*k),row=new Array(k)
  for(let i=0;i<n;i++){a.getElement(i,row);data.set(row,i*k)}
  return data
}
function convert(data,source){
  const Type=source.getArray().constructor
  if(!source.getNormalized())return Type.from(data)
  const max=new Map([[Int8Array,127],[Int16Array,32767],[Uint8Array,255],[Uint16Array,65535]]).get(Type)
  if(!max)throw Error('Unsupported normalized accessor '+Type.name)
  const min=Type===Int8Array||Type===Int16Array?-max:0
  return Type.from(data,x=>Math.max(min,Math.min(max,Math.round(x*max))))
}
const runs=[]
if(phase==='extract')await fs.mkdir(work,{recursive:true})
for(const file of files){
  const source=path.join(models,file)
  const doc=await io.read(source)
  const nodes=choose(doc)
  const key=file.replace(/[/.]/g,'-')
  const meshes=[]
  const orphan=new Set()
  for(const node of nodes){
    const name=node.getName(),mesh=node.getMesh()
    const targets=mesh.getExtras().targetNames??[]
    for(const [j,primitive] of mesh.listPrimitives().entries()){
      const id=name+'-'+j,dir=path.join(work,key,id)
      if(phase==='extract')await fs.mkdir(dir,{recursive:true})
      meshes.push({id,name,targets})
      if(phase==='extract'){
        for(const [label,a] of [['UV0',primitive.getAttribute('TEXCOORD_0')],['INDEX',primitive.getIndices()]]){
          if(!a)continue
          const values=label==='INDEX'?Uint32Array.from(a.getArray()):decoded(a)
          await fs.writeFile(path.join(dir,label+'.bin'),Buffer.from(values.buffer,values.byteOffset,values.byteLength))
        }
      }
      for(const [i,object] of [[-1,primitive],...primitive.listTargets().entries()]){
        for(const at of attrs){
          const a=object.getAttribute(at)
          if(!a)continue
          if(phase==='inject'&&i<0)continue // The neutral surface is a separate Blender pass.
          const label=(i>=0?i+'-':'')+at
          const filename=path.join(dir,label+(phase==='extract'?'.bin':'.new'))
          if(phase==='extract'){
            const values=decoded(a)
            await fs.writeFile(filename,Buffer.from(values.buffer,values.byteOffset,values.byteLength))
          }else{
            const bytes=await fs.readFile(filename).catch(e=>{if(e.code==='ENOENT')return null;throw e})
            if(!bytes)continue
            const values=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
            if(values.length!==a.getArray().length)throw Error('Packed accessor length mismatch in '+file+'/'+label)
            const c=a.clone().setArray(convert(values,a))
            object.setAttribute(at,c)
            orphan.add(a)
          }
        }
      }
    }
  }
  if(file==='man.glb'&&phase==='extract'){
    const idle=doc.getRoot().listAnimations().find(a=>a.getName()==='idle')
    if(!idle)throw Error('Missing male idle')
    const mouth=idle.listChannels().find(c=>c.getTargetNode().getName()==='Male_Body'&&c.getTargetPath()==='weights')
    const samples=mouth.getSampler().getInput().getArray()
    await fs.writeFile(path.join(work,'idle-times.bin'),Buffer.from(samples.buffer,samples.byteOffset,samples.byteLength))
  }
  if(phase==='inject'){
    // v18 idle had a spontaneous 0–10% Smile despite zero emotion and
    // slider weights. Clear only the Smile element of these male tracks;
    // all blink, speech, gesture and female animation samples stay intact.
    if(file==='man.glb'){
      const idle=doc.getRoot().listAnimations().find(a=>a.getName()==='idle')
      if(!idle)throw Error('Missing male idle')
      const authored=await fs.readFile(path.join(work,'idle-smile.new'))
      const neutral=new Float32Array(authored.buffer.slice(authored.byteOffset,authored.byteOffset+authored.byteLength))
      for(const ch of idle.listChannels()){
        const node=ch.getTargetNode()
        if(ch.getTargetPath()!=='weights'||!/^Male_(Body|Beard_V6)$/.test(node.getName()))continue
        const names=node.getMesh().getExtras().targetNames,s=names.indexOf('Smile')
        if(s<0)throw Error('Missing Smile channel')
        const sampler=ch.getSampler(),out=sampler.getOutput(),array=out.getArray().slice()
        if(array.length!==neutral.length*names.length)throw Error('Unexpected male idle weights stride')
        for(const [sample,value] of neutral.entries())array[sample*names.length+s]=value
        sampler.setOutput(out.clone().setArray(array));orphan.add(out)
      }
    }
    // Repack only modified accessors. Shared female arrays are never mutated.
    for(const a of orphan)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
    const ext=doc.getRoot().listExtensionsUsed().find(e=>e.extensionName==='EXT_meshopt_compression')
      ??doc.createExtension(EXTMeshoptCompression)
    ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
    const dest=path.join(output,file)
    await fs.mkdir(path.dirname(dest),{recursive:true})
    await io.write(dest,doc)
    console.log(file,(await fs.stat(dest)).size)
  }
  runs.push({file,key,meshes})
}
if(phase==='extract')await fs.writeFile(path.join(work,'manifest.json'),JSON.stringify(runs,null,2))
