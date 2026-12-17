/** Build Rocketbox runtime GLBs from the unmodified #77 originals. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression,KHRTextureBasisu} from '@gltf-transform/extensions';
import {prune,quantize} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import sharp from 'sharp';

const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: TOKTX=/path/to/toktx node scripts/compact-rocketbox.mjs original.glb compressed.glb');
const toktx=process.env.TOKTX??'toktx';
const headSize=Number(process.env.ROCKETBOX_HEAD_SIZE??1024);
const preset=process.env.ROCKETBOX_TEXTURE_PRESET??'balanced';
const geom=process.env.ROCKETBOX_GEOMETRY??'quantized';
assert([1024,2048].includes(headSize)&&['balanced','quality','compact'].includes(preset)&&['lossless','quantized'].includes(geom));
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const document=await io.read(resolve(input));
const root=document.getRoot();
const scratch=await mkdtemp(join(tmpdir(),'rocketbox-ktx-'));
try{
 const seen=new Set(),stats=[];
 for(const material of root.listMaterials()){
   const name=material.getName();
   assert(/^Rocketbox_(Body|Head|Hair)$/.test(name),'Unexpected material: '+name);
   const head=name.endsWith('_Head'),hair=name.endsWith('_Hair');
   for(const [role,tex] of [['color',material.getBaseColorTexture()],['normal',material.getNormalTexture()]]){
     if(!tex||seen.has(tex))continue;
     seen.add(tex);
     const size=head?headSize:hair?1024:512;
     const normal=role==='normal';
     const path=join(scratch,'input.png'),target=join(scratch,'output.ktx2');
     const image=sharp(Buffer.from(tex.getImage())).resize({width:size,height:size,fit:'fill',withoutEnlargement:true});
     // Unswizzled RGB normal maps; Three samples all three ordinary channels.
     if(normal)image.removeAlpha();
     const mipmaps=['--genmipmap'];
     await image.png().toFile(path);
     const uastc=normal&&preset!=='compact'||head&&preset==='quality';
     const codec=uastc?['--encode','uastc','--uastc_quality','3','--uastc_rdo_l',normal?'1.25':'0.60','--zcmp','18']:
       ['--encode','etc1s','--clevel','4','--qlevel',head?'255':hair?'230':'235'];
     execFileSync(toktx,['--t2','--threads','4','--assign_oetf',normal?'linear':'srgb',...mipmaps,...codec,target,path],{stdio:['ignore','ignore','pipe']});
     const data=await readFile(target);
     stats.push({material:name,role,size,codec:uastc?'UASTC':'ETC1S',before:tex.getImage().byteLength,after:data.length});
     tex.setImage(data).setMimeType('image/ktx2');
   }
 }
 assert.equal(seen.size,5);
 root.listExtensionsUsed().find(extension=>extension.extensionName==='EXT_texture_webp')?.dispose();
 document.createExtension(KHRTextureBasisu).setRequired(true);

 let placeholderTargets=0;
 for(const mesh of root.listMeshes()){
   assert.equal(mesh.getExtras().targetNames?.length,67);
   for(const primitive of mesh.listPrimitives()){
     const material=primitive.getMaterial().getName();
     if(!/^Rocketbox_(Body|Hair)$/.test(material))continue;
     // Original call runtime already ignores these submicron body/hair layers.
     // Use one zero accessor per primitive rather than removing slots from
     // the shared mesh: every ARKit/Oculus name and index still exists.
     const position=primitive.getAttribute('POSITION');
     const targets=primitive.listTargets();
     const zero=document.createAccessor('Zeroed runtime placeholder').setBuffer(position.getBuffer()).setType('VEC3')
       .setArray(new Float32Array(position.getCount()*3));
     for(const target of targets){
       for(const key of target.listSemantics()){
         const acc=target.getAttribute(key);
         if(!acc.getArray().every(value=>Math.abs(value)<1e-6))continue;
         target.setAttribute(key,zero);placeholderTargets++;
       }
     }
   }
 }
 await document.transform(prune({keepAttributes:true,keepSolidTextures:true}));
 // Let meshopt encode sparse facial deltas as contiguous streams; otherwise
 // its writer leaves each sparse value/index stream wholly uncompressed.
 for(const mesh of root.listMeshes())for(const p of mesh.listPrimitives())
   for(const t of p.listTargets())for(const key of t.listSemantics())t.getAttribute(key).setSparse(false);
 if(geom==='quantized')await document.transform(quantize({
   quantizePosition:16,quantizeTexcoord:16,quantizeNormal:14,quantizeWeight:14,quantizeGeneric:16,
   quantizationVolume:'mesh'
 }));
 document.createExtension(EXTMeshoptCompression).setRequired(true)
   .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
 await io.write(resolve(output),document);
 console.log(JSON.stringify({input,output,bytes:(await readFile(output)).length,geom,placeholderTargets,textures:stats},null,2));
}finally{await rm(scratch,{recursive:true,force:true})}
