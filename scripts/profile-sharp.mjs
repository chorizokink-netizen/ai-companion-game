import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,webkit} from '@playwright/test';

const url=process.env.PROFILE_URL||'http://127.0.0.1:4197/ai-companion-game/';
const server=process.env.PROFILE_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4197',REVIEW_DIST:process.env.PROFILE_DIST||'dist-bands'},stdio:'inherit',
});
const output=process.env.PROFILE_OUT||'status/perf-sharp.json';
const cases={
 original:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:true,hairBlend:true},
 noFXAA:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:true,hairBlend:true,aa:false},
 noRoom:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:true,hairBlend:true,hideRoom:true},
 noMorph:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:false,morphPositions:false,hairBlend:true},
 hairClip:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:true},
 hairOff:{split:false,sync:true,ratio:1.5,fixed:true,vertexLight:false,morphNormals:true,hairBlend:true,hideHair:true},
 bands15:{ratio:1.5,sync:true,fixed:true},
 bands125:{ratio:1.25,sync:true,fixed:true},
 splitLive:{},

};
const subset=(process.env.PROFILE_CASES??Object.keys(cases).join(',')).split(',');
const profiles=(process.env.PROFILE_DEVICES||'iPhone 13').split(',');
const avatars=(process.env.PROFILE_AVATARS||'Міра').split(',');
const report=[];
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(url).then(r=>r.ok,()=>false))break;
   if(i>=70||server.exitCode!==null)throw Error('Profile preview unavailable');
   await delay(150);
 }
 browser=await webkit.launch();
 for(const device of profiles)for(const cast of avatars)for(const name of subset){
  const settings=cases[name];
  if(!settings)throw Error('Unknown profiling case: '+name);
  const page=await browser.newPage({...devices[device],locale:'uk-UA',serviceWorkers:'block'});
  try{
   await page.addInitScript(settings=>{window.__portraitProfileSettings=settings},settings);
   await page.goto(url);
   await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
   await page.getByRole('button',{name:cast,exact:true}).tap();
   const canvas=page.locator('[data-avatar-ready=true] canvas');
   await canvas.waitFor({timeout:45000});
   await page.waitForFunction(()=>document.querySelector('[data-avatar-ready=true] canvas')?.__callHeadFramed,undefined,{timeout:45000});
   const sample=await canvas.evaluate(async(el,ms)=>{
     const node=document.querySelector('.video-call-surface');
     node.setPointerCapture=()=>{};
     const emit=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:6,clientX:x,clientY:180}));
     emit('pointerdown',180);
     const since=performance.now(), first=el.__callRenderedFrames,tiers=new Set;
     const duration=await new Promise(resolve=>{
       const step=now=>{
         tiers.add((el.__portraitBands?.upper[0]??el.width)/el.clientWidth);
         emit('pointermove',180+130*Math.sin((now-since)/310));
         now-since>ms?resolve(now-since):requestAnimationFrame(step);
       };
       requestAnimationFrame(step);
     });
     emit('pointercancel',180);
     return {fps:+(1000*(el.__callRenderedFrames-first)/duration).toFixed(2),ratios:[...tiers],bands:el.__portraitBands,
       timings:el.__portraitReadProfile?.()??null,devicePixelRatio:window.devicePixelRatio};
   },settings.sync?2400:6000);
   report.push({device,cast,name,settings,...sample});console.log(JSON.stringify(report.at(-1)));
   await writeFile(output,JSON.stringify({engine:'Playwright WebKit (Linux software)',physicalIPhoneVerified:false,report},null,2)+'\n');
  }catch(error){
   report.push({device,cast,name,error:String(error)});
   await writeFile(output,JSON.stringify({engine:'Playwright WebKit (Linux software)',physicalIPhoneVerified:false,report},null,2)+'\n');
  }finally{await page.close()}
 }
}finally{await browser?.close();server?.kill()}
