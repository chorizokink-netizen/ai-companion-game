/** Mobile Chromium evidence from the running game. Use a Vite --mode review server.
 * Speech fixtures hold the app's real server-clock cursor at a sustained cue
 * so all three intended mouth shapes can be captured without relying on OS voices.
 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect,webkit} from '@playwright/test';
import sharp from 'sharp';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4217/';
const output=resolve(process.env.REVIEW_OUTPUT||'status/review/rocketbox-v2');
const posterDir=process.env.RB_POSTER_DIR;
const variant=process.env.RB_QUERY;
const postersOnly=process.env.RB_POSTERS_ONLY==='1';
const recapture=process.env.RB_RECAPTURE==='1';
const frontOnly=process.env.RB_FRONT_ONLY==='1';
const compareFaces=process.env.RB_COMPARE_FACES==='1';
const viewport={width:390,height:844},dpr=3;
const castList=[['mira','female'],['marko','male']].filter(([cast])=>!process.env.RB_CAST||process.env.RB_CAST===cast);
const useWebKit=process.env.RB_BROWSER==='webkit';
if(useWebKit&&!compareFaces)throw new Error('WebKit mode only supports the matched face comparison');
const browser=useWebKit?await webkit.launch():await chromium.launch({
 executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']
});
const suite={browser:(useWebKit?'WebKit':'Chromium')+' iPhone 13 viewport emulation (not physical iPhone)',viewport:[390,844],dpr,shots:{}};
const camera=page=>page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas');
const capture=async (page,cast,tag,data={})=>{
 const before=await page.evaluate(()=>window.__rbFixture.ratio(3));
 await page.waitForFunction(frame=>{
   const live=window.__rbFixture.read();
   return live.width===1170&&live.height===2532&&live.frame>frame&&!live.cup;
 },before,{timeout:15000});
 const captured=await page.evaluate(live=>live?window.__rbFixture.read():window.__rbFixture.pause(),compareFaces);
 let bytes;
 try{
   if(compareFaces){
     // Read within the real render pass. WebKit may discard the default
     // framebuffer before a compositor screenshot of a paused scene.
     let data;
     await expect.poll(async()=>{
       data=await page.evaluate(()=>window.__rbFixture.capturePixels());
       return !!data;
     },{timeout:15000}).toBe(true);
     bytes=Buffer.from(data.split(',')[1],'base64');
     const center=await sharp(bytes).extract({left:290,top:510,width:630,height:640}).stats();
     assert(center.channels[3]?.mean>55&&center.channels[0].mean>35,'Face capture contains no lit subject');
   }else bytes=await page.screenshot({scale:'device',timeout:30000});
 }finally{await page.evaluate(live=>live?window.__rbFixture.ratio(1):window.__rbFixture.resume(),compareFaces);}
 const name=cast+'-'+tag+'.webp';
 const meta=await sharp(bytes).webp(compareFaces?{lossless:true}:{quality:79}).toFile(resolve(output,name));
 assert.deepEqual([meta.width,meta.height],[1170,2532]);
 suite.shots[name]={...data,...captured,bytes:meta.size};
 await writeFile(resolve(output,'capture-audit.json'),JSON.stringify(suite,null,2)+'\n');
 console.log(name,meta.width,meta.height);
};
async function swipe(page,ax,ay,bx,by){
 const session=await page.context().newCDPSession(page);
 const send=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
 const point=(x,y)=>[{x,y,id:0,radiusX:2,radiusY:2,force:1}];
 await send('touchStart',point(ax,ay));
 for(let step=1;step<=8;step++){
   const f=step/8;await send('touchMove',point(ax+(bx-ax)*f,ay+(by-ay)*f));
 }
 await page.waitForTimeout(140); // compare fixed camera angles without fling inertia
 await send('touchEnd',[]);
 await session.detach();
}
async function start(cast,gender,{room='default',hour=19,poster=false}={}){
 const page=await browser.newPage({...devices['iPhone 13'],viewport,screen:viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],models=[],failedRequests=[];
 if(compareFaces)page.on('requestfailed',request=>failedRequests.push([request.url(),request.failure()]));
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('console',message=>{if(/(?:avatar failed|THREE.WebGLProgram: Shader Error)/i.test(message.text()))errors.push(message.text())});
 page.on('response',response=>{if(/\/avatars\/.*\.glb$/i.test(new URL(response.url()).pathname))models.push({path:new URL(response.url()).pathname,status:response.status()})});
 await page.addInitScript(({room,hour,gender,poster})=>{
   Date.prototype.getHours=()=>hour;
   localStorage.setItem('tykho:call-room:'+gender,room);
   window.__portraitProfileSettings={ratio:1,fixed:true,idleProbe:true,...(poster?{roomProbe:true,holdFirstFrame:true}:{})};
   window.__rbOpening=[];
   document.addEventListener('pointerdown',event=>{
     if(event.target.closest('[data-persona]'))window.__rbPicked=performance.now();
   },true);
 },{room,hour,gender,poster});
 await page.route(/\/(?:src\/TalkingHeadScene\.jsx|assets\/TalkingHeadScene-[\w-]+\.js)(?:\?.*)?$/,async route=>{
   const response=await route.fetch({maxRetries:2}),source=await response.text();
   const marker=/bridge\.current\s*=\s*api\s*;/;
   assert(marker.test(source),'The review hook could not find the real scene bridge');
   await route.fulfill({response,body:source.replace(marker,match=>match+`
     window.__rbFixture={
       read(){
         const canvas=head.renderer.domElement;
         const eye=head.objectLeftEye.getWorldPosition(new Vector3())
           .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5).project(head.camera);
         return {eye:[eye.x,eye.y],sincePick:performance.now()-(window.__rbPicked??performance.now()),
           sinceFirstFrame:performance.now()-(performance.getEntriesByName('tykho:avatar-first-frame')[0]?.startTime??performance.now()),
           width:canvas.width,height:canvas.height,frame:canvas.__callRenderedFrames,
           mouth:canvas.__callMouthProbe,orbit:canvas.__callOrbit,
           action:node.dataset.idleAction??null,cup:node.dataset.idleAction==='sip-cup'&&node.__idleFrame?.cup===true,
           smile:head.getValue('mouthSmileLeft')??0,mood:head.moodName};
       },
       speech(viseme){
         api.setState('speaking',null,false);
         api.serverStart({track:{visemes:['viseme_'+viseme],vtimes:[0],vdurations:[1000]},
           clock:()=>.48,durationMs:1000,text:'А О М',lang:'uk'});
       },
       happy(){
         api.browserEnd();api.setState('idle',{mood:'happy'},false);
       },
       capturePixels(){
         if(Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0)>.12)return null;
         // Lock the comparison to the same neutral head and torso pose.
         // Do not change any facial morph; the real call animates A/smile.
         const saved=[];
         for(const name of ['Hips','Spine','Spine1','Spine2','Neck','Head','LeftEye','RightEye']){
           const bone=head.armature.getObjectByName(name),rest=head.poseAvatar.props[name+'.quaternion'];
           if(bone&&rest){saved.push([bone,bone.quaternion.clone()]);bone.quaternion.copy(rest)}
         }
         try{
           lastDrawPose=-1;
           head.render();
           return head.renderer.domElement.toDataURL('image/png');
         }finally{for(const [bone,rotation] of saved)bone.quaternion.copy(rotation)}

       },
       pause(){head.stop();return this.read()},
       resume(){this.ratio(1);head.start()},
       ratio(value){
         const frame=head.renderer.domElement.__callRenderedFrames;
         head.renderer.setPixelRatio(value);
         return frame;
       },
       neutral(){
         api.browserEnd();api.setState('idle',null,false);
       }
     };
     const openingMonitor=()=>{
       if(!head.renderer?.domElement?.isConnected)return;
       const item=window.__rbFixture.read();
       if(item.sinceFirstFrame>5200)return;
       window.__rbOpening.push({sincePick:item.sincePick,sinceFirstFrame:item.sinceFirstFrame,
         action:item.action,cup:item.cup,mouth:item.mouth});
       requestAnimationFrame(openingMonitor);
     };
     requestAnimationFrame(openingMonitor);
   `)});
 });
 const target=new URL(url);
 if(variant)target.searchParams.set('avatar',variant);
 await page.goto(target.href);
 await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await page.locator('[data-persona="'+gender+'"]').tap();
 try{await expect(camera(page)).toBeVisible({timeout:45000});}
 catch(error){console.error({errors,models,failedRequests});throw error;}
 assert(models.some(item=>item.path.endsWith('/'+cast+'-rb.glb')&&item.status===200),JSON.stringify(models));
 assert(models.every(item=>item.path.endsWith('/'+cast+'-rb.glb')),JSON.stringify(models));
 return {page,errors,models};
}

try{
 await mkdir(output,{recursive:true});
 if(posterDir)await mkdir(posterDir,{recursive:true});
 for(const [cast,gender] of castList){
   if(!postersOnly){
     const {page,errors,models}=await start(cast,gender);
     const read=()=>page.evaluate(()=>window.__rbFixture.read());
     if(!recapture&&!compareFaces){
       const first=await read();
       assert(first.sinceFirstFrame<5000,'Missed the first five visible seconds');
       assert.equal(first.cup,false,'Cup during the opening');
       await capture(page,cast,'opening');
       assert(suite.shots[cast+'-opening.webp'].sinceFirstFrame<5000,'Missed the first five visible seconds at DPR 3');
     }
     await expect.poll(async()=>await camera(page).evaluate(el=>el.__callHeadFramed),{timeout:17000}).toBe(true);
     const opening=await page.evaluate(()=>window.__rbOpening.filter(x=>x.mouth));
     assert(opening.length>0&&opening.every(x=>!x.cup),'Cup during the opening sequence');
     if(compareFaces){
       await page.evaluate(()=>window.__rbFixture.neutral());
       await expect.poll(async()=>{const p=await read();return !p.cup&&p.mouth?.source==='idle'&&Math.abs(p.orbit?.yaw??0)<1},{timeout:12000}).toBe(true);
       await capture(page,cast,'front',{source:'live neutral front'});
     }
     if(!recapture){
       for(const [tag,name] of (compareFaces?[['a','aa']]:[['a','aa'],['o','O'],['m','PP']])){
         await page.evaluate(v=>window.__rbFixture.speech(v),name);
         await expect.poll(async()=>(await read()).mouth?.viseme,{timeout:10000}).toBe(name);
         const probe=await read();
         assert(probe.mouth.open>.2);
         assert.equal(probe.cup,false,'Cup during a phoneme');
         await capture(page,cast,tag,{source:'game server-audio clock held at a fixture cue',...probe});
       }
     }
     if(!frontOnly){
       await page.evaluate(()=>window.__rbFixture.happy());
       await expect.poll(async()=>{
         const f=await read();
         return f.mood==='happy'&&f.mouth?.source==='idle'&&!f.cup?f.smile:0;
       },{timeout:17000}).toBeGreaterThan(.30);
       await capture(page,cast,'smile',{source:'real happy reaction'});
       if(!compareFaces){
       await page.evaluate(()=>window.__rbFixture.neutral());
       await swipe(page,255,460,134,460);
       await expect.poll(async()=>(await read()).orbit?.yaw,{timeout:12000}).toBeGreaterThan(30);
       const threeQuarter=await read();
       assert(threeQuarter.orbit.yaw<=52);
       assert(Math.abs(threeQuarter.eye[0])<.28,'Face left the portrait center at ¾');
       await capture(page,cast,'three-quarter',{source:'native touch swipe',...threeQuarter});
       await swipe(page,335,515,65,415);
       await expect.poll(async()=>(await read()).orbit?.yaw,{timeout:12000}).toBeGreaterThan(57);
       await expect.poll(async()=>(await read()).orbit?.pitch,{timeout:12000}).toBeLessThan(-12);
       assert(Math.abs((await read()).eye[0])<.28,'Face left the portrait center after the second swipe');
       await capture(page,cast,'camera-swipe',{source:'second native touch swipe',...await read()});
       }
     }
     assert.deepEqual(errors,[]);
     suite[cast]={models,openingReadings:opening.length,maxOpeningSampleMs:Math.round(Math.max(...opening.map(x=>x.sinceFirstFrame)))};
     await page.close();
   }
   if(posterDir){
     for(const room of (process.env.RB_POSTER_ALL==='1'?['default',gender==='female'?'kitchen':'loggia']:['default'])){
       for(const hour of (process.env.RB_POSTER_ALL==='1'?[12,19]:[19])){
         const {page,errors}=await start(cast,gender,{room,hour,poster:true});
         const scene=page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"]');
         const id=await scene.getAttribute('data-call-backdrop');
         const img=await scene.screenshot({scale:'css',timeout:45000,
           style:'.video-call > :not(.video-call-picture), .video-call-surface { visibility:hidden !important; } .call-portrait-fade { display:none !important; }'});
         const name=id+'.webp';
         let result;
         for(const quality of [83,77,70,62,54]){
           result=await sharp(img).webp({quality}).toFile(resolve(posterDir,name));
           if(result.size<=60_000)break;
         }
         assert.deepEqual([result.width,result.height],[390,844]);
         assert(result.size<=60_000);
         assert.deepEqual(errors,[]);
         await page.close();console.log(name,result.size);
       }
     }
   }
 }
 if(!postersOnly)await writeFile(resolve(output,'capture-audit.json'),JSON.stringify(suite,null,2)+'\n');
 console.log('Rocketbox captures passed',Object.keys(suite.shots).length);
}finally{await browser.close()}
