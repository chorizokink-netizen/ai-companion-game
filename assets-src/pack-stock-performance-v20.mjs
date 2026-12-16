/** Lossless meshopt transport for Blender-baked official MPFB pose deltas.
 * No generated geometry, texture, animation synthesis, or base accessor edit. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,source,work,out,manBase]=process.argv.slice(2)
if(!['extract','inject'].includes(command)||!source||!work||command==='inject'&&!out)
  throw Error('Use extract|inject MODEL_DIR WORK_DIR [OUTPUT_DIR] [OVERRIDE_MAN.glb]')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const files=['man.glb',...(await fs.readdir(source)).filter(f=>/^outfit-man-.+\.glb$/.test(f)),'activities/life-v12.glb']
const match=/^(Male_(Body|Beard_V6|Teeth|Lashes|Brows)|Skin_M_.+)$/
const names=['Blink_Left','Blink_Right','Mouth_Open','Mouth_Wide','Mouth_Round','Smile']
const emotions=['Joy','Thought','Sadness','Surprise','ShySmile']
const targets={Body:names,Beard_V6:names,Lashes:names,Teeth:['Mouth_Open','Mouth_Wide','Mouth_Round'],Brows:[]}
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const floats=b=>new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))
const raw=(a,t=Float32Array)=>{
  const size=a.getElementSize(),out=new t(a.getCount()*size),row=new Array(size)
  for(let i=0;i<a.getCount();i++){a.getElement(i,row);out.set(row,i*size)}
  return out
}
const load=(dir,id)=>fs.readFile(path.join(dir,id+'.bin')).then(floats)
const runs=[]
const data=command==='inject'?JSON.parse(await fs.readFile(path.join(work,'performance.json'),'utf8')):null
for(const file of files){
  if(command==='extract'&&file.startsWith('activities/'))continue
  const d=await io.read(file==='man.glb'&&manBase?manBase:path.join(source,file))
  const r=d.getRoot(),buf=r.listBuffers()[0],unused=new Set()
  const acc=(a,count=3)=>d.createAccessor().setBuffer(buf).setType(count===3?'VEC3':'SCALAR').setArray(a)
  const quant=(a,normal=false)=>{
    if(!r.listExtensionsUsed().some(e=>e.extensionName==='KHR_mesh_quantization'))d.createExtension(KHRMeshQuantization).setRequired(true)
    return acc(normal?Int8Array.from(a,x=>Math.round(Math.max(-1,Math.min(1,x))*127)):
                      Int16Array.from(a,x=>Math.round(Math.max(-1,Math.min(1,x))*32767))).setNormalized(true)
  }
  const key=file.split(/[/.]/g).join('-'),nodes=r.listNodes().filter(n=>match.test(n.getName())&&n.getMesh())
  const entries=[]
  for(const node of nodes){
    const mesh=node.getMesh(),old=mesh.getExtras().targetNames??[],name=node.getName()
    const part=name.startsWith('Skin_M_')?'Body':name.slice(5)
    const targetNames=targets[part]
    if(!targetNames?.length&&part!=='Brows')continue
    for(const [j,p] of mesh.listPrimitives().entries()){
      const id=name+'-'+j,dir=path.join(work,key,id)
      entries.push({name,part,dir,id})
      if(command==='extract'){
        await fs.mkdir(dir,{recursive:true})
        for(const [label,a,t] of [
          ['POSITION',p.getAttribute('POSITION')],['NORMAL',p.getAttribute('NORMAL')],
          ['INDEX',p.getIndices(),Uint32Array],
        ])await fs.writeFile(path.join(dir,label+'.bin'),bytes(raw(a,t)))
        continue
      }
      if(!targetNames.length)continue
      const oldTargets=p.listTargets()
      for(const row of oldTargets){for(const a of row.listAttributes())unused.add(a);p.removeTarget(row);row.dispose()}
      const positionExpected=p.getAttribute('POSITION').getCount()*3
      for(const name of targetNames){
        const position=await load(dir,name+'.POSITION')
        if(position.length!==positionExpected)throw Error('Incorrect Blender delta length '+file+'/'+id)
        const normal=await load(dir,name+'.NORMAL')
        if(normal.length!==positionExpected)throw Error('Incorrect Blender normal length '+file+'/'+id)
        p.addTarget(d.createPrimitiveTarget(name).setAttribute('POSITION',quant(position)).setAttribute('NORMAL',quant(normal,true)))
      }
    }
    if(command==='inject'&&targetNames.length){
      mesh.setExtras({...mesh.getExtras(),targetNames}).setWeights(targetNames.map(()=>0))
      if(node.getWeights().length)node.setWeights(targetNames.map(()=>0))
      if(!old.length)continue
      for(const anim of r.listAnimations())for(const ch of anim.listChannels()){
        if(ch.getTargetNode()!==node||ch.getTargetPath()!=='weights')continue
        const sampler=ch.getSampler(),output=sampler.getOutput()
        const previous=output.getArray()
        if(previous.length%old.length)throw Error('Unexpected non-integral animation weights stride')
        const samples=previous.length/old.length,next=new Float32Array(samples*targetNames.length)
        for(let i=0;i<samples;i++)for(const [to,alias] of targetNames.entries()){
          const from=old.indexOf(alias)
          if(from>=0)next[i*targetNames.length+to]=previous[i*old.length+from]
        }
        // Clone before editing because a pack may share this sample accessor.
        sampler.setOutput(acc(next,1));unused.add(output)
      }
    }
  }
  runs.push({file,key,entries})
  if(command==='inject'){
    if(file.startsWith('activities/')){
      const male=/^FaceExpressionsMan(?:Body|Beard|Brows|Lashes|Teeth|Eyes)$/
      for(const node of r.listNodes())if(male.test(node.getName())){
        const mesh=node.getMesh()
        for(const p of mesh.listPrimitives()){
          for(const a of p.listAttributes())unused.add(a)
          for(const t of p.listTargets()){
            for(const a of t.listAttributes())unused.add(a)
            p.removeTarget(t);t.dispose()
          }
          mesh.removePrimitive(p);p.dispose()
        }
        node.dispose();mesh.dispose()
      }
      for(const row of data.carriers){
        const pathTo=path.join(work,'carriers',row.part)
        const p=d.createPrimitive().setMode(0).setAttribute('POSITION',acc(await load(pathTo,'POSITION')))
        for(const name of emotions){
          p.addTarget(d.createPrimitiveTarget(name)
           .setAttribute('POSITION',quant(await load(pathTo,name+'.POSITION')))
           .setAttribute('NORMAL',quant(await load(pathTo,name+'.NORMAL'),true)))
        }
        const mesh=d.createMesh('FaceExpressionsMan'+row.part).addPrimitive(p).setWeights(emotions.map(()=>0)).setExtras({targetNames:emotions})
        r.getDefaultScene().addChild(d.createNode(mesh.getName()).setMesh(mesh))
      }
    }
    for(const a of unused)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
    const ext=r.listExtensionsUsed().find(e=>e.extensionName==='EXT_meshopt_compression')??d.createExtension(EXTMeshoptCompression)
    ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
    const dest=path.join(out,file);await fs.mkdir(path.dirname(dest),{recursive:true});await io.write(dest,d)
    console.log(file,(await fs.stat(dest)).size)
  }
}
if(command==='extract')await fs.writeFile(path.join(work,'performance-input.json'),JSON.stringify(runs,null,2))
