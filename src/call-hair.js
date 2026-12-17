import {Group} from 'three';

function hasMesh(root){
 let found=false;root.traverse(node=>{found||=node.isMesh===true});return found;
}

function release(root){
 root.removeFromParent();
 const resources=new Set();
 root.traverse(node=>{
   if(node.geometry)resources.add(node.geometry);
   if(node.skeleton)resources.add(node.skeleton);
   for(const material of [node.material].flat()){
     if(!material)continue;
     resources.add(material);
     for(const value of Object.values(material))if(value?.isTexture)resources.add(value);
   }
 });
 for(const resource of resources)resource.dispose();
}

// Before TalkingHead poses the GLB, capture the authored Head transform.
// Inverse skin bindings are unsuitable here: the compact GLB may fold mesh
// quantization into individual skins. New grooms use unskinned GLB space.
export function callHairRestInverse(avatar){
 avatar.updateMatrixWorld(true);
 return avatar.getObjectByName('Head')?.matrixWorld.clone().invert();
}

// One group rides the live Head bone. Neither the face rig nor the outfit
// changes, and an old style stays visible until its replacement is complete.
export function createCallHairStage({head,armature,inverseRest,load,portraitMaterial}){
 let active=null,disposed=false,epoch=0,controller=null;
 function detach(){
   if(!active)return;
   for(const [mesh,visible] of active.hidden)mesh.visible=visible;
   release(active.group);
   active=null;
 }
 async function set(option,report=()=>{}){
   if(disposed)return;
   const ticket=++epoch;
   controller?.abort();
   controller=null;
   if(!option){detach();report({id:null,status:'ready'});return;}
   if(active?.id===option.id){report({id:active.id,status:'ready'});return;}
   const request=new AbortController();
   controller=request;
   let source,group,promoted=false;
   report({id:active?.id??null,status:'loading'});
   try{
     if(!head?.isBone||!inverseRest)throw Error('Missing live head binding');
     const old=option.replaces.map(name=>armature.getObjectByName(name));
     if(!old.length||old.some(layer=>!layer||!hasMesh(layer)))throw Error('Missing baked groom layer');
     ({scene:source}=await load(option.path,request.signal));
     if(disposed||ticket!==epoch)return;
     // Keep the glTF hierarchy and its per-mesh dequantization transforms.
     let meshes=0;
     const materials=new Map();
     source.traverse(mesh=>{
       if(!mesh.isMesh)return;
       if(mesh.isSkinnedMesh||mesh.morphTargetInfluences?.length||!mesh.geometry.getAttribute('normal')||!mesh.material?.isMeshStandardMaterial)
         throw Error('Expected only static Blender hair meshes');
       meshes++;
     });
     if(!meshes)throw Error('Empty hairstyle');
     source.traverse(mesh=>{
       if(!mesh.isMesh)return;
       const original=mesh.material;
       if(!materials.has(original))materials.set(original,portraitMaterial(original));
       mesh.material=materials.get(original);
     });
     for(const original of materials.keys())original.dispose();
     group=new Group();
     group.name='CallHair_'+option.id;
     group.matrixAutoUpdate=false;
     group.matrix.copy(inverseRest);
     group.matrixWorldNeedsUpdate=true;
     group.add(source);
     detach();
     const hidden=old.map(mesh=>[mesh,mesh.visible]);
     for(const [mesh] of hidden)mesh.visible=false;
     head.add(group);
     active={id:option.id,hidden,group};
     promoted=true;
     report({id:option.id,status:'ready'});
   }catch(error){
     if(!disposed&&ticket===epoch){
       console.warn('Call hairstyle could not load:',error);
       report({id:active?.id??null,status:'error'});
     }
   }finally{
     if(!promoted&&source)release(group??source);
     if(controller===request)controller=null;
   }
 }
 return {set,dispose(){disposed=true;++epoch;controller?.abort();detach();}};
}
