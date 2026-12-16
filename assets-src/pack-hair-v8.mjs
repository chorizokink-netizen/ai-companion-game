// Replace the v7 grooms with Blender v8 cards. An optional staging directory
// supplies the Blender face/teeth meshes, including any revised fitted skins.
// Usage: node assets-src/pack-hair-v8.mjs V7_MODELS_DIR BLENDER_GROOM_DIR OUTPUT_DIR [FACE_STAGE]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { copyToDocument, dedup, prune, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { Color, Matrix4 } from 'three';
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const dryFemale=process.argv.includes('--dry-female-v16');
const feather=dryFemale||process.argv.includes('--feathered-hairline');
const softHairline=feather||process.argv.includes('--soft-hairline');
const [input,grooms,output,faceStage]=process.argv.slice(2).filter(p=>p!=='--soft-hairline'&&p!=='--feathered-hairline'&&p!=='--dry-female-v16').map(p=>resolve(p));
if(!output||input===output)throw Error('Use distinct input, groom, and output directories.');
await mkdir(output,{recursive:true});
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,
});
const manifest=JSON.parse(await readFile(resolve(input,'manifest.json')));
const limits=Object.fromEntries(Object.entries(manifest.files).map(([name,value])=>[name,value.bytes]));
const stamp=data=>({bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
async function model(faceFile){
  const staged=faceStage&&resolve(faceStage,faceFile);
  if(staged){
    const data=await readFile(staged).catch(err=>{if(err.code==='ENOENT')return null;throw err});
    if(data)return [data,true];
  }
  return [await readFile(resolve(input,faceFile)),false];
}
const groomMetrics=JSON.parse(await readFile(resolve(grooms,'groom-metrics.json')));
const metrics=JSON.parse(await readFile(new URL('avatar-metrics.json',import.meta.url)));
for(const [sex,key] of dryFemale?[['woman','F']]:[['woman','F'],['man','M']]){
  const spec=manifest.characters[sex], file=spec.file;
  const [actor]=await model(file);
  const d=await io.readBinary(actor), root=d.getRoot();
  const head=root.listNodes().find(n=>n.getName()==='Head');
  const old=head?.listChildren().find(n=>n.getName()===spec.runtimeHair);
  if(!old)throw Error('Input existing hair mount not found on '+sex);
  for(const node of old.listChildren())node.dispose();
  old.dispose();

  const source=await io.read(resolve(grooms,'groom-'+key.toLowerCase()+'.glb'));
  const all=Object.entries(spec.hairStyles);
  const nodes=all.map(([,style])=>source.getRoot().listNodes().find(n=>n.getName()===style.mesh));
  if(nodes.some(n=>!n?.getMesh()))throw Error('Blender source missing a style');
  const copies=copyToDocument(d,source,nodes);
  spec.runtimeHair=softHairline?'Hair_V9_RestSpace':'Hair_V8_RestSpace';
  const mount=d.createNode(spec.runtimeHair)
    .setMatrix(new Matrix4().fromArray(head.getWorldMatrix()).invert().toArray());
  head.addChild(mount);
  for(const [i,[style,s]] of all.entries()){
    const n=copies.get(nodes[i]), m=groomMetrics[s.mesh];
    mount.addChild(n);n.setExtras({...n.getExtras(),groomMetrics:m});
    spec.runtimeHairCardTriangles[style]=m.triangles;
    s.colorSlots=['Hair_V8_Pigment'];
    for(const p of n.getMesh().listPrimitives())p.getMaterial()
      .setAlphaMode('MASK').setAlphaCutoff(softHairline ? .62 : .35).setDoubleSided(true).setRoughnessFactor(.91)
      .setBaseColorFactor([...new Color('#422921').toArray(),1]);
  }
  const triCount=n=>n.getMesh()?.listPrimitives().reduce((sum,p)=>sum+(p.getIndices()?.getCount()??0)/3,0)??0;
  metrics[key].accessories=root.listNodes().filter(n=>/^(Female|Male)_(Eyes|Brows|Lashes|Teeth)$/.test(n.getName()))
    .reduce((n,node)=>n+triCount(node),0);
  spec.beardProxyTriangles=root.listNodes().filter(n=>n.getName()==='Male_Beard_V6')
    .reduce((n,node)=>n+triCount(node),0);
  metrics[key].runtimeHair=spec.runtimeHairCardTriangles;
  metrics[key].maxRuntimeActive=metrics[key].accessories+Math.max(...Object.values(metrics[key].outfits))+
    Math.max(...Object.values(spec.runtimeHairCardTriangles))+(spec.beardProxyTriangles??0);
  spec.maxRuntimeActiveTriangles=metrics[key].maxRuntimeActive;
  if(spec.maxRuntimeActiveTriangles>30000)throw Error(sex+' triangle budget exceeded');

  await d.transform(prune({keepAttributes:true,keepSolidTextures:true}),dedup(),
    textureCompress({encoder:sharp,targetFormat:'webp',quality:dryFemale ? 76 : softHairline ? 80 : 86,pattern:/^Groom_Alpha$/,formats:/png/}),
    textureCompress({encoder:sharp,targetFormat:'webp',lossless:true,resize:[229,382],pattern:/^Groom_Normal$/,formats:/png/}),
    reorder({encoder:MeshoptEncoder,target:'size'}));
  const [buf,...oldBuffers]=root.listBuffers();
  for(const a of root.listAccessors())a.setBuffer(buf);
  for(const b of oldBuffers)b.dispose();
  (root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
   ??d.createExtension(EXTMeshoptCompression)).setRequired(true)
      .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  const data=await io.writeBinary(d);
  await writeFile(resolve(output,file),data);
  manifest.files[file]=stamp(data);
  for(const outfit of Object.values(spec.outfits)){
    const [clothes,staged]=await model(outfit.file);
    if(staged){
      await writeFile(resolve(output,outfit.file),clothes);
      manifest.files[outfit.file]=stamp(clothes);
    }
    const before=[file,outfit.file,'room.glb'].reduce((t,f)=>t+limits[f],0);
    const after=[file,outfit.file,'room.glb'].reduce((t,f)=>t+manifest.files[f].bytes,0);
    const budget=before+(dryFemale?0:feather?32*1024:0);
    if(after>budget)throw Error(outfit.file+' exceeds input budget: '+after+' > '+budget);
  }
  const cold=[file,spec.outfits[spec.default.outfit].file,'room.glb'].reduce((t,f)=>t+manifest.files[f].bytes,0);
  console.log(sex,`GLB ${data.length} (was ${limits[file]}); cold models: ${cold} bytes`);
}
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(resolve(output,'avatar-metrics.json'),JSON.stringify(metrics,null,2)+'\n');
