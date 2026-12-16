import {BufferAttribute,Group,Matrix4,Skeleton} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {callTops,validTop} from './call-top-options.js';
import {belowTee} from './call-top-visibility.js';

function stripDefaultTop(armature,gender){
 const masks=[];
 armature.traverse(mesh=>{
   if(!mesh.isSkinnedMesh)return;
   if(mesh.name==='Mira_Neckline_Seam'||mesh.name==='Marko_Crewneck_Binding'||
       (gender==='male'&&mesh.material?.name==='Clothing_Sport_Tee')){
     const visible=mesh.visible;
     masks.push(show=>{mesh.visible=show&&visible});
   }
   if(gender==='female'&&mesh.name==='Outfit_F_sport'){
     const full=mesh.geometry.index;
     if(!full)throw Error('Missing indexed Mira outfit');
     const trousers=new BufferAttribute(belowTee(mesh.geometry.attributes.position,full.array),1);
     masks.push(show=>mesh.geometry.setIndex(show?full:trousers));
   }
 });
 if(masks.length!==2)throw Error('Default tee pieces not found');
 return shown=>masks.forEach(apply=>apply(shown));
}

function release(group){
 const geometries=new Set(),materials=new Set(),textures=new Set(),skeletons=new Set();
 group.traverse(mesh=>{
   if(!mesh.isMesh)return;
   geometries.add(mesh.geometry);
   if(mesh.isSkinnedMesh)skeletons.add(mesh.skeleton);
   for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
     if(!material)continue;
     materials.add(material);
     for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
   }
 });
 for(const texture of textures)texture.dispose();
 for(const material of materials)material.dispose();
 for(const geometry of geometries)geometry.dispose();
 for(const skeleton of skeletons)skeleton.dispose();
 group.removeFromParent();
}

async function outfitGroup(url,armature,portraitMaterial,signal){
 const bytes=await fetch(url,{signal,priority:'low'}).then(response=>{
   if(!response.ok)throw Error('Garment download failed');
   return response.arrayBuffer();
 });
 const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
   .parseAsync(bytes,new URL('.',url).href);
 const group=new Group(),plans=[],old=new Map();
 try{
   if(signal.aborted)throw new DOMException('Call ended','AbortError');
   scene.updateMatrixWorld(true);
   const root=scene.getObjectByName('Armature');
   if(!root)throw Error('Garment has no TalkingHead rig');
   const fromWorld=root.matrixWorld.clone().invert();
   const joints=new Map();
   // The compact avatar keeps unused joint nodes for the hierarchy, but
   // Three marks only joints used by a loaded skin as Bone instances.
   armature.traverse(node=>{if(node.name)joints.set(node.name,node)});
   root.traverse(mesh=>{
     if(!mesh.isSkinnedMesh)return;
     const ids=mesh.geometry.attributes.skinIndex,weights=mesh.geometry.attributes.skinWeight;
     const used=new Set();
     for(let i=0;i<ids.count;i++)for(let lane=0;lane<4;lane++){
       if(weights.getComponent(i,lane)>0)used.add(ids.getComponent(i,lane));
     }
     const mapped=mesh.skeleton.bones.map((bone,index)=>{
       const live=joints.get(bone.name);
       if(used.has(index)&&!live?.isBone)throw Error('Garment joint missing from live skin: '+bone.name);
       return live??joints.get('Hips');
     });
     const matrix=new Matrix4().multiplyMatrices(fromWorld,mesh.matrixWorld);
     if(!mesh.material?.isMeshStandardMaterial)throw Error('Expected the authored garment material');
     plans.push({mesh,mapped,matrix,bind:mesh.bindMatrix.clone(),inverses:mesh.skeleton.boneInverses.map(m=>m.clone())});
   });
   if(!plans.length)throw Error('Garment has no skin');
   for(const part of plans){
     const {mesh,mapped,matrix,bind,inverses}=part;
     const original=mesh.material;
     if(!old.has(original))old.set(original,portraitMaterial(original));
     mesh.material=old.get(original);
     mesh.matrixAutoUpdate=false;
     mesh.matrix.copy(matrix);
     // Keep the garment's own inverse binds: Meshopt may have moved its
     // quantization scale into these matrices, independently of the face.
     mesh.bind(new Skeleton(mapped,inverses),bind);
     mesh.frustumCulled=false;
     group.add(mesh);
   }
   for(const original of old.keys())original.dispose();
   return group;
 }catch(error){release(group);release(scene);throw error}
}

export function createCallWardrobe({armature,gender,portraitMaterial,onChange,onError}){
 const controller=new AbortController(), loaded=new Map(), pending=new Map();
 let showDefault=null, active='tee', sequence=0;
 function setActive(key){
   if(key==='tee')showDefault?.(true);
   else{
     showDefault??=stripDefaultTop(armature,gender);
     showDefault(false);
   }
   for(const [name,group] of loaded)group.visible=name===key;
   active=key;onChange(key);
 }
 async function select(value){
   const key=validTop(gender,value),serial=++sequence;
   if(key===active){onChange(key);return}
   if(key==='tee'){setActive(key);return}
   if(!loaded.has(key)){
     let promise=pending.get(key);
     if(!promise){
       const file=callTops[gender][key];
       let url=file;
       try{url=JSON.parse(document.getElementById('boot-plan').textContent).callTops?.[file]??file}catch{}
       promise=outfitGroup(new URL(url,document.baseURI).href,armature,portraitMaterial,controller.signal).then(group=>{
         if(controller.signal.aborted){release(group);return}
         group.name='CallTop_'+key;
         group.visible=false;
         armature.add(group);
         loaded.set(key,group);
       }).finally(()=>pending.delete(key));
       pending.set(key,promise);
     }
     try{await promise}
     catch(error){if(!controller.signal.aborted&&serial===sequence){console.warn('Call top could not load:',error);onError(active)}return}
   }
   if(!controller.signal.aborted&&serial===sequence&&loaded.has(key)){
     try{setActive(key)}
     catch(error){console.warn('Call top could not attach:',error);onError(active)}
   }
 }
 return {select,dispose(){
   controller.abort();
   showDefault?.(true);
   for(const group of loaded.values())release(group);
   loaded.clear();
 }};
}
