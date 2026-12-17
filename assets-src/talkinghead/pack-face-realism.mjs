/** Patch authored texture/geometry payloads without repacking binary morphs. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';

const [mode,source,dir,cast,dest]=process.argv.slice(2);
const work=n=>dir+'/'+cast+'-'+n;
if(mode==='extract'){
 await MeshoptDecoder.ready;
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
 const eye=(await io.read(source)).getRoot().listNodes().find(n=>/_Eyes$/.test(n.getName()));
 const p=eye.getMesh().listPrimitives()[0],pos=p.getAttribute('POSITION').getArray(),uv=p.getAttribute('TEXCOORD_0').getArray();
 assert(pos instanceof Int16Array&&uv instanceof Uint16Array);
 await writeFile(work('eye-pos.bin'),Buffer.from(pos.buffer,pos.byteOffset,pos.byteLength));
 await writeFile(work('eye-uv.bin'),Buffer.from(uv.buffer,uv.byteOffset,uv.byteLength));
}else if(mode==='pack'){
 const raw=await readFile(source);
 const jlen=raw.readUInt32LE(12);
 const j=JSON.parse(raw.subarray(20,20+jlen));
 const original=raw.subarray(28+jlen);
 const segments=[original];
 let offset=original.length;
 const view=(bytes,target)=>{
  const idx=j.bufferViews.length;
  j.bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length,...(target?{target}:{})});
  const pad=Buffer.alloc((4-bytes.length%4)%4);segments.push(bytes,pad);
  offset+=bytes.length+pad.length;
  return idx;
 };
 const textureImage=(mat)=>j.textures[mat.pbrMetallicRoughness.baseColorTexture.index].extensions.EXT_texture_webp.source;
 const webp=(label,opts)=>sharp(work(label+'.png')).webp({effort:6,...opts}).toBuffer();
 const skin=j.materials.find(m=>/^Skin_(Female|Male)$/.test(m.name));
 const iris=j.materials.find(m=>m.name.includes('iris and sclera'));
 const brow=j.materials.find(m=>/^Brows_/.test(m.name));
 const lash=j.materials.find(m=>/^Lashes_/.test(m.name));
 const replaced=new Map();
 for(const [m,label,opts] of [[skin,'skin',{quality:89}], [iris,'iris',{quality:90}], [brow,'brows',{quality:85,alphaQuality:96}], [lash,'lashes',{quality:84,alphaQuality:94}]]){
  const img=j.images[textureImage(m)];
  replaced.set(img.bufferView,await webp(label,opts));
 }
 // Rebuild BIN view offsets, keeping every pre-existing geometry and target byte.
 segments.length=0;offset=0;
 const oldViews=j.bufferViews.slice();
 for(let i=0;i<oldViews.length;i++){
  const v=oldViews[i];
  if(v.buffer===0){
   const bytes=replaced.get(i)??original.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);
   v.byteOffset=offset;v.byteLength=bytes.length;
   segments.push(bytes,Buffer.alloc((4-bytes.length%4)%4));offset+=Math.ceil(bytes.length/4)*4;
  }
 }
 for(const v of oldViews){
  const ext=v.extensions?.EXT_meshopt_compression;
  if(!ext||ext.buffer!==0)continue;
  // Meshopt segments are stored at disjoint absolute offsets in the original BIN.
  const data=original.subarray(ext.byteOffset??0,(ext.byteOffset??0)+ext.byteLength);
  ext.byteOffset=offset;segments.push(data,Buffer.alloc((4-data.length%4)%4));offset+=Math.ceil(data.length/4)*4;
 }
 const sourceMap=j.images.length;
 j.images.push({name:'Portrait normal RGB / linear roughness A',mimeType:'image/webp',
  bufferView:view(await webp('surface',{lossless:true}))});
 const idx=j.textures.length;
 const base=j.textures[skin.pbrMetallicRoughness.baseColorTexture.index];
 j.textures.push({sampler:base.sampler,extensions:{EXT_texture_webp:{source:sourceMap}}});
 skin.normalTexture={index:idx,scale:.82};
 skin.extras={...skin.extras,portraitSurface:'skin'};

 const eye=j.nodes.find(n=>/_Eyes$/.test(n.name)),mesh=j.meshes[eye.mesh],globe=mesh.primitives[0];
 const position=j.accessors[globe.attributes.POSITION];
 const sourcePositionView=j.bufferViews[position.bufferView];
 assert.equal(position.componentType,5122);
 assert.equal(sourcePositionView.byteStride,8);
 const originalEyes=await readFile(work('eye-pos.bin'));
 const addPos=async(label)=>{
  const bytes=await readFile(work(label+'-pos.bin'));
  const stride=Buffer.alloc(position.count*8);
  assert.equal(bytes.length,position.count*6);
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<position.count;i++)for(let axis=0;axis<3;axis++){
   const k=i*6+axis*2,v=bytes.readInt16LE(k);
   assert(Math.abs(v-originalEyes.readInt16LE(k))<=28,label+' outside ocular envelope');
   stride.writeInt16LE(v,i*8+axis*2);min[axis]=Math.min(v,min[axis]);max[axis]=Math.max(v,max[axis]);
  }
  const b=view(stride,34962);
  j.bufferViews[b].byteStride=8;
  const acc=j.accessors.length;
  j.accessors.push({bufferView:b,componentType:5122,normalized:true,count:position.count,type:'VEC3',min,max});
  return acc;
 };
 globe.attributes.POSITION=await addPos('iris');
 const mat=j.materials.length;
 j.materials.push({name:'Clear cornea',extras:{portraitSurface:'cornea'},alphaMode:'BLEND',
  pbrMetallicRoughness:{baseColorFactor:[1,1,1,.022],metallicFactor:0,roughnessFactor:.10}});
 const overlayMesh=j.meshes.length;
 const {mode:primitiveMode,indices}=globe;
 const {NORMAL,JOINTS_0,WEIGHTS_0}=globe.attributes;
 j.meshes.push({name:'Portrait cornea',primitives:[{mode:primitiveMode,indices,material:mat,
  attributes:{POSITION:await addPos('cornea'),NORMAL,JOINTS_0,WEIGHTS_0}}]});
 const parent=j.nodes.find(n=>n.children?.includes(j.nodes.indexOf(eye)));
 assert(parent);
 parent.children.push(j.nodes.length);
 j.nodes.push({name:cast+' • cornea',mesh:overlayMesh,skin:eye.skin, ...(eye.matrix?{matrix:eye.matrix}:
  Object.fromEntries(['translation','rotation','scale'].filter(k=>eye[k]).map(k=>[k,eye[k]])))});
 j.buffers[0].byteLength=offset;
 const json=Buffer.from(JSON.stringify(j));
 const pad=Buffer.alloc((4-json.length%4)%4,0x20),header=Buffer.alloc(20),bin=Buffer.alloc(8);
 header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);
 header.writeUInt32LE(28+json.length+pad.length+offset,8);
 header.writeUInt32LE(json.length+pad.length,12);header.writeUInt32LE(0x4e4f534a,16);
 bin.writeUInt32LE(offset,0);bin.writeUInt32LE(0x004e4942,4);
 const full=Buffer.concat([header,json,pad,bin,...segments]);
 assert(full.length<=raw.length*1.30,full.length+' exceeds budget');
 await writeFile(dest,full);
 console.log(cast,raw.length,full.length,((full.length/raw.length-1)*100).toFixed(2)+'% growth');
}else throw Error('extract|pack SOURCE WORKDIR CAST [DEST]');
