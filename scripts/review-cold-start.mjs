import {devices,webkit,expect} from '@playwright/test';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const samples=Number(process.env.REVIEW_SAMPLES||3),limit=Number(process.env.REVIEW_COLD_MAX_MS||3000);
const profiles=process.env.REVIEW_DEVICE?[process.env.REVIEW_DEVICE]:['iPhone 13','iPhone SE'];
if(!Number.isInteger(samples)||samples<1||!Number.isFinite(limit)||limit<0)throw Error('Invalid measurement parameters');
const browser=await webkit.launch(),results=[];
try{
 for(const profile of profiles)for(let i=0;i<samples;i++){
   const context=await browser.newContext({...devices[profile],locale:'uk-UA',serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.addInitScript(()=>{
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender:'female'}));
     new MutationObserver((_,observer)=>{
       if(document.querySelector('.companion-canvas[data-avatar-ready=true] canvas')){
         observer.disconnect();
         requestAnimationFrame(()=>requestAnimationFrame(()=>{
           window.firstAvatarFrame=Math.round(performance.now());
         }));
       }
     }).observe(document,{subtree:true,attributes:true,childList:true});
   });
   expect((await page.goto(url,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
   await expect(page.locator('main[data-call-screen=active]')).toBeVisible({timeout:Math.max(3000,limit)});
   await page.waitForFunction(()=>window.firstAvatarFrame,{},{timeout:20000});
   const ms=await page.evaluate(()=>window.firstAvatarFrame);
   expect(errors).toEqual([]);
   results.push({profile,ms});await context.close();
 }
}finally{await browser.close()}
console.log(JSON.stringify({url,browser:'Playwright WebKit profile emulation',results,physicalIPhoneVerified:false},null,2));
if(limit&&results.some(x=>x.ms>limit)){console.error('Cold first 3D avatar frame exceeded '+limit+' ms');process.exitCode=1}
