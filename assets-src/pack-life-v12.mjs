/** glTF transport only: geometry, face keys, and motion are authored in Blender. */
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {NodeIO,Primitive} from '@gltf-transform/core'
import {ALL_EXTENSIONS, EXTMeshoptCompression} from '@gltf-transform/extensions'
import {dedup,prune} from '@gltf-transform/functions'
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer'

const [command,source,out,gestures,gait]=process.argv.slice(2)
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const floats=async p=>{
  const data=await fs.readFile(p)
  return new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
}
const parts=['Body','Brows','Lashes','Teeth','Beard_V6','Eyes']

async function extract(){
  for(const [sex,prefix] of [['woman','Female'],['man','Male']]){
    const doc=await io.read(path.join(source,sex+'.glb'))
    const dir=path.join(out,sex)
    await fs.mkdir(dir,{recursive:true})
    const meta={}
    for(const node of doc.getRoot().listNodes()){
      const name=node.getName()
      if(!parts.some(part=>name===prefix+'_'+part))continue
      const mesh=node.getMesh(),p=mesh.listPrimitives()[0],index=p.getIndices()
      if(!index)throw Error('Missing face indices for '+name)
      const targets=mesh.getExtras().targetNames??[]
      meta[name]={indices:index.getArray().constructor.name,targets}
      for(const [attr,a] of [['indices',index],...['POSITION','NORMAL'].map(key=>[key,p.getAttribute(key)])]){
        if(!a)throw Error('Missing '+name+'/'+attr)
        await fs.writeFile(path.join(dir,name+'.'+attr+'.bin'),bytes(a.getArray()))
      }
      for(const [i,target] of p.listTargets().entries()){
        const a=target.getAttribute('POSITION')
        if(a)await fs.writeFile(path.join(dir,name+'.key_'+i+'.bin'),bytes(a.getArray()))
      }
    }
    await fs.writeFile(path.join(dir,'source.json'),JSON.stringify(meta))
  }
}

const overlays={
  Chat_Nod:['Neck','Head'],
  Chat_HeadTilt:['Chest','Neck','Head'],
  Chat_HandGesture:['Chest','R_Clavicle','R_UpperArm','R_Forearm','R_Hand'],
  Chat_LookCamera:['Neck','Head']
}
async function pack(){
  if(!gestures)throw Error('Provide the Blender gesture GLB')
  const bundle=await io.read(gestures),root=bundle.getRoot(),scene=root.listScenes()[0],buf=root.listBuffers()[0]
  if(!scene||!buf)throw Error('Missing Blender skeleton scene')
  for(const anim of root.listAnimations()){
    const keep=overlays[anim.getName()]
    if(!keep)throw Error('Unexpected conversation clip: '+anim.getName())
    for(const ch of anim.listChannels()){
      if(ch.getTargetPath()==='rotation'&&keep.includes(ch.getTargetNode().getName()))continue
      const sampler=ch.getSampler()
      anim.removeChannel(ch);ch.dispose()
      if(!anim.listChannels().some(track=>track.getSampler()===sampler)){anim.removeSampler(sampler);sampler.dispose()}
    }
  }
  const semantic=new Map(root.listNodes().map(node=>[node.getName(),node]))
  const add= (name,type,data)=>bundle.createAccessor(name).setType(type).setBuffer(buf).setArray(data)
  if(gait){
    const doc=await io.read(gait),cache=new Map()
    const clone=a=>{
      if(!cache.has(a)){
        const arr=a.getArray().slice()
        cache.set(a,add('',a.getType(),arr).setNormalized(a.getNormalized()))
      }
      return cache.get(a)
    }
    for(const clip of doc.getRoot().listAnimations()){
      if(root.listAnimations().some(a=>a.getName()===clip.getName()))throw Error('Duplicate clip name '+clip.getName())
      const next=bundle.createAnimation(clip.getName()),samplers=new Map()
      for(const ch of clip.listChannels()){
        const base=ch.getSampler(),target=semantic.get(ch.getTargetNode().getName())
        if(!target)throw Error('Cannot bind '+clip.getName()+': '+ch.getTargetNode().getName())
        const property=ch.getTargetPath()
        if(!samplers.has(base)){
          const sample=bundle.createAnimationSampler('').setInput(clone(base.getInput())).setOutput(clone(base.getOutput()))
            .setInterpolation(base.getInterpolation())
          next.addSampler(sample);samplers.set(base,sample)
        }
        next.addChannel(bundle.createAnimationChannel('').setSampler(samplers.get(base)).setTargetNode(target).setTargetPath(property))
      }
    }
  }
  const {names,stats}=JSON.parse(await fs.readFile(path.join(source,'face-performance-v12.json'),'utf8'))
  for(const [sex,items] of Object.entries(stats)){
    for(const {part,vertices} of items){
      const name='FaceExpressions'+sex+part
      const dir=path.join(source,sex.toLowerCase()),file=async key=>floats(path.join(dir,part+'.'+key+'.bin'))
      const p=await file('base'),n=await file('baseNorm')
      if(p.length!==vertices*3||n.length!==p.length)throw Error('Bad Blender carrier: '+name)
      const primitive=bundle.createPrimitive().setMode(Primitive.Mode.POINTS)
        .setAttribute('POSITION',add('', 'VEC3',p)).setAttribute('NORMAL',add('','VEC3',n))
      for(const key of names){
        const position=await file(key+'.POSITION'),normal=await file(key+'.NORMAL')
        if(position.length!==p.length||normal.length!==p.length)throw Error('Malformed Blender key: '+key)
        const target=bundle.createPrimitiveTarget(key).setAttribute('POSITION',add('', 'VEC3',position))
          .setAttribute('NORMAL',add('', 'VEC3',normal))
        primitive.addTarget(target)
      }
      const mesh=bundle.createMesh(name).setExtras({targetNames:names,carrierOnly:true})
        .setWeights(names.map(()=>0)).addPrimitive(primitive)
      scene.addChild(bundle.createNode(name).setMesh(mesh))
    }
  }
  await bundle.transform(prune({keepAttributes:true,keepLeaves:true}),dedup())
  const ext=root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
    ??bundle.createExtension(EXTMeshoptCompression)
  ext.setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE})
  const data=await io.writeBinary(bundle)
  if(data.length>=1_000_000)throw Error('Shared performance GLB is '+data.length+' bytes')
  await fs.mkdir(path.dirname(out),{recursive:true})
  await fs.writeFile(out,data)
  console.log(JSON.stringify({bytes:data.length,morphs:names,clips:root.listAnimations().map(anim=>[anim.getName(),anim.listChannels().length]),carrier:stats},null,2))
}

if(command==='extract')await extract()
else if(command==='pack')await pack()
else throw Error('Usage: pack-life-v12.mjs extract MODELS WORK | pack WORK OUTPUT.glb GESTURES.glb [GAIT.glb]')
