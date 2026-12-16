import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt,prune,simplifyPrimitive,weld} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';

export async function compactTalkingHead(path){
 await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
 const doc=await io.read(path);
 const root=doc.getRoot();
 const faceMeshes=new Set(root.listNodes().filter(n=>/^Skin_[FM]_sport$/.test(n.getName())).map(n=>n.getMesh()));
 // The call scene converts these assets to Lambert and reads no normal,
 // AO, emissive or metallic-roughness textures. Keep authored maps in
 // public source GLBs, but don't send the unused maps to the browser.
 for(const material of root.listMaterials()){
  material.setNormalTexture(null).setOcclusionTexture(null).setEmissiveTexture(null).setMetallicRoughnessTexture(null);
 }
 // Keep the entire ARKit/Oculus registry on the primary skin even for a
 // neutral/no-op key. Drop redundant zero layers on secondary meshes only.
 // This keeps the original cast and lip shapes, but avoids many empty
 // morph-texture layers and vertex-shader iterations in mobile WebKit.
 for(const mesh of root.listMeshes()){
  const names=mesh.getExtras().targetNames;
  const primitives=mesh.listPrimitives();
  if(!names?.length||!primitives.length||faceMeshes.has(mesh))continue;
  const targets=primitives.map(p=>p.listTargets());
  const weights=mesh.getWeights();
  const live=names.map((_,i)=>targets.some(ts=>ts[i]?.listSemantics().some(
   key=>ts[i].getAttribute(key).getArray().some(value=>value!==0))));
  primitives.forEach((p,k)=>targets[k].forEach((t,i)=>{if(!live[i])p.removeTarget(t)}));
  mesh.setExtras({...mesh.getExtras(),targetNames:names.filter((_,i)=>live[i])});
  if(weights.length)mesh.setWeights(weights.filter((_,i)=>live[i]));
 }
 await doc.transform(weld());
 for(const node of root.listNodes()){
  const skin=node.getSkin(),mesh=node.getMesh();
  if(!skin||!mesh)continue;
  const joints=skin.listJoints(),inverse=skin.getInverseBindMatrices(),used=new Set();
  for(const p of mesh.listPrimitives()){
   const name=mesh.getName();
   // Keep the facial silhouette while reducing secondary geometry.
   const ratio=/teeth|tongue|gland/i.test(name)?.32:/brows|lashes|ponytail|casualsuit|outfit|crewneck|beard|hair|underlay/i.test(name)?.43:/_Body/i.test(name)?.53:.66;
   simplifyPrimitive(p,{simplifier:MeshoptSimplifier,ratio,error:.004,lockBorder:false});
   const ids=p.getAttribute('JOINTS_0')?.getArray(),weights=p.getAttribute('WEIGHTS_0')?.getArray();
   if(ids&&weights)for(let i=0;i<ids.length;i++)if(weights[i]>0)used.add(ids[i]);
  }
  if(!inverse||!used.size||used.size===joints.length)continue;
  const keep=[...used].sort((a,b)=>a-b), remap=new Map(keep.map((x,i)=>[x,i])),old=inverse.getArray();
  const next=doc.createSkin(skin.getName()).setSkeleton(skin.getSkeleton());
  for(const i of keep)next.addJoint(joints[i]);
  next.setInverseBindMatrices(inverse.clone().setArray(new Float32Array(keep.flatMap(i=>[...old.subarray(i*16,i*16+16)]))));
  for(const p of mesh.listPrimitives()){
   const acc=p.getAttribute('JOINTS_0'),ids=acc?.getArray(),weights=p.getAttribute('WEIGHTS_0')?.getArray();
   if(acc&&weights)p.setAttribute('JOINTS_0',acc.clone().setArray(ids.map((x,i)=>weights[i]>0?remap.get(x):0)));
  }
  node.setSkin(next);
 }
 await doc.transform(prune({keepAttributes:true,keepSolidTextures:true}),meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:15,quantizeTexcoord:14,quantizeNormal:10,quantizeWeight:12}));
 await io.write(path,doc);
}
