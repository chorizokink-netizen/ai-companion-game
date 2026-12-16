/** Extract exact male rig attachment bases or merge the new Blender male carrier. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {copyToDocument,prune} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,input,work,output]=process.argv.slice(2)
if(!['extract','merge','seat'].includes(command)||!input||!work||command!=='extract'&&(!output||output===input||output===work))
  throw Error('Use extract MAN.glb WORK | seat MAN.glb WORK OUTPUT.glb | merge OLD_CUSTOMIZATION.glb NEW_MALE.glb OUTPUT.glb')
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot()
if(command==='extract'){
  await fs.mkdir(work,{recursive:true})
  const parts=['Body','Beard','Teeth','Eyes','Brows','Lashes']
  for(const name of parts){
    const node=r.listNodes().find(n=>n.getName()==='Male_'+(name==='Beard'?'Beard_V6':name))
    const prim=node?.getMesh()?.listPrimitives()[0]
    if(!prim)throw Error('Missing fitted '+name)
    const attributes=[['POSITION',prim.getAttribute('POSITION')],['NORMAL',prim.getAttribute('NORMAL')],['INDEX',prim.getIndices()]]
    if(name==='Teeth'){
      const idx=(node.getMesh().getExtras().targetNames??[]).indexOf('Mouth_Open')
      if(idx>=0)attributes.push(['OPEN',prim.listTargets()[idx].getAttribute('POSITION')])
    }
    for(const [label,a] of attributes){
      const size=a.getElementSize(),n=a.getCount(),data=new (label==='INDEX'?Uint32Array:Float32Array)(size*n),row=new Array(size)
      for(let i=0;i<n;i++){a.getElement(i,row);data.set(row,i*size)}
      await fs.writeFile(path.join(work,name+'.'+label+'.bin'),Buffer.from(data.buffer))
    }
  }
}else if(command==='seat'){
  const parents=new Set()
  for(const name of ['Eyes','Lashes','Brows','Teeth']){
    const node=r.listNodes().find(n=>n.getName()==='Male_'+name)
    const p=node?.getMesh()?.listPrimitives()[0]
    if(!p)throw Error('Missing stock attachment '+name)
    for(const attr of ['POSITION','NORMAL']){
      const a=p.getAttribute(attr),raw=await fs.readFile(path.join(work,name+'.'+attr+'.new'))
      const data=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
      if(data.length!==a.getArray().length)throw Error('Stock attachment vertex count changed '+name)
      const Type=a.getArray().constructor,max=Type===Int8Array?127:Type===Int16Array?32767:Type===Uint16Array?65535:255
      const packed=a.getNormalized()?Type.from(data,v=>Math.min(max,Math.max(-max,Math.round(v*max)))):Type.from(data)
      p.setAttribute(attr,a.clone().setArray(packed));parents.add(a)
    }
  }
  for(const a of parents)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose()
  r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
   .setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  await io.write(output,d)
  console.log((await fs.stat(output)).size,output)
}else{
  const fresh=await io.read(work),male=/^FaceCustomizationMan(?:Body|Beard|Teeth|Eyes|Brows|Lashes)$/
  const nodes=fresh.getRoot().listNodes().filter(n=>male.test(n.getName())&&n.getMesh())
  const scene=r.getDefaultScene()??r.listScenes()[0]
  if(!nodes.some(n=>n.getName()==='FaceCustomizationManBody'))throw Error('Missing stock male body carrier')
  for(const n of r.listNodes())if(male.test(n.getName()))n.dispose()
  const map=copyToDocument(d,fresh,nodes)
  for(const n of nodes)scene.addChild(map.get(n))
  await d.transform(prune({keepAttributes:true,keepSolidTextures:true,keepLeaves:true}))
  const [buffer,...extra]=r.listBuffers()
  for(const a of r.listAccessors())a.setBuffer(buffer)
  for(const b of extra)b.dispose()
  r.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
   .setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  const data=await io.writeBinary(d)
  if(data.length>350000)throw Error('Customization package exceeds 350 KB: '+data.length)
  await fs.writeFile(output,data)
  console.log(data.length,nodes.map(n=>n.getName()))
}
