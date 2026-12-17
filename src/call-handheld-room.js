import {BufferAttribute,MeshBasicMaterial} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

// All distances are metres, floor up +Y, phone in front of the actor +Z.
export const HANDHELD_ROOM_LAYOUT=Object.freeze({
 female:Object.freeze({
   start:[0,0,0],waypoint:[-.32,0,-.25],seat:[-.77,.45,-.58],show:[-1.02,1.52,-1.58],table:[.12,1.16,.74],
   lensBounds:[-2.4,2.4],dayLight:[-.95,2.24,-1.94],eveningLight:[.99,2.54,-.19],
 }),
 male:Object.freeze({
   start:[0,.06,0],waypoint:[.10,.06,-.25],seat:[.34,.40,-.73],show:[.67,1.66,-1.69],table:[-.12,1.16,.74],
   lensBounds:[-.70,.89],dayLight:[.47,2.26,-1.56],eveningLight:[.15,2.13,-1.18],
 }),
});
export const handheldRoomFiles=Object.freeze({
 female:'handheld-rooms/mira-kitchen-v1.glb',
 male:'handheld-rooms/marko-loggia-v1.glb',
});
function roomUrl(gender){
 try{return JSON.parse(document.getElementById('boot-plan').textContent).callHandheldRooms?.[gender]??handheldRoomFiles[gender]}
 catch{return handheldRoomFiles[gender]}
}

export async function loadHandheldRoom(gender,variant,{signal}={}){
 const file=roomUrl(gender);
 if(!file)throw Error('Unknown handheld room cast');
 const href=new URL(file,document.baseURI);
 const response=await fetch(href,{signal,priority:'low'});
 if(!response.ok)throw Error('Handheld room not available: '+file);
 const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
   .parseAsync(await response.arrayBuffer(),new URL('.',href).href);
 const room=gltf.scene;
 if(signal?.aborted){
   disposeHandheldRoom(room);
   throw signal.reason;
 }
 room.name='Handheld room '+gender;
 let count=0;
 room.traverse(mesh=>{
   if(!mesh.isMesh)return;
   count++;
   const g=mesh.geometry, lit=g.attributes[variant==='day'?'_day':'_evening'];
   if(!lit||lit.itemSize!==3)return;
   const pixels=new Float32Array(lit.count*3);
   for(let i=0;i<lit.count;i++){
     const r=lit.getX(i),green=lit.getY(i),b=lit.getZ(i);
     pixels[i*3]=r*r;pixels[i*3+1]=green*green;pixels[i*3+2]=b*b;
   }
   g.deleteAttribute('_day');
   g.deleteAttribute('_evening');
   g.setAttribute('color',new BufferAttribute(pixels,3));
   mesh.material.dispose();
   mesh.material=new MeshBasicMaterial({vertexColors:true});
   mesh.userData.bakedRoom=true;
   // Same world at both portrait-band passes; room transforms never animate.
   mesh.updateMatrix();mesh.matrixAutoUpdate=false;
 });
 if(count!==1||!room.getObjectByProperty('isMesh',true)?.geometry.getAttribute('color')){
   disposeHandheldRoom(room);
   throw Error('Invalid handheld room mesh: '+file);
 }
 return room;
}
export function disposeHandheldRoom(room){
 room?.removeFromParent();
 room?.traverse(mesh=>{
   if(!mesh.isMesh)return;
   mesh.geometry.dispose();
   mesh.material.dispose();
 });
}
