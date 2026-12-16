// Replace only the groom in the verified v6 character GLBs. The v6 outfit,
// room, skeleton, mouth targets and motion clips remain the original assets.
// Usage: node assets-src/pack-hair-v7.mjs V6_MODELS_DIR BLENDER_GROOM_DIR OUTPUT_DIR
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { copyToDocument, dedup, prune, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { Color, Matrix4 } from 'three';
import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const [input,grooms,output]=process.argv.slice(2).map(p=>resolve(p));
if(!output||input===output)throw Error('Use distinct input, groom, and output directories.');
await mkdir(output,{recursive:true});
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,
});
const manifest=JSON.parse(await readFile(resolve(input,'manifest.json')));
const groomMetrics=JSON.parse(await readFile(resolve(grooms,'groom-metrics.json')));
const metrics=JSON.parse(await readFile(new URL('avatar-metrics.json',import.meta.url)));
for(const [sex,key] of [['woman','F'],['man','M']]){
  const spec=manifest.characters[sex], file=spec.file, cap=manifest.files[file].bytes;
  const d=await io.read(resolve(input,file)), root=d.getRoot();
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
  spec.runtimeHair='Hair_V7_RestSpace';
  const mount=d.createNode(spec.runtimeHair)
    .setMatrix(new Matrix4().fromArray(head.getWorldMatrix()).invert().toArray());
  head.addChild(mount);
  for(const [i,[style,s]] of all.entries()){
    const n=copies.get(nodes[i]), m=groomMetrics[s.mesh];
    mount.addChild(n);n.setExtras({...n.getExtras(),groomMetrics:m});
    spec.runtimeHairCardTriangles[style]=m.triangles;
    s.colorSlots=['Hair_V7_Pigment'];
    for(const p of n.getMesh().listPrimitives())p.getMaterial()
      .setAlphaMode('MASK').setAlphaCutoff(.35).setDoubleSided(true).setRoughnessFactor(.91)
      .setBaseColorFactor([...new Color('#422921').toArray(),1]);
  }
  metrics[key].runtimeHair=spec.runtimeHairCardTriangles;
  metrics[key].maxRuntimeActive=metrics[key].accessories+Math.max(...Object.values(metrics[key].outfits))+
    Math.max(...Object.values(spec.runtimeHairCardTriangles))+(spec.beardProxyTriangles??0);
  spec.maxRuntimeActiveTriangles=metrics[key].maxRuntimeActive;
  if(spec.maxRuntimeActiveTriangles>30000)throw Error(sex+' triangle budget exceeded');

  await d.transform(prune({keepAttributes:true,keepSolidTextures:true}),dedup(),
    textureCompress({encoder:sharp,targetFormat:'webp',quality:87,pattern:/^Groom_Alpha$/,formats:/png/}),
    textureCompress({encoder:sharp,targetFormat:'webp',lossless:true,resize:[272,448],pattern:/^Groom_Normal$/,formats:/png/}),
    reorder({encoder:MeshoptEncoder,target:'size'}));
  const [buf,...oldBuffers]=root.listBuffers();
  for(const a of root.listAccessors())a.setBuffer(buf);
  for(const b of oldBuffers)b.dispose();
  (root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')
   ??d.createExtension(EXTMeshoptCompression)).setRequired(true)
      .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  const data=await io.writeBinary(d);
  if(data.length>cap)throw Error(sex+' GLB exceeds v6: '+data.length+' > '+cap);
  await writeFile(resolve(output,file),data);
  manifest.files[file]={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
  const cold=[file,spec.outfits[spec.default.outfit].file,'room.glb'].reduce((t,f)=>t+manifest.files[f].bytes,0);
  console.log(sex,`GLB ${data.length} (was ${cap}); cold models: ${cold} bytes`);
}
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(resolve(output,'avatar-metrics.json'),JSON.stringify(metrics,null,2)+'\n');
