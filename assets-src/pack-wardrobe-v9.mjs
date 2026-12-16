/** Extract/pack Blender lounge garments while retaining fitted face morph normals and rest spaces. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { copyToDocument, dedup, prune, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdir, readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const [mode,input,work,output,assetMetrics]=process.argv.slice(2);
await mkdir(work,{recursive:true});
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const read=(dir,file)=>io.read(resolve(dir,file));
const attrs=Object.fromEntries(['POSITION','NORMAL','TEXCOORD_0','WEIGHTS_0','JOINTS_0'].map(x=>[x,x]));
const genders=[['woman','F'],['man','M']];
const styles=['home','sweater','hoodie'];
const manifest=JSON.parse(await readFile(resolve(input,'manifest.json')));
const metrics=JSON.parse(await readFile(assetMetrics || new URL('avatar-metrics.json',import.meta.url)));
if(mode==='extract'){
 for(const [sex,key] of genders){
  const readNode=async(type)=>{
   const d=await read(input,`outfit-${sex}-${type}.glb`);
   return d.getRoot().listNodes().find(n=>n.getName()===`Outfit_${key}_${type}`);
  };
  const n=await readNode('sweater');
  const p=n.getMesh().listPrimitives().find(p=>p.getMaterial().getName().startsWith('Clothing_Knit_'));
  const all={joints:n.getSkin().listJoints().map(j=>j.getName()),indices:[...p.getIndices().getArray()]};
  for(const a of Object.keys(attrs))all[a]=[...p.getAttribute(a).getArray()];
  await writeFile(resolve(work,`shell-${key}.json`),JSON.stringify(all));
 }
}else if(mode==='pack'){
 await mkdir(output,{recursive:true});
 for(const [sex,key] of genders)for(const style of styles){
   const f=`outfit-${sex}-${style}.glb`;
   const spec=manifest.characters[sex];
   // A previous v9 staging pack can be rebuilt in place without losing subsequent fitted-skin edits.
   const prior=spec.outfits[style]?.colorSlots.some(n=>n.includes('Lounge_')) ? spec.outfits[style] : spec.outfits.sweater;
   const d=await read(input,prior.file), source=await read(work,f);
   const outfitNode=d.getRoot().listNodes().find(n=>n.getName()===prior.mesh);
   const skinNode=d.getRoot().listNodes().find(n=>n.getName()===prior.fittedSkinMesh);
   const raw=source.getRoot().listNodes().find(n=>n.getName()===`Wardrobe_${key}_${style}`);
   const newPrims=raw.getMesh().listPrimitives();
   const copies=copyToDocument(d,source,newPrims);
   const mesh=outfitNode.getMesh();
   for(const p of mesh.listPrimitives().filter(p=>/^Clothing_(?:Knit|Lounge)_/.test(p.getMaterial().getName())))p.dispose();
   // Remap Blender's joint-table order by semantic bone names, never by ordinal.
   const table=outfitNode.getSkin().listJoints().map(j=>j.getName());
   const idx=raw.getSkin().listJoints().map(j=>table.indexOf(j.getName()));
   const seen=new Set();
   for(const p of newPrims){
     const newP=copies.get(p), src=newP.getAttribute('JOINTS_0');
     if(!seen.has(src)){
       seen.add(src);
       src.setArray(Uint8Array.from(src.getArray(),old=>{if(idx[old]<0)throw Error('Missing joint '+old);return idx[old];}));
     }
     mesh.addPrimitive(newP);
   }
   outfitNode.setName(`Outfit_${key}_${style}`);mesh.setName(outfitNode.getName());
   skinNode.setName(`Skin_${key}_${style}`);
   const root=d.getRoot();
   await d.transform(prune({keepAttributes:true,keepSolidTextures:true}),dedup(),
    textureCompress({encoder:sharp,targetFormat:'webp',lossless:true,formats:/png/,pattern:/^Lounge_Normal_/}),
    reorder({encoder:MeshoptEncoder,target:'size'}));
   const [buf,...rest]=root.listBuffers(); for(const a of root.listAccessors())a.setBuffer(buf);for(const b of rest)b.dispose();
   (root.listExtensionsUsed().find(x=>x.extensionName==='EXT_meshopt_compression')??d.createExtension(EXTMeshoptCompression)).setRequired(true)
       .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
   const data=await io.writeBinary(d);
   const slots=mesh.listPrimitives().map(p=>p.getMaterial().getName())
     .filter(name=>!/(?:Layer|Cord|Binding)(?:\.\d+)?$/.test(name));
   spec.outfits[style]={file:f,mesh:outfitNode.getName(),fittedSkinMesh:skinNode.getName(),colorSlots:[...new Set(slots)]};
   manifest.files[f]={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
   const triangles=n=>n.getMesh().listPrimitives().reduce((s,p)=>s+p.getIndices().getCount()/3,0);
   metrics[key].outfits[outfitNode.getName()]=triangles(outfitNode)+triangles(skinNode);
   metrics[key].maxRuntimeActive=metrics[key].accessories+Math.max(...Object.values(metrics[key].outfits))+
     Math.max(...Object.values(spec.runtimeHairCardTriangles))+(spec.beardProxyTriangles??0);
   spec.maxRuntimeActiveTriangles=metrics[key].maxRuntimeActive;
   if(spec.maxRuntimeActiveTriangles>30000)throw Error('Active budget vs '+f+' '+spec.maxRuntimeActiveTriangles);
   await writeFile(resolve(output,f),data); console.log(f,data.length,metrics[key].outfits[outfitNode.getName()]);
 }
 await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
 await writeFile(resolve(output,'avatar-metrics.json'),JSON.stringify(metrics,null,2)+'\n');
}else throw Error('Run extract BASE_MODELS WORK, then pack BASE_MODELS WORK OUTPUT.');
