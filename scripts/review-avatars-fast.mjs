/** Capture the game's real first 3D frame and matched close-ups. The browser
 * hook below pauses that frame only in this review, never in the app. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/avatars-fast');
const posters=resolve(process.env.REVIEW_POSTERS||'public/avatars');
const before=process.env.REVIEW_BEFORE;
const after=process.env.REVIEW_AFTER;
const closeEdge=1.62;
if(!before||!after)throw Error('Provide REVIEW_BEFORE and REVIEW_AFTER directories with build-output GLBs');
const cors={contentType:'model/gltf-binary'};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function faceTargets(bytes){
 const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 const skin=gltf.nodes.find(n=>/^Skin_[FM]_sport$/.test(n.name));
 const names=gltf.meshes[skin.mesh].extras.targetNames;
 return {arkit:names.filter(n=>!/^viseme_|^call/.test(n)).length,
   oculus:names.filter(n=>n.startsWith('viseme_')).length,
   call:names.filter(n=>n.startsWith('call')).length};
}
await mkdir(output,{recursive:true});
await mkdir(posters,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});

async function shot(id,name,bytes,reference){
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,locale:'uk-UA',serviceWorkers:'block'});
 const errors=[];
 let fetched=false;
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('console',message=>{if(message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text())});
 await page.addInitScript(()=>{
   let seed=60129031;
   Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
   window.__portraitProfileSettings={ratio:3,fixed:true};
   window.__avatarFast={capture(head,fxaa,draw,metadata){
     if(this.frame)return;
     // Pause animation after drawing. No lights, background, bone pose or
     // framing are changed for the first-frame poster.
     head.stop();
     this.head=head;this.fxaa=fxaa;
     this.frame={...metadata,dpr:devicePixelRatio,ratio:head.renderer.getPixelRatio(),
       backing:[head.renderer.domElement.width,head.renderer.domElement.height],
       bands:fxaa.bands,camera:head.camera.position.toArray(),quaternion:head.camera.quaternion.toArray(),
       fov:head.camera.fov,mood:head.moodName,
       smile:['mouthSmileLeft','mouthSmileRight','callJoyV7'].map(k=>head.getValue(k)??0)};
   }};
 });
 await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
   const response=await route.fetch();
   const source=await response.text();
   const mark='performance.mark("tykho:avatar-first-frame");';
   assert.equal(source.split(mark).length,2,'first game draw hook changed');
   await route.fulfill({response,body:source.replace(mark,mark+'window.__avatarFast.capture(head,fxaa,draw,{drawCount:rendered,position:head.controls.target.toArray()});')});
 });
 await page.route(/\/avatars\/(?:mira|marko)\.glb(?:\?.*)?$/,route=>{
   if(new URL(route.request().url()).pathname.endsWith('/'+id+'.glb'))fetched=true;
   return route.fulfill({...cors,body:bytes});
 });
 await page.goto(url);
 const button=title=>page.getByRole('button',{name:title,exact:true});
 await button('Мені є 18').tap();
 await button(name).tap();
 const surface=page.locator('.talking-head[data-avatar-ready=true]');
 await expect(surface.locator('canvas')).toBeVisible({timeout:40000});
 assert(fetched);
 const frame=await page.evaluate(()=>window.__avatarFast.frame);
 assert.equal(frame.drawCount,1);
 assert.equal(frame.dpr,3);
 assert.deepEqual(frame.backing,[1170,2532]);
 const capture=async()=>surface.screenshot({type:'png',scale:'device',style:`
   .video-call--active > :not(.video-call-picture) { visibility:hidden!important }
   .video-call-surface { visibility:hidden!important }
 `});
 let first;
 if(reference){
   first=await capture();
   const info=await sharp(first).metadata();assert.deepEqual([info.width,info.height],[1170,2532]);
 }
 const pose=await page.evaluate(({reference,zoom})=>{
   const {head,fxaa}=window.__avatarFast;
   const bones={};const meshes={};
   head.armature.traverse(o=>{
     if(o.isBone){bones[o.name]=[o.position.toArray(),o.quaternion.toArray()];}
     if(o.isSkinnedMesh&&o.morphTargetDictionary){
       meshes[o.name]=Object.fromEntries(Object.entries(o.morphTargetDictionary).map(([k,i])=>[k,o.morphTargetInfluences[i]]));
     }
   });
   const camera=head.camera;
   const photo=(()=>{
     const eye=head.objectLeftEye.getWorldPosition(camera.position.clone())
       .lerp(head.objectRightEye.getWorldPosition(camera.position.clone()),.5);
     eye.y-=.036;
     const right=camera.position.clone().setFromMatrixColumn(camera.matrixWorld,0);
     const up=camera.position.clone().setFromMatrixColumn(camera.matrixWorld,1);
     const delta=eye.clone().sub(camera.position);
     return {position:camera.position.clone().addScaledVector(right,delta.dot(right)).addScaledVector(up,delta.dot(up)+.015).toArray(),
       rotation:camera.quaternion.toArray()};
   })();
   if(reference){
     head.armature.traverse(o=>{
       if(o.isBone&&reference.bones[o.name]){
         const [p,q]=reference.bones[o.name];o.position.fromArray(p);o.quaternion.fromArray(q);
       }
       if(o.isSkinnedMesh&&o.morphTargetDictionary&&reference.meshes[o.name]){
         for(const [k,i] of Object.entries(o.morphTargetDictionary))o.morphTargetInfluences[i]=reference.meshes[o.name][k]??0;
       }
     });
   }
   camera.position.fromArray((reference?.photo??photo).position);
   camera.quaternion.fromArray((reference?.photo??photo).rotation);
   camera.zoom=zoom;
   camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
   head.scene.updateMatrixWorld(true);
   // The app’s draw callback normally checks isRunning. Render the
   // frozen camera with the same portrait passes without advancing a pose.
   fxaa.draw(()=>head.renderer.render(head.scene,camera),head.scene);
   return {bones,meshes,photo};
 },{reference,zoom:closeEdge});
 const close=await capture();
 assert.deepEqual(errors,[]);
 await page.close();
 return {first,close,pose,frame,hash:digest(bytes)};
}

async function writePoster(stem,pixels,width){
 const output=sharp(pixels).resize({width,kernel:'lanczos3'});
 await Promise.all([
   output.clone().webp({quality:91,effort:6}).toFile(stem+'.webp'),
   output.jpeg({quality:94,mozjpeg:true,chromaSubsampling:'4:4:4'}).toFile(stem+'.jpg'),
 ]);
}

try {
 const data={viewport:[390,844],dpr:3,comparisonZoom:closeEdge,casts:{}};
 for(const [id,name] of [['mira','Міра'],['marko','Марко']]){
   const [old,now]=await Promise.all([before,after].map(dir=>readFile(resolve(dir,id+'.glb'))));
   const targets=faceTargets(now);
   assert.deepEqual(targets,{arkit:52,oculus:15,call:4});
   const previous=await shot(id,name,old,null);
   const current=await shot(id,name,now,previous.pose);
   for(const [key,pixels] of [['before',previous.close],['after',current.close]]){
     await sharp(pixels).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:94,mozjpeg:true,chromaSubsampling:'4:4:4'})
       .toFile(resolve(output,id+'-'+key+'.jpg'));
   }
   await writePoster(resolve(posters,id+'-poster'),current.first,390);
   await writePoster(resolve(posters,id+'-poster@3x'),current.first,1170);
   data.casts[id]={productionBefore:{bytes:old.length,sha256:previous.hash},productionAfter:{bytes:now.length,sha256:current.hash},firstFrame:current.frame,targets};
   console.log(id,JSON.stringify(current.frame));
 }
 await writeFile(resolve(output,'capture.json'),JSON.stringify(data,null,2)+'\n');
}finally{await browser.close()}
