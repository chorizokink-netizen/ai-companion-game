import {chromium,devices} from '@playwright/test';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4190/ai-companion-game/';
const browser=await chromium.launch({
 executablePath:process.env.CHROMIUM_BIN||undefined,
 args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
});
const results=[];
try{
 for(const profile of ['iPhone 13','iPhone SE'])for(const gender of ['female','male']){
   const context=await browser.newContext({...devices[profile],serviceWorkers:'block',locale:'uk-UA'});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   const cdp=await context.newCDPSession(page);
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
   await page.addInitScript(g=>{
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender:g}));
   },gender);
   const response=await page.goto(url,{waitUntil:'domcontentloaded'});
   if(!response?.ok())throw Error('Pages HTTP '+response?.status());
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:avatar-first-frame').length,undefined,{timeout:20000});
   const info=await page.evaluate(()=>{
     const plan=JSON.parse(document.getElementById('boot-plan').textContent);
     return {avatarMs:Math.round(performance.getEntriesByName('tykho:avatar-first-frame')[0].startTime),models:plan.callModels,url:location.href};
   });
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:wave-hand-visible').length,undefined,{timeout:10000});
   await page.evaluate(()=>{const el=document.querySelector('.video-call-surface');el.setPointerCapture=()=>{};for(let i=0;i<3;i++)for(const type of ['pointerdown','pointerup'])el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:i+1,isPrimary:true,clientX:22,clientY:28}));});
   await page.locator('[data-call-diagnostics]').waitFor({state:'visible',timeout:4000});
   results.push({profile,gender,...info,diag:await page.locator('[data-call-diagnostics]').textContent(),errors});
   await context.close();
 }
}finally{await browser.close()}
console.log(JSON.stringify({emulation:'Chromium mobile CDP, 4x CPU, cold browser cache, physical iPhone not tested',results},null,2));
if(results.some(r=>r.avatarMs>4000||r.errors.length))process.exitCode=1;
