import {BufferAttribute,LinearFilter,LinearMipmapLinearFilter,MeshBasicMaterial,RepeatWrapping,TextureLoader} from 'three';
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
 female:'handheld-rooms/mira-kitchen-v2.glb',
 male:'handheld-rooms/marko-loggia-v2.glb',
});
function roomUrl(gender){
 try{return JSON.parse(document.getElementById('boot-plan').textContent).callHandheldRooms?.[gender]??handheldRoomFiles[gender]}
 catch{return handheldRoomFiles[gender]}
}

function texturedRoomMaterial(detail){
 const mat=new MeshBasicMaterial({vertexColors:true});
 if(!detail)return mat;
 mat.userData.surfaceDetail=detail;
 mat.customProgramCacheKey=()=> 'room-surface-detail-v2';
 mat.onBeforeCompile=shader=>{
   shader.uniforms.roomDetailMap={value:detail};
   shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
     attribute float roomSurface;
     varying float roomFinish;
     varying vec3 roomPoint;
   `).replace('#include <begin_vertex>',`#include <begin_vertex>
     roomFinish=roomSurface;
     roomPoint=(modelMatrix*vec4(transformed,1.0)).xyz;
   `);
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
     uniform sampler2D roomDetailMap;
     varying float roomFinish;
     varying vec3 roomPoint;
   `).replace('#include <color_fragment>',`#include <color_fragment>
     if(roomFinish>0.5){
       vec3 face=abs(cross(dFdx(roomPoint),dFdy(roomPoint)));
       vec2 uv=face.y>=max(face.x,face.z)?roomPoint.xz:(face.x>face.z?roomPoint.zy:roomPoint.xy);
       // Align oak strip grain with its length and keep fine relief mipmapped.
       float t;
       if(roomFinish<1.5||roomFinish>5.5){
         if(roomFinish>5.5)uv=uv.yx;
         t=0.76*(texture2D(roomDetailMap,uv/0.66).r-0.5);
       }else if(roomFinish<2.5){
         // Fit 38 repeated woven yarns to about twelve centimetres of fabric.
         t=0.72*(texture2D(roomDetailMap,uv/0.125).g-0.5);
       }else{
         float strength=roomFinish<3.5?0.68:0.31;
         t=strength*(texture2D(roomDetailMap,uv/0.47).b-0.5);
       }
       diffuseColor.rgb*=1.0+t;
     }
   `);
 };
 return mat;
}

async function surfaceMap(gltf){
 const info=gltf.parser.json.extras?.surfaceDetail;
 // In Node the asset tests audit embedded data without a browser image codec.
 if(!info||!globalThis.document?.createElementNS)return null;
 const bytes=await gltf.parser.getDependency('bufferView',info.bufferView);
 const url=URL.createObjectURL(new Blob([bytes],{type:info.mimeType}));
 try{
   const detail=await new TextureLoader().loadAsync(url);
   if(detail.image.width!==info.width||detail.image.height!==info.height){
     detail.dispose();
     throw new Error('Invalid handheld room detail dimensions');
   }
   detail.name='Blender oak, weave and ceramic';
   detail.wrapS=detail.wrapT=RepeatWrapping;
   detail.minFilter=LinearMipmapLinearFilter;
   detail.magFilter=LinearFilter;
   detail.anisotropy=2;
   return detail;
 }finally{URL.revokeObjectURL(url);}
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
 let detail;
 try{detail=await surfaceMap(gltf);}catch(e){disposeHandheldRoom(room);throw e;}
 if(signal?.aborted){
   detail?.dispose();
   disposeHandheldRoom(room);
   throw signal.reason;
 }
 room.name='Handheld room '+gender;
 let count=0;
 room.traverse(mesh=>{
   if(!mesh.isMesh)return;
   count++;
   const g=mesh.geometry, lit=g.attributes[variant==='day'?'_day':'_evening'];
   if(!lit||lit.itemSize!==4)return;
   const surfaces=new Uint8Array(lit.count);
   const pixels=new Float32Array(lit.count*3);
   for(let i=0;i<lit.count;i++){
     const r=lit.getX(i),green=lit.getY(i),b=lit.getZ(i);
     surfaces[i]=Math.round(lit.getW(i)*255);
     pixels[i*3]=r*r;pixels[i*3+1]=green*green;pixels[i*3+2]=b*b;
   }
   g.deleteAttribute('_day');
   g.deleteAttribute('_evening');
   g.setAttribute('color',new BufferAttribute(pixels,3));
   g.setAttribute('roomSurface',new BufferAttribute(surfaces,1));
   mesh.material.dispose();
   mesh.material=texturedRoomMaterial(detail);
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
   mesh.material.userData.surfaceDetail?.dispose();
   mesh.material.dispose();
 });
}
