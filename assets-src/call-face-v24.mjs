/** Extract released face UVs or compress Blender's linear call-detail atlas. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'

const [command,input,output,sex]=process.argv.slice(2)
if(!['extract','pack'].includes(command)||!input||!output)throw Error('Use extract MODEL.glb WORK man|woman | pack WORK OUTPUT_WEBP')
if(command==='pack'){
  await sharp(path.join(input,'call-face-rgba.png')).webp({lossless:true,effort:6}).toFile(output)
  console.log((await fs.stat(output)).size,output)
  process.exit(0)
}
if(!['man','woman'].includes(sex))throw Error('Specify man or woman')
await fs.mkdir(output,{recursive:true})
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const d=await io.read(input),r=d.getRoot(),prefix=sex==='man'?'Male_':'Female_'
const get=a=>r.listNodes().find(n=>n.getName()===prefix+a)?.getMesh()?.listPrimitives()[0]
function raw(a,index=false){
  const n=a.getCount(),s=a.getElementSize(),out=new(index?Uint32Array:Float32Array)(n*s),row=new Array(s)
  for(let i=0;i<n;i++){a.getElement(i,row);out.set(row,i*s)}
  return Buffer.from(out.buffer)
}
for(const part of ['Body','Brows','Lashes']){
  const p=get(part)
  if(!p)throw Error('Missing released '+prefix+part)
  if(part==='Body'){
    const attrs=[['position',p.getAttribute('POSITION')],['uv',p.getAttribute('TEXCOORD_0')],['index',p.getIndices()]]
    for(const [name,a] of attrs)await fs.writeFile(path.join(output,name+'.bin'),raw(a,name==='index'))
  }
  const t=p.getMaterial()?.getBaseColorTexture()
  if(!t)continue
  const pix=await sharp(t.getImage()).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height}=pix.info
  const a=Buffer.alloc(width*height)
  for(let i=0;i<a.length;i++)a[i]=pix.data[4*i+3]
  await fs.writeFile(path.join(output,part+'.alpha'),a)
  await fs.writeFile(path.join(output,part+'.json'),JSON.stringify({width,height}))
  console.log(part,width,height,a.reduce((m,n)=>Math.min(m,n),255),a.reduce((m,n)=>Math.max(m,n),0),t.getName())
}
