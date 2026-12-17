/** Export unskinned quantized positions so Blender uses the exact shader coordinates. */
import {writeFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;
const read=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const result={};
for(const cast of ['mira','marko']){
 const root=(await read.read('public/avatars/'+cast+'-rb.glb')).getRoot();
 const skin=root.listSkins()[0],joints=skin.listJoints();
 const parents=new Map(root.listNodes().flatMap(n=>n.listChildren().map(c=>[c,n])));
 result[cast]=Object.fromEntries(root.listMeshes()[0].listPrimitives().map(part=>{
  const p=part.getAttribute('POSITION');
  const indices=part.getAttribute('JOINTS_0'),weights=part.getAttribute('WEIGHTS_0');
  const row=[];
  return [part.getMaterial().getName(),{joints:Array.from(indices.getArray()),weights:Array.from({length:weights.getCount()},(_,i)=>weights.getElement(i,row).slice()).flat(),position:Array.from(p.getArray(),v=>p.getNormalized()?Math.max(-1,v/32767):v),triangles:Array.from(part.getIndices().getArray())}];
 }));
 const inverses=skin.getInverseBindMatrices();
 result[cast].skin=joints.map((n,i)=>({name:n.getName(),local:n.getMatrix(),
   parent:joints.indexOf(parents.get(n)),inv:inverses.getElement(i,[])}));
}
await writeFile(process.argv[2]??'/tmp/rb-alive-bind.json',JSON.stringify(result));
