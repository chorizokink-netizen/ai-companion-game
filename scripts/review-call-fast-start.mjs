import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit,expect} from '@playwright/test';
import sharp from 'sharp';

const out=process.env.FAST_START_OUT??'status/review/fast-start';
const dist=resolve(process.env.FAST_START_DIST??'dist');
const reports=[];
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wav':'audio/wav','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.mp3':'audio/mpeg'};
let throttle=true, offline=false, queue=0, fail=0, failed=0, models=[],voiceRequests=[];
const server=createServer(async(req,res)=>{
 if(offline){res.destroy();return;}
 const url=new URL(req.url,'http://127.0.0.1');
 const path=url.pathname.slice(1)||'index.html';
 const model=/-rb\.glb$/u.test(path);
 // Voice inference runs in separate CI. Detect any heavy transfer before 3D;
 // don't stream the post-frame engine download between test scenarios.
 if(/^voice\/(?:.*\.onnx|ort-.*\.wasm)$/u.test(path)){
   voiceRequests.push(Date.now());res.writeHead(503);res.end();return;
 }
 try{
   assert(!path.includes('..'));
   if(model){
     models.push({url:url.pathname+url.search,at:Date.now()});
     if(fail>0){fail--;failed++;res.writeHead(503);res.end();return}
   }
   const data=await readFile(resolve(dist,path));
   res.setHeader('content-type',types[extname(path)]??'application/octet-stream');
   res.setHeader('content-length',data.length);
   if(!throttle){res.end(data);return;}
   // 4 Mbit/s aggregate downstream, 20 ms RTT. Model and app shell share
   // the same connection budget; Cache Storage reads never visit this server.
   await delay(20);
   for(let p=0;p<data.length&&!res.destroyed;p+=24576){
     const chunk=data.subarray(p,p+24576);
     const now=performance.now();
     queue=Math.max(queue,now)+chunk.length/500;
     await delay(Math.max(0,queue-now));
     if(!res.destroyed)res.write(chunk);
   }
   res.end();
 }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
const remote=process.env.FAST_START_URL;
if(!remote)await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root=remote??'http://127.0.0.1:'+server.address().port+'/';
const browser=await webkit.launch();
const shot=async(page,file)=>{
 if(process.env.FAST_START_NO_SHOTS)return;
 // Capture the live Rocketbox face, not the two faces composited during
 // the intentional poster fade. First-frame timing is recorded separately.
 await expect(page.locator('.talking-head .call-portrait-fade')).toHaveCSS('opacity','0');
 const measuredViewport=page.viewportSize();
 const resize=measuredViewport.width!==390||measuredViewport.height!==844;
 // Capture on the requested evidence canvas only after the actual SE
 // timing has ended; restore its native-size layout before the next run.
 if(resize){
   await page.setViewportSize({width:390,height:844});
   // A resize clears the WebGL framebuffer; wait for its next draw.
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>
     requestAnimationFrame(()=>requestAnimationFrame(done)))));
 }
 try{
   const png=await page.screenshot({scale:'css'});
   const image=sharp(png),size=await image.metadata();
   assert.deepEqual([size.width,size.height],[390,844]);
   await image.webp({quality:79}).toFile(out+'/'+file+'.webp');
 }finally{if(resize)await page.setViewportSize(measuredViewport)}
};
async function setup(profile,gender,{fresh=false}={}){
 const preset=devices[profile], size=preset.screen??preset.viewport;
 const context=await browser.newContext({...preset,viewport:size,screen:size,locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'allow'});
 await context.addInitScript(({gender,fresh})=>{
   Object.defineProperty(navigator,'standalone',{value:true});
   Date.prototype.getHours=()=>14;
   if(!fresh&&!localStorage.getItem('tykho:avatar')){
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   }
 },{gender,fresh});
 const page=await context.newPage();
 return {context,page};
}
const screen=page=>page.locator('main[data-call-screen=incoming]');
const avatar=page=>page.locator('[data-avatar-variant=rb][data-avatar-ready=true]');
async function answer(page,{params='?avatar=rb',wait=true,firstPersona,rocketbox=true}={}){
 const errors=[];
 const err=e=>errors.push(String(e));page.on('pageerror',err);
 await page.goto(new URL(params,root).href,{waitUntil:'domcontentloaded'});
 if(firstPersona){
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.locator('button[data-persona='+firstPersona+']').tap();
 }
 if(rocketbox)await expect(screen(page).locator('.incoming-photo')).toHaveAttribute('src',/posters\/rocketbox\//u,{timeout:16000});
 // Mark from the actual real touch-handler (not the automation command),
 // wait for the renderer’s first completed draw, never count a poster.
 await screen(page).getByRole('button',{name:'Відповісти',exact:true}).tap({force:true,timeout:10000});
 if(wait)await expect(avatar(page)).toBeVisible({timeout:50000});
 if(wait&&rocketbox)await expect(page.locator('.talking-head .call-portrait-fade')).toHaveAttribute('src',/posters\/rocketbox\//u,{timeout:16000});
 const timing=await page.evaluate(()=>{
   const answer=performance.getEntriesByName('tykho:incoming-answer').at(-1);
   const frame=performance.getEntriesByName('tykho:avatar-first-frame').at(-1);
   const request=performance.getEntriesByType('resource').find(x=>/-rb\.glb\?/u.test(x.name));
   const warm=performance.getEntriesByName('tykho:rocketbox-warm-start')[0];
   const mark=name=>performance.getEntriesByName(name).at(-1)?.startTime;
   const decoder=performance.getEntriesByType('resource').filter(entry=>/basis_transcoder-/.test(entry.name));
   return {manual:answer?.detail?.manual,answerMs:answer?.startTime,faceMs:frame?.startTime,
     sentBeforeAnswer:warm?.startTime<answer?.startTime,networkStartMs:request?.startTime,networkEndMs:request?.responseEnd,warmStartMs:warm?.startTime,
     bytesMs:mark('tykho:avatar-bytes-ready'),parseMs:mark('tykho:avatar-parse-ready'),
     decoderEndMs:decoder.length?Math.max(...decoder.map(entry=>entry.responseEnd)):undefined,
     poster:!!document.querySelector('.video-call-picture img')};
 });
 assert(timing.manual,'Auto-answer is not a valid click benchmark');
 if(wait)assert(timing.faceMs>timing.answerMs&&timing.sentBeforeAnswer,JSON.stringify(timing));
 assert.deepEqual(errors,[]);
 page.off('pageerror',err);
 return {...timing,answerToFaceMs:wait?Math.round(timing.faceMs-timing.answerMs):null};
}
try{
 await mkdir(out,{recursive:true});
 const matrix=process.env.FAST_START_FULL_MATRIX
   ?[['iPhone 13','female'],['iPhone 13','male'],['iPhone SE','female'],['iPhone SE','male']]
   :[['iPhone 13','female'],['iPhone SE','male']];
 for(const [profile,gender] of matrix){
   const evidenceTag=process.env.FAST_START_FULL_MATRIX?profile.toLowerCase().replaceAll(' ','-')+'-'+gender:gender;
   const {context,page}=await setup(profile,gender);
   const cases={};
   throttle=true;queue=0;models=[];voiceRequests=[];
   cases.cold=await answer(page);
   if(!remote){
     const faceWall=await page.evaluate(()=>performance.timeOrigin+performance.getEntriesByName('tykho:avatar-first-frame').at(-1).startTime);
     assert(!voiceRequests.some(at=>at<faceWall-20),'Heavy voice download started before the first face');
   }
   throttle=false;
   cases.cold.viewport=page.viewportSize();
   assert.deepEqual(cases.cold.viewport,devices[profile].screen??devices[profile].viewport);
   console.log(profile,'cold',JSON.stringify(cases.cold),models);
   await shot(page,evidenceTag+'-cold');
   await expect.poll(()=>page.evaluate(async requireBasis=>{
     if(!navigator.serviceWorker.controller)return false;
     const keys=await caches.keys();
     for(const cache of keys.filter(k=>k.startsWith('tykho-release:'))){
       const paths=(await (await caches.open(cache)).keys()).map(r=>r.url);
       if(!paths.some(path=>/-rb\.glb\?v=/u.test(path)))continue;
       if(requireBasis&&!['js','wasm'].every(ext=>paths.some(path=>/basis_transcoder-/.test(path)&&path.endsWith('.'+ext))))continue;
       return true;
     }return false;
   },Boolean(process.env.FAST_START_REQUIRE_BASIS)),{timeout:100000,intervals:[200,400,700]}).toBe(true);
   assert(models.length>=1||remote);
   throttle=true;queue=0;models=[];
   cases.warm=await answer(page);
   console.log(profile,'warm',JSON.stringify(cases.warm),models);
   assert.equal(models.length,0,'Warm launch did not use Cache Storage');
   await shot(page,evidenceTag+'-warm');
   if(!remote){
     // Abruptly drop every request at the origin rather than WebKit's
     // Playwright offline emulation, which can suppress the worker itself.
     offline=true;
     try{cases.offline=await answer(page)}finally{offline=false;}
     assert.equal(models.length,0);
   }
   console.log(profile,gender,JSON.stringify(cases));
   reports.push({profile,gender,...cases});
   if(remote){
     const wanted=process.env.FAST_START_DEFAULT_RB==='1'?'rb':'standard';
     const base=await answer(page,{params:'',wait:false,rocketbox:wanted==='rb'});
     await expect(page.locator('[data-avatar-variant='+wanted+'][data-avatar-ready=true]')).toBeVisible({timeout:50000});
     assert.equal(base.manual,true);
   }
   if(!remote)await answer(page,{params:''});
   await context.close();
 }
 if(!remote&&!process.env.FAST_START_SKIP_RETRIES){
   for(const failures of [1,2]){
     throttle=false;fail=failures;failed=0;models=[];
     const {context,page}=await setup('iPhone 13','female');
     await answer(page,{wait:false});
     if(failures===1){
       await expect(avatar(page)).toBeVisible({timeout:50000});
       await expect(page.locator('.call-rb-status')).toHaveCount(0);
     }else{
       await expect(page.locator('.call-rb-status')).toBeVisible({timeout:50000});
       await expect(page.locator('.talking-head .call-portrait-fade')).toHaveCSS('opacity','1');
       await expect(avatar(page)).toHaveCount(0);
     }
     assert.equal(failed,failures);
     // PWA registration can cache the chosen avatar after the first frame.
     // That background persistence is not another attempt to render it.
     const drawnAt=await page.evaluate(()=>performance.timeOrigin+
       (performance.getEntriesByName('tykho:avatar-first-frame').at(-1)?.startTime??performance.now()));
     const beforeDraw=models.filter(model=>model.at<drawnAt);
     assert.equal(beforeDraw.length,2,'Unexpected GLB attempts before first frame');
     console.log('Retry scenario:',failures,'failed model response(s),',beforeDraw.length,'attempts before first draw');
     await context.close();
   }
 }
 if(!remote&&!process.env.FAST_START_SKIP_RETRIES){
   throttle=false;fail=0;models=[];
   const {context,page}=await setup('iPhone 13','male',{fresh:true});
   const first=await answer(page,{firstPersona:'male'});
   assert.match(models[0]?.url??'',/marko-rb\.glb\?v=/u);
   assert(!models.some(model=>/mira-rb\.glb/u.test(model.url)));
   console.log('First launch, age confirmation and selected Marko:',JSON.stringify(first));
   await context.close();
 }
 if(!remote)await writeFile(out+'/measurements.json',JSON.stringify(reports,null,2)+'\n');
}finally{
 await browser.close();
 if(!remote)server.close();
}
