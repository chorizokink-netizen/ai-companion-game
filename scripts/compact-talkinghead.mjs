import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt,prune,simplifyPrimitive,weld} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';

export async function compactTalkingHead(path){
 await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
 const doc=await io.read(path);
 const root=doc.getRoot();
 await doc.transform(weld());
 for(const node of root.listNodes()){
  const skin=node.getSkin(),mesh=node.getMesh();
  if(!skin||!mesh)continue;
  const joints=skin.listJoints(),inverse=skin.getInverseBindMatrices(),used=new Set();
  for(const p of mesh.listPrimitives()){
   const name=mesh.getName();
   // Keep the facial silhouette while reducing secondary geometry.
   const ratio=/teeth|tongue|gland/i.test(name)?.35:/brows|lashes|ponytail|casualsuit/i.test(name)?.47:.66;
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
 await doc.transform(prune({keepAttributes:true,keepSolidTextures:true}),meshopt({encoder:MeshoptEncoder,level:'medium'}));
 await io.write(path,doc);
}
