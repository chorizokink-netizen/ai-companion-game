import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';
import {stubLocalPiper} from './stub-local-piper.mjs';

const remote=process.env.CALL_TURNS_URL;
const site=remote??'http://127.0.0.1:4197/ai-companion-game/';
const out=process.env.CALL_TURNS_OUT??'status/review/turns';
const server=remote?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4197',REVIEW_DIST:'dist-call'},stdio:['ignore','inherit','inherit','ipc'],
});
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(site).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local call review unavailable');
   await delay(120);
 }
 await mkdir(out,{recursive:true});
 browser=await webkit.launch();
 const page=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:844},locale:'uk-UA',timezoneId:'UTC',serviceWorkers:'block'});
 await stubLocalPiper(page,site);
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{
   Date.prototype.getHours=()=>12;
   const fixture=window.turnReview={starts:[],cuts:[],deny:false,captures:0,cursor:0,ends:[]};
   class Recognition{
     constructor(){fixture.mic=this;this.results=[]}
     start(){
       fixture.captures++;
       if(fixture.deny)this.onerror?.({error:'not-allowed'});else this.onstart?.();
     }
     abort(){}
     startSpeech(){this.onspeechstart?.()}
     endSpeech(){fixture.endedAt=performance.now();this.onspeechend?.()}
     result(text,isFinal){
       const entry=Object.assign([{transcript:text}],{isFinal});
       this.results[fixture.cursor]=entry;
       this.onresult?.({resultIndex:fixture.cursor,results:this.results});
       if(isFinal)fixture.cursor++;
     }
   }
   Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:Recognition});
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {constructor(text){this.text=text}}});
   let active,timer;
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
     resume(){},getVoices(){return [{lang:'uk-UA'}]},
     cancel(){if(active){fixture.cuts.push(performance.now());active=null}clearTimeout(timer)},
     speak(utterance){
       if(utterance.volume===0)return;
       active=utterance;fixture.starts.push({text:utterance.text,at:performance.now()});utterance.onstart?.();
       timer=setTimeout(()=>{if(active===utterance){active=null;utterance.onend?.()}},3500);
     },
   }});
 });
 const b=name=>page.getByRole('button',{name,exact:true});
 const surface=b('Керування дзвінком'), show=async(name)=>{if(!await b(name).isVisible())await surface.tap()};
 const active=page.locator('main[data-call-screen=active]');
 const dialog=page.getByRole('dialog',{name:'Мікрофон для розмови'});
 const shot=async(name)=>{if(!process.env.CALL_TURNS_NO_SHOTS)await page.screenshot({path:out+'/'+name+'.jpg',type:'jpeg',quality:90,scale:'css'})};
 await page.goto(new URL('?video=0',site).href,{waitUntil:'domcontentloaded'});
 await b('Мені є 18').tap();await b('Міра').tap();
 await expect(active).toHaveAttribute('data-call-connection','unset');
 await expect(active.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:35000});
 await show('Увімкнути мікрофон');await b('Увімкнути мікрофон').tap();
 await expect(dialog).toBeVisible();
 expect(await page.evaluate(()=>turnReview.captures)).toBe(0);
 await shot('01-microphone');
 await b('Дозволити мікрофон').tap();
 await expect(dialog).not.toBeVisible();
 await expect(b('Вимкнути мікрофон')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>turnReview.starts.length)).toBeGreaterThan(0);
 const waitScript=()=>page.evaluate(async()=>{
   const f=turnReview, mic=f.mic, wait=ms=>new Promise(r=>setTimeout(r,ms));
   const previous=f.starts.length;
   f.bargeAt=performance.now();mic.startSpeech();
   f.cutMs=f.cuts.at(-1)-f.bargeAt;
   mic.result('Я планую',false);
   await wait(130);mic.endSpeech();mic.result('Я планую',true);
   await wait(450);f.pauseMs=performance.now()-f.endedAt;mic.startSpeech();
   await wait(260);
   f.separateReply=f.starts.length!==previous;
   mic.result('завтра піти в кіно.',false);
   mic.endSpeech();await wait(35);mic.result('завтра піти в кіно.',true);
   return previous;
 });
 const prior=await waitScript();
 await expect(active.locator('[data-human-caption]')).toHaveText('Я планую завтра піти в кіно.');
 await expect.poll(()=>page.evaluate(()=>turnReview.starts.length)).toBe(prior+1);
 const results=await page.evaluate(()=>{
   const {cutMs,pauseMs,separateReply,starts,endedAt}=turnReview;
   return {cutMs,pauseMs,separateReply,replyMs:starts.at(-1).at-endedAt};
 });
 expect(results.cutMs).toBeGreaterThanOrEqual(0);
 expect(results.cutMs).toBeLessThanOrEqual(300);
 expect(results.replyMs).toBeGreaterThanOrEqual(400);
 expect(results.replyMs).toBeLessThanOrEqual(800);
 expect(results.pauseMs).toBeGreaterThanOrEqual(400);
 expect(results.separateReply).toBe(false);
 await expect(active.locator('.video-call-note')).toHaveCount(0);
 await expect(active.locator('#clean-call-controls')).toHaveCount(0,{timeout:5000});
 await shot('02-clean-call');
 await show('Вимкнути мікрофон');await b('Вимкнути мікрофон').tap();
 await page.evaluate(()=>{turnReview.deny=true});
 await b('Увімкнути мікрофон').tap();
 await expect(dialog).toContainText('Параметри вебсайту');
 await shot('03-microphone-denied');
 await b('Продовжити текстом').tap();
 await expect(dialog).not.toBeVisible();
 await expect(page.getByRole('textbox',{name:'Повідомлення під час дзвінка'})).toBeVisible();
 await expect(active.locator('.video-call-note')).toHaveCount(0);
 expect(errors).toEqual([]);
 const proof={profile:'Playwright WebKit iPhone 13',mock:'SpeechRecognition events and speechSynthesis callbacks; not Siri/audio latency',viewport:page.viewportSize(),...results,permission:'intro before start; denied → Safari instructions; text fallback',errors};
 console.log(JSON.stringify(proof));
 if(!remote)await writeFile(out+'/timings.json',JSON.stringify(proof,null,2)+'\n');
}finally{await browser?.close();server?.kill()}
