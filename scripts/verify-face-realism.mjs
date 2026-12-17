import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';

const [orig='public/avatars',source='public/avatars',beforeDist,afterDist]=process.argv.slice(2);
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const report={};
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
 validateMaterials(candidate);
 const row=report[cast]={source:{before:oldSize,after:newSize},preservedMorphTargets:targets};
 if(beforeDist&&afterDist){
  validateMaterials((await io.read(afterDist+file)).getRoot());
  row.built={before:(await stat(beforeDist+file)).size,after:(await stat(afterDist+file)).size};
  assert(row.built.after<=row.built.before*1.3);
 }
}
console.log(JSON.stringify(report,null,2));
