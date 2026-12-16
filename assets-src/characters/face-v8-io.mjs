/** Lossless accessor transport around the Blender-authored sculpt. No geometry is designed here. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const [phase,models,work,out]=process.argv.slice(2)
const files=['man.glb','woman.glb',...(await fs.readdir(models)).filter(name=>/^outfit-(wo)?man-.+\.glb$/.test(name))]
if(phase==='inject')await fs.mkdir(out,{recursive:true})
const attrs=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0']
const arrays={Float32Array,Uint32Array,Uint16Array,Uint8Array}
const selected=(doc)=>doc.getRoot().listNodes().filter(n=>/^(?:Female|Male)_(?:Body|Brows|Lashes|Teeth|Eyes)$|^Skin_[FM]_/.test(n.getName()))
const imageSlots=new Map([['Female_Body','female-skin']])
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
      if(key.endsWith('_Teeth')){
        await replaceTeeth(source,dir,key,prim)
        continue
      }
      const jobs=attrs.slice(0,2).map(attr=>replace(prim.getAttribute(attr),key,attr))
      for(const [i,target] of prim.listTargets().entries())for(const attr of attrs.slice(0,2))jobs.push(replace(target.getAttribute(attr),key,i+'-'+attr))
      const fp=path.join(dir,imageSlots.get(key)+'-v8.png')
      if(imageSlots.has(key)&&await fs.stat(fp).catch(()=>null)){
        const tex=prim.getMaterial().getBaseColorTexture()
        const original=tex.getImage().byteLength
        let output
        for(const quality of [86,84,82,80]){
          output=await sharp(fp).webp({quality,effort:6}).toBuffer()
          if(output.byteLength<=original)break
        }
        tex.setImage(output).setMimeType('image/webp')
      }
      await Promise.all(jobs)
    }
    const root=source.getRoot()
    const [existing,...extra]=root.listBuffers()
    for(const a of root.listAccessors())a.setBuffer(existing)
    for(const b of extra)b.dispose()
    const ext=root.listExtensionsUsed().find(e=>e.extensionName==='EXT_meshopt_compression')
      ??source.createExtension(EXTMeshoptCompression)
    ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
    await io.write(path.join(out,name),source)
  }else throw Error('Usage: face-v8-io.mjs extract|inject model-dir work-dir [out-dir]')
}

async function replaceTeeth(doc,dir,key,prim){
  const meta=JSON.parse(await fs.readFile(path.join(dir,key+'.tooth.json'),'utf8'))
  const array=attr=>readArray(path.join(dir,key+'.'+attr+'.tooth'),meta[attr])
  for(const attr of ['POSITION','NORMAL','JOINTS_0','WEIGHTS_0'])
    prim.getAttribute(attr).setArray(await array(attr))
  const oldUv=prim.getAttribute('TEXCOORD_0')
  prim.setAttribute('TEXCOORD_0',null)
  oldUv?.dispose()
  prim.getIndices().setArray(await array('indices'))
  const colors=doc.createAccessor(key+' Blender enamel shades').setType('VEC4')
    .setBuffer(prim.getIndices().getBuffer()).setArray(await array('COLOR_0')).setNormalized(true)
  prim.setAttribute('COLOR_0',colors)
  const [target]=prim.listTargets()
  for(const attr of attrs.slice(0,2))target.getAttribute(attr).setArray(await array('0-'+attr))
  const mat=prim.getMaterial(),oldTexture=mat.getBaseColorTexture()
  mat.setBaseColorTexture(null).setRoughnessFactor(.45).setMetallicFactor(0).setBaseColorFactor([1,1,1,1])
  if(oldTexture&&oldTexture.listParents().every(p=>p.propertyType==='Root'))oldTexture.dispose()
}
