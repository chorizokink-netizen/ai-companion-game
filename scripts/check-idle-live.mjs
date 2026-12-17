/** Compare the same visible call on WebKit, and capture live gesture frames. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {devices,webkit,chromium,expect} from '@playwright/test';

const candidate=process.env.REVIEW_URL||'http://127.0.0.1:4197/ai-companion-game/';
const baseline=process.env.BASELINE_URL;
const out=process.env.REVIEW_OUTPUT||'status/review/idle-live';
const captures=process.argv.includes('--captures');
const sampleMs=Number(process.env.SAMPLE_MS??9000);
await mkdir(out,{recursive:true});
const browser=await (process.env.REVIEW_ENGINE==='chromium'?chromium:webkit).launch(process.env.REVIEW_ENGINE==='chromium'?{
 args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
}:{});
const results=[];
async function open(site,profile,gender,shot){
 const page=await browser.newPage({...devices[profile],...(shot?{viewport:{width:390,height:844},deviceScaleFactor:3}:{}),
   locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block',reducedMotion:'no-preference'});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 await page.clock.setFixedTime(new Date('2026-12-16T19:00:00Z'));
 await page.addInitScript(gender=>{
   localStorage.setItem('tykho:age','true');
   localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
   window.__portraitProfileSettings={idleProbe:true};
   class Recognition{start(){this.onstart?.()} stop(){this.onend?.()} abort(){this.onend?.()}}
   window.SpeechRecognition=window.webkitSpeechRecognition=Recognition;
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
   let timer;
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
     resume(){},getVoices(){return [{lang:'uk-UA'}]},cancel(){clearTimeout(timer)},
     speak(u){if(u.volume===0)return;u.onstart?.();timer=setTimeout(()=>u.onend?.(),550)}
   }});
 },gender);
 await page.goto(site,{waitUntil:'domcontentloaded'});
 const canvas=page.locator('[data-avatar-ready="true"] canvas');
 await expect(canvas).toBeVisible({timeout:45000});
 return {page,canvas,errors};
}
try{
 if(captures){
   for(const [gender,cast] of [['female','mira'],['male','marko']]){
     // Fresh call per state so the release cooldown is never bypassed.
     for(const [shot,action,minT] of [['listening','listen-cheek',2.2],['drinking','sip-cup',2.4],['laughing','soft-laugh',1.45]]){
       const {page,errors}=await open(candidate,'iPhone 13',gender,true);
       try{
         await page.waitForTimeout(2200);
         const menu=page.getByRole('button',{name:'Керування дзвінком',exact:true});
         const button=name=>page.getByRole('button',{name,exact:true});
         if(shot==='listening'){
           if(!await button('Увімкнути мікрофон').isVisible())await menu.tap();
           await button('Увімкнути мікрофон').tap();
    if(await page.getByRole('dialog',{name:'Мікрофон для розмови'}).isVisible())await page.getByRole('button',{name:'Дозволити мікрофон',exact:true}).tap();
           await expect(page.locator('main')).toHaveAttribute('data-call-phase','listening');
         }else if(shot==='laughing'){
           const input=page.getByRole('textbox',{name:'Повідомлення під час дзвінка'});
           if(!await button('Написати повідомлення').isVisible())await menu.tap();
           await button('Написати повідомлення').tap();
           await input.fill('Ха-ха, це було смішно!');
           await button('Надіслати повідомлення').tap();
         }
         const probe=await page.waitForFunction(({action,minT})=>{
           const node=document.querySelector('.talking-head-canvas');
           const pose=node?.__idleFrame;
           return node?.dataset.idleAction===action&&pose?.time>=minT&&
             document.querySelector('main')?.dataset.callPhase!=='speaking'&&
             (action!=='sip-cup'||pose.cup)?pose:null;
         },{action,minT},{timeout:52000});
         const pose=await probe.jsonValue();
         await page.screenshot({path:out+'/'+cast+'-'+shot+'.png',scale:'css',animations:'disabled'});
         assert.deepEqual(errors,[]);
         results.push({cast,shot,action:pose.id,cup:pose.cup});
         console.log(results.at(-1));
       }finally{await page.close();}
     }
   }
 }else{
   assert(baseline,'Set BASELINE_URL to a build of the previous release');
   for(const profile of ['iPhone 13','iPhone SE'])for(const gender of ['female','male']){
     for(const [version,site] of [['baseline',baseline],['candidate',candidate]]){
       const {page,canvas,errors}=await open(site,profile,gender,false);
       try{
         await page.waitForTimeout(5000);
         const sample=await canvas.evaluate(async(el,ms)=>{
           const started=performance.now(),frames=el.__callRenderedFrames;
           if(!frames)throw Error('Missing draw counter');
           const poses=new Set();
           await new Promise(resolve=>{
             const tick=()=>{
               const id=document.querySelector('.talking-head-canvas')?.dataset.idleAction;
               if(id)poses.add(id);
               if(performance.now()-started>=ms)resolve();else requestAnimationFrame(tick);
             };
             requestAnimationFrame(tick);
           });
           if(!el.isConnected||document.hidden)throw Error('Canvas lost during sample');
           return {fps:+((el.__callRenderedFrames-frames)*1000/(performance.now()-started)).toFixed(2),
             dpr:el.__callRenderMetrics.dpr,poses:[...poses]};
         },sampleMs);
         assert.deepEqual(errors,[]);
         results.push({profile,gender,version,...sample});console.log(results.at(-1));
       }finally{await page.close();}
     }
   }
 }
 await writeFile(out+'/'+(captures?'capture.json':'fps.json'),JSON.stringify({
  engine:process.env.REVIEW_ENGINE||'webkit',physicalDevice:false,results},null,2)+'\n');
}finally{await browser.close();}
