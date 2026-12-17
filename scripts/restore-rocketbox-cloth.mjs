/** Rebuild the 1024 UASTC clothes from the original Rocketbox call assets.
 * Inputs: current Meshopt/Basis GLB and matching pre-#81 original GLB.
 * The 512 body, face, hair, UVs and rig streams are copied byte for byte.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';

const [cast,compactPath,originalPath,outPath]=process.argv.slice(2);
assert(['mira','marko'].includes(cast)&&compactPath&&originalPath&&outPath,
 'Usage: BASISU=/path/to/basisu node scripts/restore-rocketbox-cloth.mjs mira|marko compact.glb original.glb output.glb');
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [compact,original,encoded]=await Promise.all([io.read(compactPath),io.read(originalPath),readFile(compactPath)]);
const findBody=doc=>doc.getRoot().listMeshes()[0].listPrimitives().find(p=>p.getMaterial().getName()==='Rocketbox_Body');
const old=findBody(original);
const body=findBody(compact);
const uv=body.getAttribute('TEXCOORD_0');
const uvArray=uv.getArray(), indexArray=body.getIndices().getArray();
const extent=uvArray.BYTES_PER_ELEMENT===2&&uv.getNormalized()?65535:1;
// The UV boxes below are tight around the actual shirt/knit islands. The
// non-clothing islands (soles, watch, hands, pants) are left with the 512 maps.
const torso=cast==='mira'?[.350,0,.650,.766]:[.356,.090,.644,.808];
const sleeves=cast==='mira'?[]:[[.006,.441,.278,.655],[.722,.441,.994,.655]];
const contains=(u,v,[x0,y0,x1,y1])=>u>=x0&&u<=x1&&v>=y0&&v<=y1;
const keep=[],cloth=[];
for(let i=0;i<indexArray.length;i+=3){
 const tri=indexArray.slice(i,i+3);
 const points=Array.from(tri,k=>[uvArray[2*k]/extent,uvArray[2*k+1]/extent]);

 const sleeve=sleeves.some(r=>points.every(([a,b])=>contains(a,b,r)));
 (points.every(([a,b])=>contains(a,b,torso))||sleeve?cloth:keep).push(...tri);
}
assert(cloth.length&&keep.length);
assert.equal(keep.length+cloth.length,indexArray.length);
if(process.env.AUDIT_ONLY){
 console.log(JSON.stringify({cast,uvType:uvArray.constructor.name,normalized:uv.getNormalized(),cloth:cloth.length/3,body:keep.length/3}));process.exit(0);
}
assert.equal(cloth.length/3,cast==='mira'?778:698,'Unexpected UV selection');
const size=1024, pad=18;
const scratch=await mkdtemp(join(tmpdir(),'rocketbox-cloth-'));
try{
 const compressed=[];
 for(const [role,tex] of [['color',old.getMaterial().getBaseColorTexture()],['normal',old.getMaterial().getNormalTexture()]]){
   const image=Buffer.from(tex.getImage());
   assert.deepEqual(await sharp(image).metadata().then(m=>[m.width,m.height]),[size,size]);
   const regions=[];
   for(const [x0,y0,x1,y1] of [torso,...sleeves]){
     const left=Math.max(0,Math.floor(x0*size)-pad),top=Math.max(0,Math.floor(y0*size)-pad);
     const width=Math.min(size,Math.ceil(x1*size)+pad)-left,height=Math.min(size,Math.ceil(y1*size)+pad)-top;
     const input=await sharp(image).extract({left,top,width,height}).png().toBuffer();
     regions.push({left,top,input});
   }
   const normal=role==='normal';
   const path=join(scratch,role+'.png'),target=join(scratch,role+'.ktx2');
   await sharp({create:{width:size,height:size,channels:3,background:normal?'#8080ff':cast==='mira'?'#77756d':'#aa9b81'}})
     .composite(regions).removeAlpha().png().toFile(path);
   execFileSync(process.env.BASISU??'basisu',['-ktx2','-uastc','-uastc_level','3',
     '-uastc_rdo_l',normal?'5.75':'2.25','-uastc_rdo_m','-ktx2_zstandard_level','18',
     '-mipmap','-mip_smallest','4','-mip_scale','.9','-no_alpha',
     ...(normal?['-linear']:[]),'-file',path,'-output_file',target],{stdio:['ignore','ignore','pipe']});
   compressed.push(await readFile(target));
 }
 const n=encoded.readUInt32LE(12),j=JSON.parse(encoded.subarray(20,20+n));
 const raw=encoded.subarray(28+n,28+n+j.buffers[0].byteLength);
 const chunks=[raw];let offset=raw.length;
 const view=(payload,target)=>{
   const pad=(4-offset%4)%4;
   if(pad){chunks.push(Buffer.alloc(pad));offset+=pad;}
   const i=j.bufferViews.push({buffer:0,byteOffset:offset,byteLength:payload.length,...(target?{target}:{})})-1;
   chunks.push(payload);offset+=payload.length;return i;
 };
 const texture=(data,name,ref)=>{
   const source=j.images.push({name,mimeType:'image/ktx2',bufferView:view(data)})-1;
   return j.textures.push({sampler:j.textures[ref].sampler,extensions:{KHR_texture_basisu:{source}}})-1;
 };
 const mesh=j.meshes[0],p=mesh.primitives.find(p=>j.materials[p.material].name==='Rocketbox_Body');
 const material=structuredClone(j.materials[p.material]);
 material.name='Rocketbox_Cloth';
 material.pbrMetallicRoughness.baseColorTexture.index=texture(compressed[0],cast+' cloth 1K UASTC color',material.pbrMetallicRoughness.baseColorTexture.index);
 material.normalTexture.index=texture(compressed[1],cast+' cloth 1K UASTC normal',material.normalTexture.index);
 const materialIndex=j.materials.push(material)-1;
 function indices(values){
   const arr=new Uint16Array(values);
   assert(values.every((v,i)=>v===arr[i]));
   const bufferView=view(Buffer.from(arr.buffer),34963);
   return j.accessors.push({bufferView,componentType:5123,count:arr.length,type:'SCALAR',min:[Math.min(...arr)],max:[Math.max(...arr)]})-1;
 }
 const hi={...p,indices:indices(cloth),material:materialIndex};p.indices=indices(keep);mesh.primitives.push(hi);
 j.buffers[0].byteLength=offset;
 const json=Buffer.from(JSON.stringify(j));
 const jpad=(4-json.length%4)%4,bpad=(4-offset%4)%4;
 const header=Buffer.alloc(20),bin=Buffer.alloc(8);
 header.writeUInt32LE(0x46546c67);header.writeUInt32LE(2,4);
 header.writeUInt32LE(28+json.length+jpad+offset+bpad,8);
 header.writeUInt32LE(json.length+jpad,12);header.writeUInt32LE(0x4e4f534a,16);
 bin.writeUInt32LE(offset+bpad);bin.writeUInt32LE(0x004e4942,4);
 const output=Buffer.concat([header,json,Buffer.alloc(jpad,0x20),bin,...chunks,Buffer.alloc(bpad)]);
 assert(output.length<=1_600_000,cast+' exceeds 1.6 MB: '+output.length+' (textures '+compressed.map(t=>t.length)+')');
 await writeFile(outPath,output);
 console.log(JSON.stringify({cast,before:encoded.length,after:output.length,clothTriangles:cloth.length/3,bodyTriangles:keep.length/3,textures:{color:compressed[0].length,normal:compressed[1].length}}));
}finally{await rm(scratch,{recursive:true,force:true});}
