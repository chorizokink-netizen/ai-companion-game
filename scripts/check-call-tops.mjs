import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {callTops} from '../src/call-top-options.js';

await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const result=[];
for(const [gender,cast] of [['female','mira'],['male','marko']]){
 const avatar=(await io.read('public/avatars/'+cast+'.glb')).getRoot();
 const rig=new Map(avatar.listNodes().map(node=>[node.getName(),node.getWorldMatrix()]));
 for(const file of Object.values(callTops[gender]).filter(Boolean)){
   const bytes=await readFile('public/'+file);
   assert(bytes.length<=400_000,file+' byte budget');
   const root=(await io.readBinary(bytes)).getRoot();
   assert.equal(root.listAnimations().length,0,'game poses must come from the host avatar');
   assert.deepEqual(root.getDefaultScene().listChildren().map(node=>node.getName()),['Armature']);
   let drift=0,triangles=0,vertices=0;
   const names=new Set();
   for(const node of root.listNodes().filter(n=>n.getMesh())){
     const skin=node.getSkin();
     assert(skin,'unskinned outfit surface');
     for(const bone of skin.listJoints()){
       const name=bone.getName(),target=rig.get(name);
       assert(target,'unknown garment bone '+name);
       names.add(name);
       drift=Math.max(drift,...Array.from(bone.getWorldMatrix(),(value,i)=>Math.abs(value-target[i])));
     }
     for(const part of node.getMesh().listPrimitives()){
       const indices=part.getIndices(),p=part.getAttribute('POSITION');
       const joints=part.getAttribute('JOINTS_0'),weights=part.getAttribute('WEIGHTS_0');
       assert(indices&&p&&joints&&weights);
       assert.equal(joints.getCount(),p.getCount());
       assert.equal(weights.getCount(),p.getCount());
       const row=[];
       for(let i=0;i<weights.getCount();i++){
         weights.getElement(i,row);
         assert(Math.abs(row.reduce((total,x)=>total+x,0)-1)<.01,'unnormalized garment skin weight');
       }
       triangles+=indices.getCount()/3;
       vertices+=p.getCount();
     }
   }
   assert(vertices>500&&triangles>500&&names.size>=60);
   assert(drift<.0002,'garment and host bind bases diverge');
   result.push({file,bytes:bytes.length,triangles,vertices,joints:names.size,maxBindMatrixDelta:drift,
     sha256:createHash('sha256').update(bytes).digest('hex')});
 }
}
console.log(JSON.stringify(result,null,2));
