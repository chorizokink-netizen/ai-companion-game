import {chromium,devices} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4190/';
const folder=process.env.REVIEW_OUT||'status/review/start';
const browser=await chromium.launch({
 executablePath:process.env.CHROMIUM_BIN||undefined,
 ...(process.env.REVIEW_PROXY?{proxy:{server:process.env.REVIEW_PROXY}}:{}),
 args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
});
const results=[];
await mkdir(folder,{recursive:true});
try{
 for(const profile of ['iPhone 13','iPhone SE'])for(const gender of ['female','male']){
   const context=await browser.newContext({...devices[profile],locale:'uk-UA',ignoreHTTPSErrors:!!process.env.REVIEW_PROXY});
   const cold=await context.newPage();
   const diagnostics=new WeakMap();
   async function prepare(page){
     const errors=[],responses=[];
     diagnostics.set(page,{errors,responses});
     page.on('pageerror',e=>errors.push(String(e)));
     page.on('response',response=>{if(/(\.glb|\/assets\/|\.webp)(\?|$)/.test(response.url()))responses.push({
       path:new URL(response.url()).pathname.split('/').pop(),sw:response.fromServiceWorker(),status:response.status()
     });});
     const cdp=await context.newCDPSession(page);
     await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
     await page.addInitScript(g=>{
       localStorage.setItem('tykho:age','true');
       localStorage.setItem('tykho:avatar',JSON.stringify({gender:g}));
       const painted=new PerformanceObserver(entries=>{
         const entry=entries.getEntries().find(x=>x.identifier==='call-poster');
         if(entry&&!performance.getEntriesByName('tykho:poster-paint').length)
           performance.mark('tykho:poster-paint',{startTime:entry.startTime});
       });
       try{painted.observe({type:'element',buffered:true})}catch{}
     },gender);
   }
   function ready(page){return page.locator('.companion-canvas[data-avatar-ready=true]').waitFor({timeout:20000});}
   async function capture(page){
     const ms=await page.evaluate(()=>Object.fromEntries(
       performance.getEntriesByType('mark').filter(e=>e.name.startsWith('tykho:')).map(e=>[e.name.replace('tykho:',''),Math.round(e.startTime)])
     ));
     return {ms,...diagnostics.get(page)};
   }
   const responseOK=async page=>{const response=await page.goto(url,{waitUntil:'domcontentloaded'});if(!response?.ok())throw Error('HTTP '+response?.status());};
   await prepare(cold);
   await responseOK(cold);
   await ready(cold);
   const coldResult=await capture(cold);
   await cold.waitForFunction(()=>navigator.serviceWorker.controller,undefined,{timeout:25000});
   await cold.close();
   // Second open: no network. A first 3D frame here proves a functional SW
   // cache (shell, module graph, styles, background, and selected GLB).
   await context.setOffline(true);
   const warm=await context.newPage();
   await prepare(warm);
   await responseOK(warm);
   await ready(warm);
   const warmResult=await capture(warm);
   if(!warmResult.responses.some(r=>r.path.endsWith('.glb')&&r.sw))throw Error('No cached GLB');
   results.push({profile,gender,cold:coldResult,warm:warmResult});
   await writeFile(folder+'/results.json',JSON.stringify({url,results},null,2)+'\n');
   await context.close();
 }
 for(const gender of process.env.REVIEW_TIMINGS_ONLY?[]:['female','male']){
   const c=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844},locale:'uk-UA',serviceWorkers:'block',ignoreHTTPSErrors:!!process.env.REVIEW_PROXY});
   const page=await c.newPage();
   await page.addInitScript(g=>{localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:avatar',JSON.stringify({gender:g}));},gender);
   let release;
   const paused=new Promise(r=>{release=r});
   await page.route(/\/avatars\/.*\.glb/,async route=>{await paused;await route.continue()});
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const poster=page.locator('.call-portrait-fade');
   await poster.waitFor();
   await poster.evaluate(img=>img.decode());
   const cast=gender==='male'?'marko':'mira';
   await page.screenshot({path:folder+'/'+cast+'-poster.jpg',scale:'css',quality:90});
   // Freeze the actual CSS transition at its midpoint for evidence, then
   // release it; timing measurements above do not use this interception.
   await page.evaluate(()=>{
     document.addEventListener('transitionrun',e=>{
       if(e.propertyName!=='opacity'||!e.target.matches('.call-portrait-fade'))return;
       for(const anim of e.target.getAnimations()){anim.pause();anim.currentTime=anim.effect.getTiming().duration*.5;}
     },{capture:true});
   });
   release();
   await page.locator('.companion-canvas[data-avatar-ready=true]').waitFor();
   await page.waitForFunction(()=>document.querySelector('.call-portrait-fade')?.getAnimations().some(a=>a.playState==='paused'));
   await page.screenshot({path:folder+'/'+cast+'-transition.jpg',scale:'css',quality:90});
   await poster.evaluate(img=>img.getAnimations().forEach(a=>a.finish()));
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.call-portrait-fade')).opacity==='0');
   await page.screenshot({path:folder+'/'+cast+'-3d.jpg',scale:'css',quality:90});
   await c.close();
 }
}finally{await browser.close()}
const run={url,engine:'Chromium 140 mobile profiles, CDP CPU ×4, warm with network disabled; no physical iPhone',results};
await writeFile(folder+'/results.json',JSON.stringify(run,null,2)+'\n');
console.log(JSON.stringify(run,null,2));
if(results.some(r=>r.cold.errors.length||r.warm.errors.length||!Number.isFinite(r.cold.ms['avatar-first-frame'])||!Number.isFinite(r.warm.ms['avatar-first-frame'])||r.cold.ms['avatar-first-frame']>3000||r.warm.ms['avatar-first-frame']>1200))process.exitCode=1;
