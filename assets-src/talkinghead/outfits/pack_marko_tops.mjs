/** Run using node with the game's dependencies available on a parent path.
 * Preserve unquantized metric positions/bind space; Meshopt is transport only. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stat,writeFile} from 'node:fs/promises';
const [production,input,output,project=process.cwd()]=process.argv.slice(2);
const require=createRequire(resolve(project,'package.json'));
const use=async name=>import(pathToFileURL(require.resolve(name)).href);
const {NodeIO}=await use('@gltf-transform/core');
const {prune}=await use('@gltf-transform/functions');
const {ALL_EXTENSIONS,EXTMeshoptCompression}=await use('@gltf-transform/extensions');
const {MeshoptDecoder,MeshoptEncoder}=await use('meshoptimizer');
const {Matrix4}=require('three');
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const source=(await io.read(production)).getRoot();
const prodSkin=source.listNodes().find(n=>/^Skin_M_sport$/.test(n.getName())).getSkin();
const prodSkinSet=new Set(prodSkin.listJoints().map(j=>j.getName()));
const prodByName=new Map(source.listNodes().map(n=>[n.getName(),n]));
const stats={};
for(const name of ['hoodie','turtleneck']){
 const src=resolve(input,'marko-top-'+name+'.raw.glb'),dest=resolve(output,'marko-top-'+name+'.glb');
 const doc=await io.read(src),root=doc.getRoot();
 const node=root.listNodes().find(n=>n.getMesh()&&n.getSkin());
 const skin=node.getSkin(),js=skin.listJoints();
 let max=0,maxUsed=0;
 const weights=new Set();
 for(const p of node.getMesh().listPrimitives()){
  const fiber=p.getAttribute('COLOR_1');
  if(fiber)p.setAttribute('COLOR_0',fiber).setAttribute('COLOR_1',null);
  const idx=p.getAttribute('JOINTS_0').getArray(),w=p.getAttribute('WEIGHTS_0').getArray();
  idx.forEach((v,i)=>{if(w[i]>0)weights.add(js[v].getName())});
 }
 for(const j of js){
  const pj=prodByName.get(j.getName());if(!pj)throw Error('Missing production joint '+j.getName());
  const a=j.getWorldMatrix(),b=pj.getWorldMatrix(),d=Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
  if(weights.has(j.getName())){maxUsed=Math.max(maxUsed,d)}
  max=Math.max(max,d);
 }
 // Blender's import may adjust axial roll and tips in ways that do not alter
 // rest vertices. The public skin must match exact production joint frames.
 const ownByName=new Map(root.listNodes().map(n=>[n.getName(),n]));
 const avatarProductionArm=prodByName.get('Armature'),rawArm=ownByName.get('Armature');
 if(rawArm&&avatarProductionArm)rawArm.setMatrix(avatarProductionArm.getMatrix());
 for(const j of js)j.setMatrix(prodByName.get(j.getName()).getMatrix());
 const meshGlobal=new Matrix4().fromArray(node.getWorldMatrix());
 const inverses=js.flatMap(j=>new Matrix4().fromArray(j.getWorldMatrix()).invert().multiply(meshGlobal).toArray());
 skin.getInverseBindMatrices().setArray(new Float32Array(inverses));
 let after=0;
 for(const j of js){
  const a=j.getWorldMatrix(),b=prodByName.get(j.getName()).getWorldMatrix();
  if(weights.has(j.getName()))after=Math.max(after,...a.map((v,i)=>Math.abs(v-b[i])));
 }
 if(after>1e-5)throw Error('Bind frame drift '+after+' original '+maxUsed);
 await doc.transform(prune({keepAttributes:true,keepLeaves:true}));
 doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.FILTER});
 await io.write(dest,doc);
 const bytes=(await stat(dest)).size;
 if(bytes>400000)throw Error('Asset too large '+bytes);
 stats[name]={asset:dest,bytes,weightedJoints:[...weights],allJoints:js.length,maximumProductionJointMatrixDriftBefore:max,maximumWeightedJointMatrixDriftBefore:maxUsed,maximumWeightedJointMatrixDriftAfter:after,allWeightedNamesOnProductionSkin:[...weights].every(n=>prodSkinSet.has(n)),positionEncoding:'unquantized meters'};
}
await writeFile(resolve(output,'marko-top-metrics.json'),JSON.stringify(stats,null,2)+'\n');
console.log(JSON.stringify(stats,null,2));
