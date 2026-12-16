/** Browser smoke test of the actual production build, served on its project path. */
import assert from 'node:assert/strict';
import {chromium,devices,expect,webkit} from '@playwright/test';

const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const useWebKit=process.env.REVIEW_ENGINE==='webkit';
const browser=useWebKit?await webkit.launch():await chromium.launch({args:[
 '--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
]});
const evidence={engine:useWebKit?'WebKit':'Chromium',startup:[]};
try{
 for(const [width,height,deviceScaleFactor,expected] of [
  [390,844,3,'iphone-13.png'],[375,667,2,'iphone-se.png'],[320,568,2,'iphone-se-1.png'],
 ]){
   const page=await browser.newPage({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
     deviceScaleFactor,locale:'uk-UA',serviceWorkers:'block'});
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const info=await page.evaluate(()=>({
     icon:new URL(document.querySelector('link[rel="apple-touch-icon"]').href).pathname,
     matching:[...document.querySelectorAll('link[rel="apple-touch-startup-image"]')]
       .filter(link=>matchMedia(link.media).matches).map(link=>link.href),
   }));
   assert(info.icon.endsWith('/apple-touch-icon.png'));
   assert.equal(info.matching.length,1);
   assert(new URL(info.matching[0]).pathname.endsWith('/splash/'+expected));
   const response=await page.request.get(info.matching[0]);
   assert(response.ok()&&response.headers()['content-type']==='image/png');
   evidence.startup.push({screen:[width,height,deviceScaleFactor],image:expected});
   await page.close();
 }
 const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 const errors=[],requestedPosters=new Set();
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('request',request=>{if(new URL(request.url()).pathname.includes('/posters/'))requestedPosters.add(request.url())});
 await page.clock.setFixedTime(new Date('2026-12-16T19:00:00Z'));
 await page.addInitScript(()=>{
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar','{"gender":"female"}');
   localStorage.setItem('tykho:call-top:female','sweater');
   localStorage.setItem('tykho:call-hair:female','low-ponytail');
 });
 let release,holdStarted=false;
 const held=new Promise(resolve=>{release=resolve});
 await page.route(/\/avatars\/mira-hair-low-ponytail\.glb\?v=/,async route=>{
   holdStarted=true;await held;await route.continue();
 },{times:1});
 try{
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const hero=page.locator('.talking-head .call-portrait-fade');
   await expect(hero).toHaveAttribute('data-poster-visible','true',{timeout:45000});
   await expect(hero).toHaveAttribute('src',/\/posters\/mira-sweater-low-ponytail\.webp\?v=[a-f0-9]{12}$/);
   await hero.evaluate(img=>img.decode());
   await expect.poll(()=>holdStarted,{timeout:45000}).toBe(true);
   assert.deepEqual(await page.evaluate(()=>performance.getEntriesByName('tykho:avatar-first-frame').length),0);
 }finally{release()}
 const scene=page.locator('[data-call-top=sweater][data-call-hair=low-ponytail][data-avatar-ready=true]');
 await expect(scene.locator('canvas')).toBeVisible({timeout:45000});
 await expect(scene.locator('.call-portrait-fade')).toHaveCSS('opacity','0');
 assert.equal(requestedPosters.size,1);
 assert.deepEqual(errors,[]);
 evidence.selectedPosterOnly=true;
 evidence.firstFrameHeldUntilSavedLook=true;
 evidence.pageErrors=errors;
 console.log(JSON.stringify(evidence,null,2));
}finally{await browser.close()}
