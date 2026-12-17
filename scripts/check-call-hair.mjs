import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {callHairstyles} from '../src/call-hair-catalog.js';

const root=resolve(process.argv[2]??'public');
function glb(bytes){
 assert.equal(bytes.readUInt32LE(0),0x46546c67);
 assert.equal(bytes.readUInt32LE(4),2);
 assert.equal(bytes.length,bytes.readUInt32LE(8));
 return JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
}
const results={};
for(const [gender,options] of Object.entries(callHairstyles)){
 const base=glb(await readFile(resolve(root,'avatars',gender==='female'?'mira.glb':'marko.glb')));
 assert(base.nodes.some(node=>node.name==='Head'));
 for(const {path,replaces} of options){
   for(const name of replaces)assert(base.nodes.some(node=>node.name===name&&node.mesh!==undefined),'Default hair layer not found: '+name);
   const file=await readFile(resolve(root,path));
   assert(file.length<=400000,path+' exceeds 400 kB');
   const model=glb(file);
   assert(!model.skins?.length&&!model.animations?.length,'Groom is a standalone rigid attachment');
   assert(!model.images?.some(image=>image.uri)&&!model.buffers?.some(buffer=>buffer.uri),'All resources must be embedded');
   const meshopt=model.extensionsRequired?.includes('EXT_meshopt_compression')||model.extensionsRequired?.includes('KHR_meshopt_compression');
   assert(meshopt,'Expected compressed geometry');
   assert(model.materials.some(material=>(material.alphaMode??'OPAQUE')==='OPAQUE'),'An opaque scalp underlay is required');
   let triangles=0;
   for(const mesh of model.meshes)for(const primitive of mesh.primitives){
     assert(primitive.indices!==undefined&&(primitive.mode??4)===4);
     assert(primitive.attributes.POSITION!==undefined&&primitive.attributes.NORMAL!==undefined);
     assert(!primitive.targets?.length);
     triangles+=model.accessors[primitive.indices].count/3;
   }
   assert(triangles>0);
   results[path]={bytes:file.length,triangles,sha256:createHash('sha256').update(file).digest('hex')};
 }
}
console.log(JSON.stringify(results,null,2));
