/** Extract the live atlas geometry and bake the hand-authored Blender paint.
 * Output is separate; never edits the production avatars. */
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dequantize} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const temp=await mkdtemp(join(tmpdir(),'rb-wardrobe-'));
const keys={mira:['forest','linen','lounge'],marko:['charcoal','check','lounge']};
try{
 for(const cast of Object.keys(keys)){
  const doc=await io.read('public/avatars/'+cast+'-rb.glb');
  for(const mesh of doc.getRoot().listMeshes())for(const p of mesh.listPrimitives()){
   if(p.getMaterial()?.getName()!=='Rocketbox_Cloth'){p.dispose();continue;}
   for(const target of p.listTargets())p.removeTarget(target);
  }
  for(const texture of doc.getRoot().listTextures())texture.dispose();
  for(const ext of doc.getRoot().listExtensionsUsed())ext.dispose();
  await doc.transform(dequantize());
  await io.write(join(temp,cast+'.glb'),doc);
 }
 console.log(execFileSync(process.env.BLENDER||'blender',['-b','-t','2','--python-exit-code','12','--python','assets-src/talkinghead/rocketbox-wardrobe/paint.py','--',temp],{encoding:'utf8'}));
 for(const [cast,styles] of Object.entries(keys))for(const style of styles){
   const file=cast+'-'+style;
   await sharp(join(temp,file+'.png')).webp({quality:90,effort:6}).toFile('public/avatars/wardrobe-rb/'+file+'.webp');
 }
} finally {await rm(temp,{recursive:true,force:true})}
