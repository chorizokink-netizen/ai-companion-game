/** Run against Vite --mode review (actual call canvas, no mock avatars).
 * Optional REVIEW_TOPS is a URL to a checkout of the accepted outfit module,
 * served by Vite, with the four GLBs alongside it for premerge integration QA.
 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {callHairstyles} from '../src/call-hair-catalog.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4180/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/hair');
const fitDump=process.env.REVIEW_FIT_DUMP;
const tops=process.env.REVIEW_TOPS;
await mkdir(output,{recursive:true});
if(fitDump)await mkdir(fitDump,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={viewport:[390,844],devicePixelRatio:3,renderBacking:[1170,2532],cast:{}};
try{
 for(const [cast,gender,label] of [['mira','female','Міра'],['marko','male','Марко']]){
   if(process.env.REVIEW_CAST&&cast!==process.env.REVIEW_CAST)continue;
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:3,timezoneId:'UTC',locale:'uk-UA',serviceWorkers:'block'});
   const errors=[],requested=[];
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('console',message=>{
     if(process.env.REVIEW_DEBUG)console.log(label,message.type(),message.text());
     if((message.type()==='error'&&/shader|WebGL/i.test(message.text()))||/could not load|avatar failed/i.test(message.text()))errors.push(message.text());
   });
   page.on('request',req=>{
     const path=new URL(req.url()).pathname;
     if(/\/avatars\/.*\.glb$/.test(path))requested.push(path);
   });
   if(tops)await page.route(/\/avatars\/.*-top-.*\.glb(?:\?.*)?$/,route=>
     route.fulfill({path:resolve(tops.replace(/^\//,''),new URL(route.request().url()).pathname.split('/').pop()),contentType:'model/gltf-binary'}));
   await page.clock.setFixedTime(new Date('2026-12-16T19:00:00Z'));
   await page.addInitScript(()=>{window.__portraitProfileSettings={ratio:1,fixed:true};window.__callMotionReview=true});
   await page.route(/\/src\/TalkingHeadScene\.jsx(?:\?.*)?$/,async route=>{
     const response=await route.fetch(),source=await response.text();
     const mark='bridge.current = api;';
     assert.equal(source.split(mark).length,2,'review hook no longer matches the call renderer');
     await route.fulfill({response,body:source.replace(mark,mark+`
       const reviewOrbit={yaw:0,pitch:0,zoom:1};
       latest.current.orbit.current={engaged:true,tick:()=>reviewOrbit,down(){},move(){},end(){return 'tap'}};
       const reviewPos=name=>head.armature.getObjectByName(name)?.getWorldPosition(new Vector3());
       let reviewWardrobe;
       window.__hairReview={head,api,orbit:reviewOrbit,pos:reviewPos,
         async dress(top){
           const {createCallWardrobe}=await import(${JSON.stringify(tops?tops+'/call-wardrobe.js':'/unused-review-top')});
           if(!reviewWardrobe)reviewWardrobe=createCallWardrobe({armature:head.armature,gender,
             portraitMaterial:hairRig.current.portraitMaterial,onChange:()=>{},onError:()=>{}});
           await reviewWardrobe.select(top);
           if(top!=='tee'&&!head.armature.getObjectByName('CallTop_'+top)?.visible)throw Error('Missing outfit '+top);
         },
         dump(hair,top){
           head.scene.updateMatrixWorld(true);
           const p=new Vector3();
           function parts(root,keep=()=>true,bodyOnly=false){
             const pieces=[];
             root?.traverse(mesh=>{
               if(!mesh.isMesh||!mesh.visible||!keep(mesh))return;
               const vs=[],a=mesh.geometry.attributes.position,index=mesh.geometry.index;
               for(let i=0;i<a.count;i++){
                 mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
                 vs.push(p.toArray());
               }
               let ix=index?Array.from(index.array):Array.from({length:a.count},(_,i)=>i);
               if(bodyOnly&&mesh.isSkinnedMesh){
                 const {skinIndex,skinWeight}=mesh.geometry.attributes;
                 const torso=i=>{
                   let n=0;
                   for(let k=0;k<4;k++){
                     const joint=mesh.skeleton.bones[skinIndex.getComponent(i,k)]?.name;
                     if(joint&&!/Head|Neck|Eye/.test(joint))n+=skinWeight.getComponent(i,k);
                   }
                   return n>.5;
                 };
                 const allowed=Array.from({length:a.count},(_,i)=>torso(i));
                 ix=ix.filter((_,i)=>{const a=i-i%3;return allowed[ix[a]]&&allowed[ix[a+1]]&&allowed[ix[a+2]]});
               }
               if(ix.length)pieces.push({name:mesh.name,vs,ix});
             });
             return pieces;
           }
           const arms=parts(head.armature,mesh=>/^(Skin_[FM]_sport|Mira_Bare_Nail|Marko_Bare_Nail)/i.test(mesh.name),true);
           return {hair:parts(head.objectHead.getObjectByName('CallHair_'+hair)),top:parts(head.armature.getObjectByName('CallTop_'+top)),arms};
         },
         still(pose){
           const c=head.camera,original=c.position.clone();
           const right=original.clone().setFromMatrixColumn(c.matrixWorld,0),back=original.clone().setFromMatrixColumn(c.matrixWorld,2);
           const eyes=reviewPos('LeftEye').lerp(reviewPos('RightEye'),.5);
           const pivot=eyes.clone().lerp(reviewPos('Head'),.25);
           const depth=-c.worldToLocal(pivot.clone()).z;
           const offset=pivot.clone().project(c).x*depth*Math.tan(c.fov*Math.PI/360)*c.aspect;
           c.position.addScaledVector(right,offset);
           c.updateMatrixWorld(true);
           head.scene.updateMatrixWorld(true);
           const points=[eyes.clone().addScaledVector(right,-.103),eyes.clone().addScaledVector(right,.103)];
           const holder=c===head.camera&&head.renderer.domElement.closest('[data-call-hair]');
           const groom=head.objectHead.getObjectByName('CallHair_'+holder?.dataset.callHair);
           groom?.traverse(mesh=>{
             if(!mesh.isMesh)return;
             const p=new Vector3(),data=mesh.geometry.attributes.position;
             for(let i=0;i<data.count;i+=3)points.push(p.fromBufferAttribute(data,i).clone().applyMatrix4(mesh.matrixWorld));
           });
           if(pose==='wave'){
             points.push(...['RightHand','RightHandThumb4','RightHandIndex4','RightHandMiddle4','RightHandRing4','RightHandPinky4'].map(reviewPos).filter(Boolean));
           }
           const extent=()=>{
             let a=Infinity,b=-Infinity;
             for(const point of points){const x=point.clone().project(c).x;a=Math.min(a,x);b=Math.max(b,x);}
             return [a,b];
           };
           const [a,b]=extent();
           if(a<-.86||b>.86){
             if(b-a>1.63)c.position.addScaledVector(back,depth*((b-a)/1.61-1));
             c.updateMatrixWorld(true);
             const [l,r]=extent(),dd=-c.worldToLocal(pivot.clone()).z;
             c.position.addScaledVector(right,(l+r)*.5*dd*Math.tan(c.fov*Math.PI/360)*c.aspect);
             c.updateMatrixWorld(true);
           }
           head.renderer.setPixelRatio(3);
           fxaa.draw(()=>head.renderer.render(head.scene,head.camera),head.scene);
           c.position.copy(original);c.updateMatrixWorld(true);
         },
         resume(){
           head.renderer.setPixelRatio(1);
           if(!head.isRunning)head.start();
         }
       };
     `),});
   });
   await page.goto(url);
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:label,exact:true}).tap();
   const surface=page.locator(`[data-call-backdrop="${cast}-evening"][data-avatar-ready="true"]`);
   const canvas=surface.locator('canvas');
   await expect(canvas).toBeVisible({timeout:45000});
   await expect.poll(()=>canvas.evaluate(el=>el.__callHeadFramed),{timeout:45000}).toBe(true);
   const img=surface.locator('img.talking-head-room');
   await img.evaluate(el=>el.decode());
   assert.equal(requested.filter(path=>path.includes('-hair-')).length,0,'default call must not preload hair');
   const original=await page.evaluate(()=>window.__hairReview.head.armature.uuid);
   const originalCanvas=await canvas.elementHandle();
   assert(originalCanvas);
   const baseRequests=requested.filter(path=>path.endsWith('/'+cast+'.glb')).length;
   evidence.cast[cast]={armature:original,room:await img.evaluate(el=>el.currentSrc),options:{}};
   let gestureId=1000;
   async function state(gesture,yaw){
     await page.evaluate(({gesture,id,yaw})=>{
       const {head,api,orbit,resume}=window.__hairReview;
       resume();orbit.yaw=yaw;
       if(gesture)api.setState('idle',{mood:'neutral',gesture,id},false);
       else{api.stop();api.setState('idle',{mood:'neutral',id},false);}
       for(const axis of ['bodyRotateX','bodyRotateY','bodyRotateZ','headRotateX','headRotateY','headRotateZ'])head.setFixedValue(axis,0);
     },{gesture,id:++gestureId,yaw});
     if(gesture==='shrug')await page.waitForTimeout(525);
     if(!gesture)await page.waitForTimeout(360);
   }
   async function frame(option,pose,yaw,{top,save,saveFit}={}){
     const key=option.id;
     await state(pose==='wave'||pose==='shrug'?pose:null,yaw);
     const visual=await page.waitForFunction(({key,pose,hidden,yaw})=>{
       const {head,still,pos,orbit}=window.__hairReview;
       const holder=head.renderer.domElement.closest('[data-call-hair]');
       if(holder.dataset.callHair!==key||head.renderer.domElement.__callOrbit?.yaw!==yaw)return false;
       const palm=pos('RightHandMiddle1'),wrist=pos('RightHand'),elbow=pos('RightForeArm'),tip=pos('RightHandMiddle4');
       const rise=wrist.y-elbow.y,palmScreen=palm.clone().project(head.camera);
       const blink=Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0);
       if(blink>.20)return false;
       if(pose==='wave'&&(rise<.10||!tip||tip.y-wrist.y<.048||palmScreen.y<-.31||Math.abs(palmScreen.x)>.98||palmScreen.y>.9))return false;
       if(pose!=='wave'&&rise>-.035)return false;
       if(pose==='shrug'&&head.renderer.domElement.parentElement.dataset.headGesture!=='shrug')return false;
       const group=head.objectHead.getObjectByName('CallHair_'+key);
       if(!group||group.parent!==head.objectHead||hidden.some(name=>head.armature.getObjectByName(name)?.visible!==false))return false;
       head.stop();still(pose);
       return {rise,yaw,armature:head.armature.uuid,orbit:{...orbit},backing:[head.renderer.domElement.width,head.renderer.domElement.height],dpr:devicePixelRatio};
     },{key,pose,hidden:option.replaces,yaw},{timeout:20000}).then(result=>result.jsonValue());
     assert.equal(visual.armature,original,'changing hairstyles must not reload the avatar');
     assert.deepEqual(visual.backing,[1170,2532]);
     assert.equal(visual.dpr,3);
     assert(await originalCanvas.evaluate(el=>el.isConnected));
     const filename=`${cast}-${key}-${saveFit?'fit-'+top+'-':''}${pose}`;
     if(fitDump&&saveFit){
       const dump=await page.evaluate(({key,top})=>window.__hairReview.dump(key,top),{key,top});
       assert(dump.hair.length&&dump.top.length,'fit sample must contain both meshes');
       await writeFile(resolve(fitDump,filename+'.json'),JSON.stringify(dump));
     }
     if(save){
       const shot=await surface.screenshot({type:'png',scale:'device',style:`
         .video-call--active > :not(.video-call-picture) { visibility:hidden!important }
         .video-call-surface,.talking-head .call-portrait-fade[data-poster-visible="false"] { visibility:hidden!important }
       `});
       const raw=await sharp(shot).metadata();assert.deepEqual([raw.width,raw.height],[1170,2532]);
       await sharp(shot).resize(390,844,{kernel:'lanczos3'}).jpeg({quality:93,mozjpeg:true,chromaSubsampling:'4:4:4'})
          .toFile(resolve(output,filename+'.jpg'));
     }
     return visual;
   }
   const hairTab=page.getByRole('button',{name:'Зачіска',exact:true});
   const picker=key=>page.locator(`[data-call-hair-option="${key}"]`);
   async function selectHair(key){
     const choice=picker(key);
     if(!await choice.isVisible()){
       if(!await hairTab.isVisible())await page.getByRole('button',{name:'Керування дзвінком',exact:true}).press('Enter');
       await hairTab.tap();
     }
     await choice.tap();
   }
   const menu=page.getByRole('button',{name:'Керування дзвінком',exact:true});
   if(!await hairTab.isVisible())await menu.press('Enter');
   let ii=0;
   for(const option of callHairstyles[gender]){
     console.log(cast,option.id);
     await page.evaluate(()=>window.__hairReview.head.stop());
     await selectHair(option.id);
     try{await expect(surface).toHaveAttribute('data-call-hair',option.id,{timeout:22000});}
     catch(error){console.log({requested,errors,value:await picker(option.id).count()?await picker(option.id).getAttribute('aria-pressed'):null,notices:await page.locator('[role=status]').allTextContents(),groups:await page.evaluate(()=>window.__hairReview.head.objectHead.children.map(x=>x.name))});throw error;}
     const frames={};
     if(tops)await page.evaluate(top=>window.__hairReview.dress(top),gender==='female'?'sweater':'turtleneck');
     for(const [pose,yaw,save] of [['front',0,true],['three-quarter',-46,true],['wave',0,true],['left-limit',-60,false],['right-limit',60,false]]){
       frames[pose]=await frame(option,pose,yaw,{save:save||!!process.env.REVIEW_LIMITS});
     }
     if(tops)for(const top of (gender==='female'?['sweater','plaid']:['hoodie','turtleneck'])){
       await page.evaluate(top=>window.__hairReview.dress(top),top);
       frames[top]={};
       for(const pose of ['wave','shrug']){
         frames[top][pose]=await frame(option,pose,0,{top,save:!!process.env.REVIEW_FIT_STILLS,saveFit:true});
       }
     }
     evidence.cast[cast].options[option.id]=frames;
     if(++ii<callHairstyles[gender].length){
       // Restore the default top for the next comparison.
       if(tops)await page.evaluate(()=>window.__hairReview.dress('tee').catch(()=>{}));
       await state(null,0);
       if(!await hairTab.isVisible())await menu.press('Enter');
     }
   }
   await state(null,0);
   await page.evaluate(()=>window.__hairReview.head.stop());
   if(!await hairTab.isVisible())await menu.press('Enter');
   await selectHair('default');
   await expect(surface).toHaveAttribute('data-call-hair','default');
   assert(await originalCanvas.evaluate(el=>el.isConnected));
   assert.equal(await page.evaluate(()=>window.__hairReview.head.armature.uuid),original);
   assert.equal(requested.filter(path=>path.includes('-hair-')).length,2);
   assert.equal(requested.filter(path=>path.endsWith('/'+cast+'.glb')).length,baseRequests);
   assert.deepEqual(errors,[]);
   evidence.cast[cast].requests=requested;
   evidence.cast[cast].restoredDefault=true;
   evidence.cast[cast].errors=errors;
   await page.close();
 }
 await writeFile(resolve(output,'capture.json'),JSON.stringify(evidence,null,2)+'\n');
}finally{await browser.close()}
