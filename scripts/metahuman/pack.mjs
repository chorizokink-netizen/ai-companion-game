/** Compress and gate a private MetaHuman TalkingHead candidate. */
import assert from 'node:assert/strict';
import {readFile,writeFile,rename,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTTextureWebP} from '@gltf-transform/extensions';
import {meshopt,prune} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import sharp from 'sharp';

const contract=JSON.parse(await readFile(new URL('./contract.json',import.meta.url)));
const [input,output,mode]=process.argv.slice(2);
assert(input&&output&&resolve(input)!==resolve(output),
  'node scripts/metahuman/pack.mjs <raw.glb> <candidate.glb> [--fixture]');
assert(!mode||mode==='--fixture','unknown mode');
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,
});
const doc=await io.read(input),root=doc.getRoot();
const nodes=root.listNodes(),names=new Set(nodes.map(n=>n.getName()));
assert(root.getDefaultScene().listChildren().some(n=>n.getName()==='Armature'),'Armature root missing');
for(const n of contract.bones)assert(names.has(n),`Missing bind joint ${n}`);
assert(root.listSkins().some(s=>s.listJoints().some(x=>x.getName()==='Hips')),'No skinned TalkingHead body');
assert.equal(root.listAnimations().length,0,'Runtime provides animation; remove authoring animations');
const required=[...contract.arkit,...contract.visemes],seen=new Set(),peak=Object.fromEntries(required.map(x=>[x,0]));
let faceTexture=false,hairCards=false,triangleCount=0;
for(const mesh of root.listMeshes()){
  const names=mesh.getExtras().targetNames??[];
  assert(new Set(names).size===names.length,'Duplicate shape keys: '+mesh.getName());
  for(const p of mesh.listPrimitives()){
    const m=p.getMaterial();
    if(m?.getName().startsWith('MH_Hair')&&m.getBaseColorTexture()&&['MASK','BLEND'].includes(m.getAlphaMode()))hairCards=true;
    const pos=p.getAttribute('POSITION');assert(pos,'position accessor missing');
    assert.equal(p.getMode(),4,'Triangle primitives only');
    triangleCount+=(p.getIndices()?.getCount()??pos.getCount())/3;
    assert.equal(p.listTargets().length,names.length);
    for(const [i,t] of p.listTargets().entries()){
      const name=names[i],a=t.getAttribute('POSITION');seen.add(name);
      assert(a,'Position morph missing for '+name);
      let max=0;for(const value of a.getArray()){assert(Number.isFinite(value),'Nonfinite morph: '+name);max=Math.max(max,Math.abs(value))}
      peak[name]=Math.max(peak[name]??0,max);
      for(const sem of t.listSemantics())t.getAttribute(sem)?.setSparse(false);
    }
  }
}
for(const name of required){
  assert(seen.has(name),'Missing key '+name);
  if(name!=='viseme_sil')assert(peak[name]>.000035,'Flat key '+name);
}
assert(triangleCount<=115000,`Candidate has ${triangleCount} triangles, budget 115000`);
const texturePlan=new Map();
for(const m of root.listMaterials()){
  const face=/^MH_Face/i.test(m.getName()),hair=/^MH_Hair/i.test(m.getName());
  for(const [kind,t] of [['color',m.getBaseColorTexture()],['normal',m.getNormalTexture()],
    ['orm',m.getMetallicRoughnessTexture()],['occlusion',m.getOcclusionTexture()],['emissive',m.getEmissiveTexture()]]){
    if(!t)continue;
    if(face&&kind==='color')faceTexture=true;
    const entry=texturePlan.get(t);
    const max=face?contract.faceMax:contract.otherMax;
    if(!entry)texturePlan.set(t,{kind,max,face,hair});
    else{
      assert(!(entry.face&&entry.max>max||face&&entry.max<max),'Do not share 2K face atlas with other parts');
      entry.max=Math.min(entry.max,max);
      assert(entry.kind===kind||['orm','occlusion'].includes(entry.kind)&&['orm','occlusion'].includes(kind),
        'Do not share one texture across color/linear or unrelated slots');
      entry.hair||=hair;
    }
  }
}
assert(mode==='--fixture'||faceTexture&&hairCards,'Expected textured MH_Face and alpha-card MH_Hair material');
const textureStats=[];
for(const [t,opt] of texturePlan){
  const before=Buffer.from(t.getImage()),meta=await sharp(before).metadata();
  // Lossless for data maps in a first pass; try source-atlas optimization or
  // a smaller LOD2 if geometry+textures exceed the budget. Do not silently
  // lower the 2K face color or degrade packed normal and alpha masks.
  const encoder=sharp(before).resize({width:opt.max,height:opt.max,fit:'inside',withoutEnlargement:true});
  const data=await encoder.webp({quality:opt.face?90:85,lossless:opt.kind!=='color'&&opt.kind!=='emissive',
    alphaQuality:100,smartSubsample:true,effort:6}).toBuffer({resolveWithObject:true});
  if(opt.face&&opt.kind==='color'&&mode!=='--fixture'){
    assert(Math.max(data.info.width,data.info.height)===contract.faceMax,'Provide native 2K or higher face albedo; no upscaling allowed');
  }
  textureStats.push({name:t.getName(),slot:opt.kind,source:[meta.width,meta.height],
    dimensions:[data.info.width,data.info.height],bytes:data.info.size});
  t.setImage(data.data).setMimeType('image/webp');
}
if(texturePlan.size)doc.createExtension(EXTTextureWebP).setRequired(true);
await doc.transform(prune({keepAttributes:true,keepSolidTextures:true}),meshopt({
  encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:14,
  quantizeTexcoord:16,quantizeWeight:14,quantizeGeneric:16,quantizationVolume:'mesh',
}));
const temporary=resolve(output)+`.tmp-${process.pid}.glb`;
try{
  await io.write(temporary,doc);
  const bytes=(await stat(temporary)).size;
  assert(bytes<=contract.maxBytes,`Avatar is ${bytes} bytes, above ${contract.maxBytes}; inspect texture report, then optimize or use LOD2: ${JSON.stringify(textureStats)}`);
  const verify=await io.read(temporary);
  assert(verify.getRoot().listSkins().length>0);
  assert(verify.getRoot().listMeshes().some(m=>m.getExtras().targetNames?.length===required.length),'No complete facial mesh after compression');
  const hash=createHash('sha256').update(await readFile(temporary)).digest('hex');
  await rename(temporary,resolve(output));
  const stats={sha256:hash,bytes,triangleCount,morphs:seen.size,textures:textureStats,
    fixture:mode==='--fixture',canonicalBones:contract.bones.length};
  await writeFile(resolve(output)+'.json',JSON.stringify(stats,null,2)+'\n');
  console.log(JSON.stringify(stats));
}finally{await rm(temporary,{force:true})}
