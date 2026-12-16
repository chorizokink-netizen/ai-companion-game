/** Lossless accessor transport around the Blender-authored sculpt. No geometry is designed here. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const [phase,models,work,out]=process.argv.slice(2)
const files=['man.glb','woman.glb',...(await fs.readdir(models)).filter(name=>/^outfit-(wo)?man-.+\.glb$/.test(name))]
if(phase==='inject')await fs.mkdir(out,{recursive:true})
const attrs=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0']
const arrays={Float32Array,Uint32Array,Uint16Array,Uint8Array}
const selected=(doc)=>doc.getRoot().listNodes().filter(n=>/^(?:Female|Male)_(?:Body|Brows|Lashes|Teeth)$|^Skin_[FM]_/.test(n.getName()))
const imageSlots=new Map([['Male_Body','skin'],['Male_Brows','brows'],['Female_Body','female-skin']])
const readArray=async (file,type)=>{
  const raw=await fs.readFile(file)
  return new arrays[type](raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
}
for(const name of files){
  const dir=path.join(work,name.slice(0,-4))
  const source=await io.read(path.join(models,name))
  const nodes=selected(source)
  if(phase==='extract'){
    await fs.mkdir(dir,{recursive:true})
    const meta={}
    const write=async (obj,prefix,key)=>{
      if(!obj)return
      const array=obj.getArray()
      meta[prefix][key]=array.constructor.name
      await fs.writeFile(path.join(dir,prefix+'.'+key+'.bin'),Buffer.from(array.buffer,array.byteOffset,array.byteLength))
    }
    for(const node of nodes){
      const key=node.getName()
      const prim=node.getMesh().listPrimitives()[0]
      meta[key]={}
      const jobs=[write(prim.getIndices(),key,'indices'),...attrs.map(attr=>write(prim.getAttribute(attr),key,attr))]
      for(const [i,target] of prim.listTargets().entries())for(const attr of attrs.slice(0,2))jobs.push(write(target.getAttribute(attr),key,i+'-'+attr))
      const slot=imageSlots.get(key),tex=prim.getMaterial()?.getBaseColorTexture()
      if(slot&&tex){
        const fn=slot+(tex.getMimeType()==='image/webp'?'.webp':'.png')
        meta[key].texture=fn
        jobs.push(fs.writeFile(path.join(dir,fn),tex.getImage()))
      }
      await Promise.all(jobs)
    }
    await fs.writeFile(path.join(dir,'source.json'),JSON.stringify(meta))
  }else if(phase==='inject'){
    const meta=JSON.parse(await fs.readFile(path.join(dir,'source.json'),'utf8'))
    const replace=async (obj,prefix,key)=>{
      const type=meta[prefix][key]
      if(!type||!obj)return
      const fp=path.join(dir,prefix+'.'+key+'.new')
      if(await fs.stat(fp).catch(()=>null))obj.setArray(await readArray(fp,type))
    }
    for(const node of nodes){
      const key=node.getName(),prim=node.getMesh().listPrimitives()[0]
      const jobs=attrs.slice(0,2).map(attr=>replace(prim.getAttribute(attr),key,attr))
      for(const [i,target] of prim.listTargets().entries())for(const attr of attrs.slice(0,2))jobs.push(replace(target.getAttribute(attr),key,i+'-'+attr))
      const fp=path.join(dir,imageSlots.get(key)+'-v6.png')
      if(imageSlots.has(key)&&await fs.stat(fp).catch(()=>null)){
        const tex=prim.getMaterial().getBaseColorTexture()
        tex.setImage(await fs.readFile(fp)).setMimeType('image/png')
      }
      await Promise.all(jobs)
    }
    if(name==='man.glb')await beard(source,dir,nodes.find(n=>n.getName()==='Male_Body'))
    await io.write(path.join(out,name),source)
  }else throw Error('Usage: face-io.mjs extract|inject model-dir work-dir [out-dir]')
}
async function beard(d,dir,body){
  const key='Male_Beard_V6',meta=JSON.parse(await fs.readFile(path.join(dir,'beard.json'),'utf8'))
  const source=body.getMesh().listPrimitives()[0],buf=d.getRoot().listBuffers()[0]
  const attach=async (attr,type)=>d.createAccessor(key+' '+attr).setType(type).setBuffer(buf).setArray(await readArray(path.join(dir,key+'.'+attr+'.bin'),meta[attr]))
  const texture=d.createTexture('Beard fibers • Blender bake').setImage(await fs.readFile(path.join(dir,'beard-v6.png'))).setMimeType('image/png')
  const mat=d.createMaterial('Beard_V6').setBaseColorTexture(texture).setAlphaMode('BLEND')
    .setMetallicFactor(0).setRoughnessFactor(.83).setDoubleSided(true)
  const p=d.createPrimitive().setMaterial(mat).setIndices(await attach('indices','SCALAR'))
  for(const attr of attrs)p.setAttribute(attr,await attach(attr,source.getAttribute(attr).getType()))
  for(const [i,target] of source.listTargets().entries()){
    const target2=d.createPrimitiveTarget(target.getName())
    for(const attr of attrs.slice(0,2))if(meta[i+'-'+attr])target2.setAttribute(attr,await attach(i+'-'+attr,'VEC3'))
    p.addTarget(target2)
  }
  const mesh=d.createMesh(key).addPrimitive(p).setExtras({...body.getMesh().getExtras()}).setWeights(body.getMesh().getWeights())
  const n=d.createNode(key).setMesh(mesh).setSkin(body.getSkin())
  body.getParentNode().addChild(n)
  for(const a of d.getRoot().listAnimations()){
    const morph=a.listChannels().find(c=>c.getTargetNode()===body&&c.getTargetPath()==='weights')
    if(morph)a.addChannel(d.createAnimationChannel(key+' speech').setSampler(morph.getSampler()).setTargetNode(n).setTargetPath('weights'))
  }
}
