/** Glue only: load glTF accessors, transport Blender's edits, repack meshopt.
Run after the V9 clothes pack to preserve its garment/fitted-skin selections. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'
import {Matrix4,Vector3} from 'three'

const [phase,models,work,out]=process.argv.slice(2)
const proportions=process.argv.includes('--proportions-v10')
if(!['extract','inject'].includes(phase)||!models||!work||phase==='inject'&&!out)throw Error(
  'Usage: hand-idle-v9-io.mjs extract|inject V9_MODELS WORK [OUT_MODELS]')
const arrays={Float32Array,Uint32Array,Uint16Array,Uint8Array}
const attrs=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0']
const clips=new Set(['idle','sit_sofa','watch_movie'])
const files=(await fs.readdir(models)).filter(name=>/^(?:man|woman|outfit-(?:wo)?man-.+)\.glb$/.test(name))
const selection=d=>d.getRoot().listNodes().filter(n=>/^(?:Female|Male)_Body$|^Skin_[FM]_/.test(n.getName()))
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
if(phase==='inject')await fs.mkdir(out,{recursive:true})
const manifest=phase==='inject'?JSON.parse(await fs.readFile(path.join(models,'manifest.json'),'utf8')):undefined
const authored=phase==='inject'&&!proportions?await io.read(path.join(work,'standing-seated.glb')):undefined
const exists=fp=>fs.stat(fp).then(()=>true,()=>false)
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const readArray=async (file,type)=>{
  const raw=await fs.readFile(file)
  return new arrays[type](raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
}
for(const name of files){
  const dir=path.join(work,name.slice(0,-4))
  const doc=await io.read(path.join(models,name))
  const nodes=selection(doc)
  if(phase==='extract'){
    await fs.mkdir(dir,{recursive:true})
    const meta={}
    for(const node of nodes){
      const key=node.getName(),prim=node.getMesh().listPrimitives()[0]
      meta[key]={arrays:{},joints:[]}
      for(const [n,acc] of [...attrs.map(a=>[a,prim.getAttribute(a)]),['indices',prim.getIndices()]]){
        if(!acc)continue
        const a=acc.getArray()
        meta[key].arrays[n]=a.constructor.name
        await fs.writeFile(path.join(dir,key+'.'+n+'.bin'),bytes(a))
      }
      meta[key].jointWeightsNormalized=prim.getAttribute('WEIGHTS_0').getNormalized()
      meta[key].joints=node.getSkin().listJoints().map(j=>({name:j.getName(),p:j.getWorldMatrix().slice(12,15)}))
    }
    await fs.writeFile(path.join(dir,'source.json'),JSON.stringify(meta))
  }else{
    const meta=JSON.parse(await fs.readFile(path.join(dir,'source.json'),'utf8'))
    for(const node of nodes){
      const key=node.getName(),prim=node.getMesh().listPrimitives()[0]
      for(const attr of attrs.slice(0,2)){
        const fp=path.join(dir,key+'.'+attr+'.new')
        if(await exists(fp))prim.getAttribute(attr).setArray(await readArray(fp,meta[key].arrays[attr]))
      }
    }
    if(proportions)updateFingerRest(doc,JSON.parse(await fs.readFile(path.join(dir,'finger-rest.json'),'utf8')))
    else if(!name.startsWith('outfit-'))updateAnimations(doc)
    const root=doc.getRoot(),[buf,...extra]=root.listBuffers()
    for(const a of root.listAccessors())a.setBuffer(buf)
    for(const b of extra)b.dispose()
    const ext=root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
      ??doc.createExtension(EXTMeshoptCompression)
    ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
    const data=await io.writeBinary(doc)
    await fs.writeFile(path.join(out,name),data)
    if(!manifest.files[name])throw Error('Missing model entry for '+name)
    manifest.files[name]={bytes:data.byteLength,sha256:createHash('sha256').update(data).digest('hex')}
    console.log(name,data.byteLength)
  }
}

if(manifest)await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')

function updateAnimations(doc){
  const original=doc.getRoot().listAnimations()
  const src=authored.getRoot().listAnimations()
  const buffer=doc.getRoot().listBuffers()[0]
  const owned=new Map()
  const arrayKey=(a,set)=>a.getType()+':'+a.getComponentType()+':'+createHash('sha1').update(bytes(set)).digest('hex')
  for(const name of clips){
    const from=src.find(c=>c.getName()===name)
    const to=original.find(c=>c.getName()===name)
    if(!from||!to)throw Error('Missing authored animation '+name)
    const key=c=>c.getTargetNode().getName()+'.'+c.getTargetPath()
    const byName=new Map(from.listChannels().filter(c=>c.getTargetPath()!=='weights').map(c=>[key(c),c]))
    const copied=new Map(), unused=new Set()
    const copy=(a,precision=0)=>{
      const tag=(precision?'q':'r')
      const handle=copied.get(a)?.[tag]
      if(handle)return handle
      const val=a.getArray().slice()
      if(precision)for(let i=0;i<val.length;i++)val[i]=Math.round(precision*val[i])/precision
      const id=arrayKey(a,val)
      if(!owned.has(id))owned.set(id,doc.createAccessor(a.getName()).setBuffer(buffer).setType(a.getType())
        .setArray(val).setNormalized(a.getNormalized()))
      const output=owned.get(id)
      copied.set(a,{...copied.get(a),[tag]:output})
      return output
    }
    let n=0
    for(const c of to.listChannels()){
      const kind=c.getTargetPath(), joint=c.getTargetNode().getName()
      // The Blender rig only keys animated local translations on Hips.
      // Keep every original rest offset and scale (and every facial curve).
      if(kind!=='rotation'&&!(kind==='translation'&&joint==='Hips'))continue
      const next=byName.get(key(c))?.getSampler()
      if(!next)continue
      const old=c.getSampler()
      unused.add(old.getInput());unused.add(old.getOutput())
      // Most skeletal tracks own their sampler; a shared sampler would also
      // change an unrelated target. Fork it where needed.
      const jointly=to.listChannels().filter(x=>x.getSampler()===old).length>1
      const sampler=jointly?doc.createAnimationSampler():old
      if(jointly){to.addSampler(sampler);c.setSampler(sampler)}
      sampler.setInterpolation(next.getInterpolation()).setInput(copy(next.getInput())).setOutput(copy(next.getOutput(),100_000))
      n++
    }
    for(const acc of unused)if(acc.listParents().every(p=>p.propertyType==='Root'))acc.dispose()
    if(n<50)throw Error('Too few Blender bone channels matched for '+name+': '+n)
  }
}

// The Blender sculpt supplies absolute rest locations for the shorter digit
// hinges. Retain all original angles and compensate old authored translation
// channels so a clip does not restore the superseded rest positions.
function updateFingerRest(doc,rest) {
  const root=doc.getRoot(),delta=new Map(),restWorld=new Map(),restLocal=new Map();
  for(const node of root.listNodes()){
    const p=rest[node.getName()];if(!p)continue;
    const parent=node.getParentNode(), parentWorld=new Matrix4().fromArray(parent.getWorldMatrix());
    const parentPos=rest[parent.getName()];
    if(parentPos)parentWorld.setPosition(...parentPos);
    const local=new Vector3(...p).applyMatrix4(parentWorld.invert()).toArray();
    delta.set(node,local.map((v,i)=>v-node.getTranslation()[i]));
    restWorld.set(node,new Matrix4().fromArray(node.getWorldMatrix()).setPosition(...p));
    // Keep parent/world lookups stable until all original offsets are read.
    restLocal.set(node,local);
  }
  for(const [node,local] of restLocal)node.setTranslation(local);
  const oldBind=new Set();
  for(const skin of root.listSkins()){
    const ref=skin.getInverseBindMatrices(), joints=skin.listJoints();
    if(!ref||!joints.some(j=>restWorld.has(j)))continue;
    const array=ref.getArray().slice();
    joints.forEach((j,i)=>{
      const w=restWorld.get(j);if(w)array.set(w.clone().invert().toArray(),i*16);
    });
    oldBind.add(ref);
    skin.setInverseBindMatrices(doc.createAccessor(ref.getName()).setBuffer(ref.getBuffer()).setType(ref.getType()).setArray(array));
  }
  for(const a of oldBind)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose();
  const oldAnim=new Set(),cache=new Map();
  for(const clip of root.listAnimations()){
    for(const channel of clip.listChannels()){
      if(channel.getTargetPath()!=='translation')continue;
      const node=channel.getTargetNode(), shift=delta.get(node);if(!shift)continue;
      const sampler=channel.getSampler(),source=sampler.getOutput();
      const id=node.getName()+':'+sampler.getInterpolation()+':'+source.getArray().length+':'+createHash('sha1').update(bytes(source.getArray())).digest('hex');
      if(!cache.has(id)){
        const arr=source.getArray().slice(), spline=sampler.getInterpolation()==='CUBICSPLINE';
        for(let i=0;i<arr.length;i+=3)if(!spline||i%9===3)for(let k=0;k<3;k++)arr[i+k]+=shift[k];
        cache.set(id,doc.createAccessor(source.getName()).setBuffer(source.getBuffer()).setType(source.getType()).setArray(arr));
      }
      oldAnim.add(source);
      if(clip.listChannels().filter(c=>c.getSampler()===sampler).length>1){
        const replacement=doc.createAnimationSampler().setInterpolation(sampler.getInterpolation()).setInput(sampler.getInput());
        clip.addSampler(replacement);channel.setSampler(replacement);replacement.setOutput(cache.get(id));
      }else sampler.setOutput(cache.get(id));
    }
  }
  for(const a of oldAnim)if(a.listParents().every(p=>p.propertyType==='Root'))a.dispose();
}
