/** Live call, stock pose templates, actual lazy clothing swap and DPR-3 stills. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callTops} from '../src/call-top-options.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4175/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/outfits');
const debug=resolve(process.env.REVIEW_POSES||output);
const baseAvatars=process.env.REVIEW_ASSETS;
await mkdir(output,{recursive:true});
await mkdir(debug,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={viewport:[390,844],devicePixelRatio:3,room:'day',cast:{}};

try{
 for(const [cast,gender,label] of [['mira','female','Міра'],['marko','male','Марко']]){
   if(process.env.REVIEW_CAST&&cast!==process.env.REVIEW_CAST)continue;
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
   const errors=[],requested=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('console',message=>{if(process.env.REVIEW_DEBUG)console.log(label,message.type(),message.text());if(message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text())});
   page.on('request',req=>{
     const path=new URL(req.url()).pathname;
     if(/\/avatars\/.*\.glb$/.test(path))requested.push(path);
   });
   const base=baseAvatars?await readFile(resolve(baseAvatars,cast+'.glb')):null;
   if(base)await page.route(new RegExp('/avatars/'+cast+'\\.glb(?:\\?.*)?$'),route=>
     route.fulfill({body:base,contentType:'model/gltf-binary'}));
   await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
   await page.addInitScript(()=>{
     window.__portraitProfileSettings={ratio:1,fixed:true};
     window.__callMotionReview=true;
   });
   await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
     const response=await route.fetch(),source=await response.text();
     const mark='bridge.current = api;';
     assert.equal(source.split(mark).length,2,'review hook no longer matches the call renderer');
     await route.fulfill({response,body:source.replace(mark,mark+`
       window.__outfitsReview={head,api,still(pose){
         const camera=head.camera,start=camera.position.clone();
         if(pose==='wave'){
           // Keep the entire moving hand in the narrow review crop while
           // preserving the same pose, view angle and game materials.
           const point=name=>head.armature.getObjectByName(name)?.getWorldPosition(start.clone());
           const right=start.clone().setFromMatrixColumn(camera.matrixWorld,0);
           const back=start.clone().setFromMatrixColumn(camera.matrixWorld,2);
           const eyes=point('LeftEye').lerp(point('RightEye'),.5);
           const hand=['RightHand','RightHandThumb4','RightHandIndex4','RightHandMiddle4','RightHandRing4','RightHandPinky4'].map(point).filter(Boolean);
           const points=[...hand,eyes.clone().addScaledVector(right,-.103),eyes.clone().addScaledVector(right,.103)];
           const views=()=>points.map(p=>p.clone().project(camera).x);
           function extent(){const x=views();return [Math.min(...x),Math.max(...x)]}
           const [a,b]=extent();
           if(a<-.87||b>.87){
             const z=eyes.distanceTo(camera.position);
             if(b-a>1.55)camera.position.addScaledVector(back,z*((b-a)/1.50-1));
             camera.updateMatrixWorld(true);
             const [l,r]=extent(),dd=eyes.distanceTo(camera.position);
             camera.position.addScaledVector(right,(l+r)*.5*dd*Math.tan(camera.fov*Math.PI/360)*camera.aspect);
             camera.updateMatrixWorld(true);
           }
         }
         head.renderer.setPixelRatio(3);
         fxaa.draw(()=>head.renderer.render(head.scene,head.camera),head.scene);
         camera.position.copy(start);camera.updateMatrixWorld(true);
       },resume(){
         head.renderer.setPixelRatio(1);
         head.start();
       }};
     `),});
   });
   await page.goto(url);
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:label,exact:true}).tap();
   const surface=page.locator(`[data-call-backdrop="${cast}-day"][data-avatar-ready="true"]`);
   const canvas=surface.locator('canvas');
   await expect(canvas).toBeVisible({timeout:40000});
   await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:40000}).toBe(true);
   const img=surface.locator('img.talking-head-room');
   await img.evaluate(el=>el.decode());
   assert.equal(requested.filter(path=>path.includes('-top-')).length,0,'default call must not preload tops');
   const original=await page.evaluate(()=>window.__outfitsReview.head.armature.uuid);
   const baseRequests=requested.filter(path=>path.endsWith('/'+cast+'.glb')).length;
   evidence.cast[cast]={armature:original,room:await img.evaluate(el=>el.currentSrc),options:{}};
   let gestureId=1000;
   async function state(gesture){
     await page.evaluate(({gesture,id})=>{
       const {head,api,resume}=window.__outfitsReview;
       if(!head.isRunning)resume();
       for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,0);
       if(gesture)api.setState('idle',{mood:'neutral',gesture,id},false);
       else {api.stop();api.setState('idle',{mood:'neutral',id},false);}
     },{gesture,id:++gestureId});
   }
   async function frame(key,pose){
     const visual=await page.waitForFunction(({key,pose})=>{
       const {head,still}=window.__outfitsReview;
       const holder=head.renderer.domElement.closest('[data-call-top]');
       if(holder.dataset.callTop!==key)return false;
       const pos=name=>head.armature.getObjectByName(name)?.getWorldPosition(head.camera.position.clone());
       const palm=pos('RightHandMiddle1'),wrist=pos('RightHand'),elbow=pos('RightForeArm');
       const rise=wrist.y-elbow.y;
       const palmScreen=palm.clone().project(head.camera),tip=pos('RightHandMiddle4');
       const blink=Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0);
       if(blink>.20)return false;
       if(pose==='wave'&&(rise<.10||!tip||tip.y-wrist.y<.048||palmScreen.y<-.31||Math.abs(palmScreen.x)>.98||palmScreen.y>.9))return false;
       if(pose==='front'&&rise>-.035)return false;
       if(pose==='shrug'&&head.renderer.domElement.parentElement.dataset.headGesture!=='shrug')return false;
       const group=head.armature.getObjectByName('CallTop_'+key);
       if(key!=='tee'&&!group?.visible)return false;
       let meshes=0,liveJoints=0;
       group?.traverse(mesh=>{if(mesh.isSkinnedMesh){
         meshes++;
         for(const joint of mesh.skeleton.bones)if(head.armature.getObjectByName(joint.name)===joint)liveJoints++;
       }});
       head.stop();still(pose);
       return {rise,palmNdc:palmScreen.toArray(),meshes,liveJoints,armature:head.armature.uuid,
          backing:[head.renderer.domElement.width,head.renderer.domElement.height],dpr:devicePixelRatio};
     },{key,pose},{timeout:20000}).then(result=>result.jsonValue());
     assert.equal(visual.armature,original,'changing tops must not reload the avatar');
     assert.deepEqual(visual.backing,[1170,2532]);
     assert.equal(visual.dpr,3);
     if(key!=='tee')assert(visual.meshes>0&&visual.liveJoints>0);
     const shot=await surface.screenshot({type:'png',scale:'device',style:`
       .video-call--active > :not(.video-call-picture) { visibility:hidden!important }
       .video-call-surface,.talking-head .call-portrait-fade[data-poster-visible="false"] { visibility:hidden!important }
     `});
     const raw=await sharp(shot).metadata();assert.deepEqual([raw.width,raw.height],[1170,2532]);
     await sharp(shot).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'})
       .toFile(resolve(pose==='shrug'?debug:output,`${cast}-${key}-${pose}.jpg`));
     return visual;
   }
   for(const key of Object.keys(callTops[gender])){
     if(process.env.REVIEW_TOP&&key!==process.env.REVIEW_TOP)continue;
     await state(false);
     if(key!=='tee'){
       const picker=page.getByRole('combobox',{name:'Одяг',exact:true});
       if(!await picker.isVisible())await page.getByRole('button',{name:'Керування дзвінком',exact:true}).press('Enter');
       await picker.selectOption(key);
       try{await expect(surface).toHaveAttribute('data-call-top',key,{timeout:15000});}catch(error){console.log({requests:requested,notice:await page.locator('[role=status]').allTextContents(),selection:await picker.count()?await picker.inputValue():null});throw error;}
     }
     await state(false);
     const front=await frame(key,'front');
     await state('wave');
     const wave=await frame(key,'wave');
     let shrug=null;
     if(key!=='tee'){
       await state(false);
       await page.waitForFunction(()=>window.__outfitsReview.head.getValue('headRotateZ')!==null);
       await state('shrug');
       await page.waitForTimeout(360);
       shrug=await frame(key,'shrug');
     }
     evidence.cast[cast].options[key]={front,wave,shrug};
     console.log(cast,key,'front/wave',wave.rise.toFixed(3),'live joints',wave.liveJoints);
   }
   if(!process.env.REVIEW_TOP){
     await state(false);
     const picker=page.getByRole('combobox',{name:'Одяг',exact:true});
     if(!await picker.isVisible())await page.getByRole('button',{name:'Керування дзвінком',exact:true}).press('Enter');
     await picker.selectOption('tee');
     await expect(surface).toHaveAttribute('data-call-top','tee');
     assert.equal(await page.evaluate(()=>window.__outfitsReview.head.armature.uuid),original);
     assert.equal(requested.filter(path=>path.includes('-top-')).length,2);
     evidence.cast[cast].restoredTeeOnSameRig=true;
   }
   assert.deepEqual(errors,[]);
   assert.equal(requested.filter(path=>path.endsWith('/'+cast+'.glb')).length,baseRequests,'switches must not fetch the base GLB again');
   evidence.cast[cast].requests=requested;
   evidence.cast[cast].baseSha256=base&&createHash('sha256').update(base).digest('hex');
   await page.close();
 }
 await writeFile(resolve(output,'capture.json'),JSON.stringify(evidence,null,2)+'\n');
}finally{await browser.close()}
