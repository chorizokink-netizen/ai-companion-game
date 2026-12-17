import assert from 'node:assert/strict';
import {chromium,webkit,devices,expect} from '@playwright/test';

const origin=process.env.REVIEW_URL||'http://127.0.0.1:4173/ai-companion-game/';
const bin=process.env.CHROMIUM_BIN;
const browser=bin?await chromium.launch({executablePath:bin,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}):await webkit.launch();
const result=[];
try{
 for(const [gender,cast,hour] of [['female','mira',12],['male','marko',23]]){
   const page=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
   const errors=[],models=[];
   page.on('pageerror',err=>errors.push(String(err)));
   page.on('request',req=>{const p=new URL(req.url()).pathname;if(/\/avatars\/(mira|marko)(-rb)?\.glb$/.test(p))models.push(p)});
   await page.route(/\/avatars\/(mira|marko)-rb\.glb(?:\?|$)/,async route=>{
     // Keep the correct startup portrait visible during a cold model request.
     await new Promise(resolve=>setTimeout(resolve,1400));await route.continue();
   });
   await page.addInitScript(hour=>{
     Date.prototype.getHours=()=>hour;
     window.__portraitProfileSettings={idleProbe:true,fixed:true,ratio:.70};
     window.fixtureVoices=[];
     window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
     let ticket=0;
     Object.defineProperty(window,'speechSynthesis',{value:{
       getVoices:()=>[],resume(){},cancel(){ticket++;},
       speak(utterance){
         if(utterance.volume===0)return;
         const id=++ticket;
         const entry={text:utterance.text,queued:performance.now()};
         window.fixtureVoices.push(entry);
         setTimeout(()=>{if(id===ticket){entry.start=performance.now();utterance.onstart?.()}},180);
         setTimeout(()=>{if(id===ticket){entry.end=performance.now();utterance.onend?.()}},1330);
       }
     }});
     window.idleAudit=[];
     let previous;
     function trace(){
       const probe=document.querySelector('[data-avatar-ready="true"] canvas')?.__callIdleGuard;
       if(probe&&probe!==previous){window.idleAudit.push(probe);previous=probe;}
       requestAnimationFrame(trace);
     }
     requestAnimationFrame(trace);
   },hour);
   await page.goto(origin);
   const button=name=>page.getByRole('button',{name,exact:true});
   const surface=button('Керування дзвінком');
   await button('Мені є 18').tap();
   await page.locator('[data-persona="'+gender+'"]').tap();
   const started=await page.evaluate(()=>performance.now());
   await expect(page.locator('.call-portrait:visible').first()).toHaveAttribute('src',new RegExp('/posters/rocketbox/'+cast+'-'));
   await expect(page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas')).toBeVisible({timeout:45000});
   assert.deepEqual(models.map(p=>p.split('/').at(-1)),[cast+'-rb.glb']);
   // Delay the first tap until the mug is up. This replays the previously
   // silent greeting after 20 seconds and must interrupt the sip immediately.
   await page.waitForFunction(()=>window.idleAudit.at(-1)?.cup===true,{},{timeout:65000});
   await surface.tap();
   await page.waitForFunction(()=>window.fixtureVoices.some(x=>x.end),{},{timeout:9000});
   const evidence=await page.evaluate(start=>{
     const frames=window.idleAudit;
     const voice=window.fixtureVoices.find(v=>v.end);
     return {firstCup:frames.find(f=>f.cup)?.now-start,
       earlyCup:frames.some(f=>f.now-start<19_750&&f.cup),
       speakCup:frames.some(f=>f.cup&&(f.greeting||f.speaking||f.now>=voice.start&&f.now<=voice.end)),
       voicedGreeting:voice.text,frames:frames.length};
   },started);
   assert.equal(evidence.earlyCup,false);
   assert.equal(evidence.speakCup,false,JSON.stringify(evidence));
   assert(evidence.firstCup>=19750);
   assert.match(evidence.voicedGreeting,/привіт|вечір|ніч|тих|пізно|не спиться/iu);
   if(!await button('Завершити дзвінок').isVisible())await surface.tap();
   await expect(page.getByRole('button',{name:'Кімната',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:/^(Одяг|Зачіска|Зачіски)$/u})).toHaveCount(0);
   await button('Завершити дзвінок').tap();
   await expect(page.locator('main[data-call-screen=ended]')).toBeVisible();
   const redial=button('Подзвонити знову');
   await redial.tap();
   await expect(page.locator("main[data-call-screen=active]")).toBeVisible({timeout:8000});
   await expect(page.locator('[data-avatar-variant="rb"][data-avatar-ready="true"] canvas')).toBeVisible({timeout:45000});
   const newStart=await page.evaluate(()=>performance.now());
   await page.waitForTimeout(3000);
   assert.equal(await page.evaluate(t=>window.idleAudit.some(f=>f.now>=t&&f.cup),newStart),false);
   assert.deepEqual(errors,[]);
   result.push({cast,hour,model:models[0],...evidence});
   console.log(JSON.stringify(result.at(-1)));
   await page.close();
 }
 // Explicit old selector retains both wardrobe controls and legacy rig.
 const old=await browser.newPage({...devices['iPhone 13'],locale:'uk-UA',serviceWorkers:'block'});
 await old.goto(new URL('?avatar=old',origin).href);
 await old.getByRole('button',{name:'Мені є 18',exact:true}).tap();
 await old.locator('[data-persona="female"]').tap();
 await expect(old.locator('[data-avatar-variant="standard"][data-avatar-ready="true"] canvas')).toBeVisible({timeout:45000});
 await old.getByRole('button',{name:'Керування дзвінком',exact:true}).tap();
 await expect(old.getByRole('button',{name:'Одяг',exact:true})).toBeVisible();
 await expect(old.getByRole('button',{name:/^Зачіск/u})).toBeVisible();
 await old.close();
}finally{await browser.close()}
