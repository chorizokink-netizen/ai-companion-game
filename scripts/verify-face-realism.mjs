import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';

const [orig='public/avatars',source='public/avatars',beforeDist,afterDist]=process.argv.slice(2);
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const report={};
// Evaluate quantized positions with the actual skin palette. The
// production compactor places its dequantization in inverse-bind matrices,
// so the accessor bounds alone do not describe the rendered shell.
function eyeBounds(node){
 const prim=node.getMesh().listPrimitives()[0],skin=node.getSkin();
 const [pos,joints,weights]=['POSITION','JOINTS_0','WEIGHTS_0'].map(n=>prim.getAttribute(n));
 const ib=skin.getInverseBindMatrices(),world=skin.listJoints().map(j=>j.getWorldMatrix());
 const transform=(m,[x,y,z])=>[0,1,2].map(a=>m[a]*x+m[4+a]*y+m[8+a]*z+m[12+a]);
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(let i=0;i<pos.getCount();i++){
  const p=pos.getElement(i,[]),ids=joints.getElement(i,[]),w=weights.getElement(i,[]);
  const v=[0,0,0];
  for(const [k,id] of ids.entries())if(w[k]){
   const q=transform(world[id],transform(ib.getElement(id,[]),p));
   q.forEach((value,a)=>{v[a]+=value*w[k]});
  }
  v.forEach((value,a)=>{min[a]=Math.min(min[a],value);max[a]=Math.max(max[a],value)});
 }
 return {min,max};
}
function validateMaterials(root){
 const skin=root.listMaterials().find(m=>m.getExtras().portraitSurface==='skin');
 const map=skin.getNormalTexture();
 assert.deepEqual(map.getSize(),[1024,1024]);
 assert.equal(map.getMimeType(),'image/webp');
 const cornea=root.listNodes().find(n=>n.getMesh()?.listPrimitives().some(p=>p.getMaterial()?.getExtras().portraitSurface==='cornea'));
 const eye=root.listNodes().find(n=>/_Eyes$/.test(n.getName()));
 assert(cornea?.getSkin()&&eye?.getSkin());
 const mat=cornea.getMesh().listPrimitives()[0].getMaterial();
 assert.equal(mat.getAlphaMode(),'BLEND');
 const globe=eyeBounds(eye), shell=eyeBounds(cornea);
 for(const a of [0,1,2]){
  assert(shell.min[a]>=globe.min[a]-.003&&shell.max[a]<=globe.max[a]+.003,
   'cornea vertex outside the eye after applying the skin palette: '+JSON.stringify({globe,shell}));
 }
 return {globe,shell};
}
for(const cast of ['mira','marko']){
 const file='/'+cast+'.glb', old=(await io.read(orig+file)).getRoot(), candidate=(await io.read(source+file)).getRoot();
 const oldSize=(await stat(orig+file)).size,newSize=(await stat(source+file)).size;
 assert(newSize<=oldSize*1.30);
 let targets=0;
 for(const node of old.listNodes().filter(n=>n.getMesh())){
  const match=candidate.listNodes().find(m=>m.getName()===node.getName());
  assert(match);
  const a=node.getMesh(), b=match.getMesh();
  assert.deepEqual(a.getExtras().targetNames,b.getExtras().targetNames);
  assert.deepEqual(node.getSkin().listJoints().map(x=>x.getName()),match.getSkin().listJoints().map(x=>x.getName()));
  const p=b.listPrimitives();
  for(const [i,primitive] of a.listPrimitives().entries()){
   const prim=p[i];
   for(const name of primitive.listSemantics()){
    if(name==='POSITION'&&/_Eyes$/.test(node.getName()))continue;
    assert.deepEqual(primitive.getAttribute(name).getArray(),prim.getAttribute(name).getArray(),node.getName()+' '+name);
   }
   assert.deepEqual(primitive.getIndices().getArray(),prim.getIndices().getArray());
   for(const [k,target] of primitive.listTargets().entries()){
    targets++;
    for(const semantic of target.listSemantics())assert.deepEqual(target.getAttribute(semantic).getArray(),prim.listTargets()[k].getAttribute(semantic).getArray());
   }
  }
 }
 const ocularSource=validateMaterials(candidate);
 const row=report[cast]={source:{before:oldSize,after:newSize},preservedMorphTargets:targets,ocularSource};
 if(beforeDist&&afterDist){
  row.ocularBuilt=validateMaterials((await io.read(afterDist+file)).getRoot());
  row.built={before:(await stat(beforeDist+file)).size,after:(await stat(afterDist+file)).size};
  assert(row.built.after<=row.built.before*1.3);
 }
}
console.log(JSON.stringify(report,null,2));
