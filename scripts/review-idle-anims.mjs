/** Real in-game portrait capture. Build with Vite --mode review and serve dist
 * under /ai-companion-game. No renderer, costume or motion is mocked. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,devices,expect} from '@playwright/test';
import sharp from 'sharp';
import {idleClip,idleIds} from '../src/call-idle-catalog.js';
import {callTops} from '../src/call-top-options.js';
import {callHairstyles} from '../src/call-hair-catalog.js';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4197/ai-companion-game/';
const out=resolve(process.env.REVIEW_OUTPUT||'status/review/idle-anims');
const actions=process.env.REVIEW_ACTIONS?.split(',')??idleIds;
const touch=process.env.REVIEW_HAIR_TOUCH==='1';
const touchTime={mira:{default:1.96,'low-ponytail':1.98,'shoulder-waves':1.97},
  marko:{default:2.38,'side-sweep':2.38,'brushed-back':2.38}};
if(touch)assert.deepEqual(actions,['tuck-hair']);
const full=process.env.REVIEW_FAST!=='1',viewport={width:390,height:844},dpr=3;
const castKeys={female:'mira',male:'marko'},time='2026-12-16T19:00:00Z';
const hide='.video-call--active > :not(.video-call-picture), .video-call-surface, .call-portrait {visibility:hidden!important}';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});

async function reviewCast(gender){
 const cast=castKeys[gender],errors=[],files=[],looks=[];
 let assets;
 const page=await browser.newPage({...devices['iPhone 13'],viewport,deviceScaleFactor:dpr,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('console',message=>{
   if(/could not load|could not attach|avatar failed/i.test(message.text())||
     message.type()==='error'&&/shader|WebGL/i.test(message.text()))errors.push(message.text());
 });
 try{
   await page.clock.setFixedTime(new Date(time));
   await page.addInitScript(gender=>{
     const {searchParams}=new URL(location.href);
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
     localStorage.setItem('tykho:call-top:'+gender,searchParams.get('outfit')||'tee');
     const hair=searchParams.get('hair');
     if(hair&&hair!=='default')localStorage.setItem('tykho:call-hair:'+gender,hair);
     else localStorage.removeItem('tykho:call-hair:'+gender);
     let seed=640031;
     Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
     const capture=searchParams.has('capture');
     window.__portraitProfileSettings={ratio:capture?3:1.5,fixed:true,idleProbe:true,idlePresentation:true,idleSettle:capture};
   },gender);
   const defaultTop=touch&&cast==='marko'?'turtleneck':Object.keys(callTops[gender])[1];
   const defaultHair=callHairstyles[gender][0].id;
   const outfits=full?Object.keys(callTops[gender]):[defaultTop];
   const hairStyles=full||touch?['default',...callHairstyles[gender].map(look=>look.id)]:[defaultHair];
   for(const top of outfits)for(const hair of hairStyles){
     const path=new URL(url);path.searchParams.set('outfit',top);path.searchParams.set('hair',hair);
     const captureLook=top===defaultTop&&(touch||hair===defaultHair);
     if(captureLook)path.searchParams.set('capture','1');
     await page.goto(path.href,{waitUntil:'domcontentloaded'});
     assets??=await page.evaluate(()=>JSON.parse(document.getElementById('boot-plan')?.textContent??'{}').idleAnims??null);
     if(full)assert(assets,'full QA needs a compiled review release');
     const scene=page.locator(`[data-call-backdrop="${cast}-evening"][data-call-top="${top}"][data-call-hair="${hair}"][data-avatar-ready="true"]`);
     await expect(scene.locator('canvas')).toBeVisible({timeout:45000});
     await scene.locator('img.talking-head-room').evaluate(el=>el.decode());
     await expect(scene.locator('.call-portrait-fade')).toHaveAttribute('data-poster-visible','false',{timeout:30000});
     console.log(cast,top,hair,'wardrobe-ready');
     const canvas=await scene.locator('canvas').elementHandle();
     const dims=await canvas.evaluate(canvas=>[canvas.width,canvas.height,devicePixelRatio]);
     assert.deepEqual(dims,[viewport.width*(captureLook?3:1.5),viewport.height*(captureLook?3:1.5),dpr]);
     const types=[];
     for(const id of actions){
       const spec=idleClip(gender,id,hair);
       const position=touch?touchTime[cast][hair]/5.2:.5;
       const clip=await scene.locator('.talking-head-canvas').evaluate((node,{id,position})=>node.__seekIdle(id,position),{id,position});
       const node=scene.locator('.talking-head-canvas');
       await expect(node).toHaveAttribute('data-idle-frozen',id,{timeout:45000});
       const frame=await node.evaluate(n=>({...n.__idleFrame}));
       assert.equal(frame.id,id);
       assert(Math.abs(frame.time-clip.duration*position)<1e-6);
       assert.equal(frame.weight,1);
       assert.equal(frame.cup,spec.cup);
       assert.equal(clip.path,spec.path);
       if(!full)console.log(cast,id,frame.time);
       assert(await canvas.evaluate(el=>el.isConnected));
       types.push({id,duration:clip.duration,cup:frame.cup,path:assets?.[spec.path]??spec.path});
       if(captureLook){
         const file=cast+'-'+id+(touch?'-'+hair:'')+'.webp';
         const capture=await page.screenshot({scale:'device',style:hide,timeout:60000});
         const image=sharp(capture);const {width,height}=await image.metadata();
         assert.deepEqual([width,height],dims.slice(0,2));
         const bytes=await image.removeAlpha().webp({quality:90,effort:5}).toBuffer();
         await writeFile(resolve(out,file),bytes);
         files.push({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
           outfit:top,hair,time:frame.time,duration:clip.duration});
       }
     }
     looks.push({outfit:top,hair,actions:types});console.log(cast,top,hair,types.length);
   }
   assert.deepEqual(errors,[]);
   return {cast,looks,files,pageErrors:errors};
 }finally{await page.close();}
}
try{
 const casts=[];
 if(process.env.REVIEW_PARALLEL==='1')casts.push(...await Promise.all(Object.keys(castKeys).map(reviewCast)));
 else for(const gender of Object.keys(castKeys))casts.push(await reviewCast(gender));
 const files=casts.flatMap(r=>r.files);
 assert.equal(files.length,actions.length*(touch?6:2));
 assert.equal(new Set(files.map(file=>file.sha256)).size,files.length);
 if(full)assert.equal(casts.flatMap(r=>r.looks).length,18);
 await writeFile(resolve(out,touch?'hair-touch-capture.json':'capture.json'),JSON.stringify({
  viewport:[viewport.width,viewport.height],dpr,backing:[viewport.width*dpr,viewport.height*dpr],
  referenceTime:time,fullWardrobeMatrix:full,casts,
 },null,2)+'\n');
}finally{await browser.close()}
