import {devices,webkit,expect} from '@playwright/test';
import {MARKO_ENABLED,getEnabledCompanionSex} from '../shared/companions.mjs';
const url=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const samples=Number(process.env.REVIEW_SAMPLES||3),limit=Number(process.env.REVIEW_COLD_MAX_MS||3000);
const profiles=process.env.REVIEW_DEVICE?[process.env.REVIEW_DEVICE]:['iPhone 13','iPhone SE'];
if(!Number.isInteger(samples)||samples<1||!Number.isFinite(limit)||limit<0)throw Error('Invalid measurement parameters');
// Include the returning legacy male choice even when it must render Mira.
const genders=process.env.REVIEW_GENDER?[process.env.REVIEW_GENDER]:['female','male'];
const browser=await webkit.launch(),results=[];
try{
 for(const profile of profiles)for(const gender of genders)for(let i=0;i<samples;i++){
   const context=await browser.newContext({...devices[profile],locale:'uk-UA',serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];
   const avatars=[];
   page.on('request',req=>{
     const path=new URL(req.url()).pathname;
     if(/\/avatars\/(?:mira|marko)-rb\.glb$/u.test(path))avatars.push(path);
   });
   page.on('pageerror',e=>errors.push(String(e)));
   await page.addInitScript(gender=>{
     localStorage.setItem('tykho:age','true');
     localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
     let launched=false,avatar=false;
     new MutationObserver((_,observer)=>{
       const call=document.querySelector('main[data-call-screen=active]');
       if(!launched&&call?.querySelector('.video-call-surface')&&call.querySelector('.video-call-caption p')?.textContent){
         launched=true;
         requestAnimationFrame(()=>requestAnimationFrame(()=>{window.firstUsableCall=Math.round(performance.now())}));
       }
       if(!avatar&&document.querySelector('.companion-canvas[data-avatar-ready=true] canvas')){
         avatar=true;
         requestAnimationFrame(()=>requestAnimationFrame(()=>{window.firstAvatarFrame=Math.round(performance.now())}));
       }
       if(launched&&avatar)observer.disconnect();
     }).observe(document,{subtree:true,attributes:true,childList:true});
   },gender);
   expect((await page.goto(new URL("?video=0",url).href,{waitUntil:'domcontentloaded'}))?.ok()).toBe(true);
   await expect(page.locator('main[data-call-screen=active]')).toBeVisible({timeout:Math.max(3000,limit)});
   await page.waitForFunction(()=>window.firstAvatarFrame,{},{timeout:20000});
   const [callMs,avatarMs]=await page.evaluate(()=>[window.firstUsableCall,window.firstAvatarFrame]);
   expect(Number.isFinite(callMs)&&Number.isFinite(avatarMs)).toBe(true);
   expect(errors).toEqual([]);
   const cast=getEnabledCompanionSex(gender)==='male'?'marko':'mira';
   if(!MARKO_ENABLED)expect(avatars).not.toContainEqual(expect.stringMatching(/\/marko-rb\.glb$/u));
   expect(avatars).toContainEqual(expect.stringMatching(new RegExp('/'+cast+'-rb\\.glb$','u')));
   results.push({profile,gender,cast,callMs,avatarMs});await context.close();
 }
}finally{await browser.close()}
console.log(JSON.stringify({url,browser:'Playwright WebKit profile emulation',results,physicalIPhoneVerified:false},null,2));
if(limit&&results.some(x=>x.callMs>limit)){console.error('Usable video call and greeting exceeded '+limit+' ms');process.exitCode=1}
const avatarGuard=Number(process.env.REVIEW_COLD_AVATAR_GUARD_MS||6000);
if(avatarGuard&&results.some(x=>x.avatarMs>avatarGuard)){console.error('Full 3D avatar startup regressed beyond '+avatarGuard+' ms');process.exitCode=1}
