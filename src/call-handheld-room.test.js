import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {Box3,Raycaster,Vector3} from 'three';
import {loadHandheldRoom,disposeHandheldRoom,HANDHELD_ROOM_LAYOUT} from './call-handheld-room.js';

test('Blender rooms decode in one batched mesh with both daylight and evening',async()=>{
 const fetch=globalThis.fetch;
 const document=globalThis.document;
 globalThis.document={baseURI:new URL('../public/',import.meta.url).href};
 const files={};
 globalThis.fetch=async (url,{signal}={})=>{
   signal?.throwIfAborted();
   const bytes=files[url.pathname]??=await readFile(fileURLToPath(url));
   assert(bytes.length<1_250_000,'selected room and embedded map stay below 1.25 MB');
   const jsonBytes=bytes.readUInt32LE(12);
   const doc=JSON.parse(bytes.subarray(20,20+jsonBytes));
   const map=doc.extras.surfaceDetail;
   const view=doc.bufferViews[map.bufferView];
   const start=28+jsonBytes+(view.byteOffset??0);
   const info=await sharp(bytes.subarray(start,start+view.byteLength)).metadata();
   assert.deepEqual([info.format,info.width,info.height],['webp',2048,2048]);
   assert.equal(info.channels,3,'packed oak, textile and mineral Blender texture');
   return new Response(bytes);
 };
 try{
   for(const [gender,layout] of Object.entries(HANDHELD_ROOM_LAYOUT)){
     const day=await loadHandheldRoom(gender,'day');
     const evening=await loadHandheldRoom(gender,'evening');
     day.updateMatrixWorld(true);
     const mesh=day.getObjectByProperty('isMesh',true);
     const dark=evening.getObjectByProperty('isMesh',true);
     const positions=mesh.geometry.attributes.position;
     const a=mesh.geometry.attributes.color.array,b=dark.geometry.attributes.color.array;
     assert(a.length===b.length&&a.length===positions.count*3,'shared day/evening geometry');
     const surface=mesh.geometry.attributes.roomSurface.array;
     assert.deepEqual(surface,dark.geometry.attributes.roomSurface.array);
     const materials=new Set(surface);
     for(const kind of [0,1,2,3,4])assert(materials.has(kind),'at least five visible material families');
     assert(mesh.geometry.index.count<120_000,'room must stay below 40K triangles');
     let daylight=0,eveningLight=0,warm=0;
     for(let i=0;i<a.length;i+=3){
       daylight+=a[i]+a[i+1]+a[i+2];
       eveningLight+=b[i]+b[i+1]+b[i+2];
       warm+=b[i]-b[i+2];
     }
     assert(Math.abs(daylight-eveningLight)>daylight*.23,'separate physically relit variants');
     assert(warm>0,'evening light should be warmer');
     const box=new Box3().setFromObject(day);
     assert(box.min.x<-0.75&&box.max.x>.75&&box.min.z<-4&&box.max.z>=2.7&&box.max.y>=2.5);
     const ray=(origin,direction)=>new Raycaster(origin,direction).intersectObject(day,true)[0];
     const phone=new Vector3(...layout.table);
     const table=ray(phone,new Vector3(0,-1,0));
     assert(table&&table.distance<.069&&table.distance>.039,'phone lens rests just above tabletop');
     assert(ray(phone,new Vector3(0,0,-1)).distance>1,'tabletop portrait lens must not enter furniture');
     for(const [x,,z] of [layout.start,layout.waypoint]){
       const actor=new Vector3(x,1.22,z);
       for(const dx of [-1,1])assert(ray(actor,new Vector3(dx,0,0)).distance>.59,'open shoulder sweep along walk');
     }
     const seat=ray(new Vector3(layout.seat[0],1.28,layout.seat[2]),new Vector3(0,-1,0));
     assert(seat&&seat.point.y>.32&&seat.point.y<.59,'seat is physical room geometry');
     if(gender==='female'){
       // Leave room for Mira’s rearward arm sweep before she lowers onto the
       // bench: no high cabinet/counter edge immediately behind her.
       const rear=ray(new Vector3(layout.seat[0],1.11,layout.seat[2]),new Vector3(0,0,-1));
       assert(rear?.distance>.55,'counter must clear the arm sweep at the bench');
     }else{
       // Looks above the skyline through the physical window, from a range
       // the original painted view never covered. No CSS plate should leak.
       const sky=ray(new Vector3(0,1.58,.65),new Vector3(.018,.24,-1).normalize());
       assert(sky?.point.z<-31&&sky.point.y>9,'glazing has full sky overscan');
     }
     let disposed=false;
     mesh.geometry.addEventListener('dispose',()=>{disposed=true;});
     disposeHandheldRoom(day);disposeHandheldRoom(evening);
     assert(disposed);
   }
   const controller=new AbortController();controller.abort();
   await assert.rejects(loadHandheldRoom('female','day',{signal:controller.signal}),/aborted/i);
 }finally{
   globalThis.fetch=fetch;
   globalThis.document=document;
 }
});
