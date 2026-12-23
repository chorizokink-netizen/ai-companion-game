import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {devices,expect,webkit} from '@playwright/test';
import {MARKO_ENABLED} from '../shared/companions.mjs';

const site=process.env.CALL_ACK_URL??'http://127.0.0.1:4218/ai-companion-game/';
const server=process.env.CALL_ACK_URL?null:spawn(process.execPath,['scripts/review-server.mjs'],{
 env:{...process.env,REVIEW_PORT:'4218',REVIEW_DIST:'dist-call'},stdio:['ignore','inherit','inherit','ipc'],
});
const results=[];
let browser;
try{
 if(server)for(let i=0;;i++){
   if(await fetch(site).then(r=>r.ok,()=>false))break;
   if(i>75||server.exitCode!==null)throw Error('Local call review unavailable');
   await delay(120);
 }
 browser=await webkit.launch();
 for(const [name,cast] of [['Міра','female'],...(MARKO_ENABLED?[['Марко','male']]:[])]){
   // This suite requires real local Piper; iPhone WebKit uses system speech.
   const page=await browser.newPage({...devices['Desktop Safari'],viewport:{width:390,height:844},locale:'uk-UA',timezoneId:'UTC'});
   const errors=[],waves=new Set();
   page.on('pageerror',error=>errors.push(String(error)));
   page.on('response',response=>{if(/\/voice\/ack-.*\.wav$/.test(response.url())&&response.ok())waves.add(response.url())});
   await page.addInitScript(()=>{
     Date.prototype.getHours=()=>12;
     const fixture=window.ackReview={sources:[],synthesis:[],ends:[],mic:null,fragmentCount:0};
     class Recognition{
       constructor(){fixture.mic=this;this.results=[]}
       start(){this.onstart?.()}
       abort(){}
       begin(){this.onspeechstart?.()}
       end(){
         const at=performance.now();
         fixture.ends.push(at);
         this.onspeechend?.();
       }
       final(text){
         const result=[{transcript:text}];result.isFinal=true;
         this.results.push(result);
         this.onresult?.({resultIndex:this.results.length-1,results:this.results});
       }
     }
     Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:Recognition});
     const starts=AudioBufferSourceNode.prototype.start,stops=AudioBufferSourceNode.prototype.stop;
     const records=new WeakMap();
     AudioBufferSourceNode.prototype.start=function(when,...args){
       const buffer=this.buffer, rate=this.playbackRate.value;
       if(buffer&&rate>0){
         const pcm=buffer.getChannelData(0),block=Math.round(buffer.sampleRate*.005);
         let first=-1;
         for(let pos=0;pos+block<=pcm.length;pos+=block){
           let energy=0;
           for(let i=pos;i<pos+block;i++)energy+=pcm[i]**2;
           if(Math.sqrt(energy/block)>.015){first=pos;break}
         }
         const context=this.context, at=performance.now(), now=context.currentTime;
         const startDelay=Math.max(0,(when??0)-now)*1000;
         const record={at,firstMs:first<0?null:at+startDelay+1000*first/buffer.sampleRate/rate,
           tail:at+startDelay+buffer.duration/rate*1000,length:buffer.duration*1000,stopped:null,ticked:false};
         records.set(this,record);
         fixture.sources.push(record);
         setTimeout(()=>{record.ticked=context.currentTime>now},60);
       }
       return Reflect.apply(starts,this,[when,...args]);
     };
     AudioBufferSourceNode.prototype.stop=function(...args){
       const record=records.get(this);
       if(record&&record.stopped===null)record.stopped=performance.now();
       return Reflect.apply(stops,this,args);
     };
     new PerformanceObserver(list=>{
       if(!fixture.cutNext)return;
       const ack=list.getEntries().find(entry=>entry.name==='tykho:call-ack-start');
       if(!ack)return;
       const clip=fixture.sources.find(x=>ack.startTime-x.at>=-.1&&ack.startTime-x.at<12);
       const at=performance.now();
       fixture.mic.begin();
       fixture.cut=clip?.stopped==null?null:clip.stopped-at;
       fixture.cutNext=false;
     }).observe({entryTypes:['mark']});
     const post=Worker.prototype.postMessage;
     Worker.prototype.postMessage=function(data,...args){
       if(data?.type==='synthesize')fixture.synthesis.push({at:performance.now(),text:data.text});
       return Reflect.apply(post,this,[data,...args]);
     };
   });
   const b=name=>page.getByRole('button',{name,exact:true});
   const surface=b('Керування дзвінком');
   const active=page.locator('main[data-call-screen=active]');
   await page.goto(new URL('?video=0',site).href,{waitUntil:'domcontentloaded'});
   await b('Мені є 18').click();
   await expect(b('Марко')).toHaveCount(MARKO_ENABLED?1:0);
   await b(name).click();
   await expect(active).toHaveAttribute('data-call-connection','unset');
   await expect(active.locator('[data-avatar-ready=true] canvas')).toBeVisible({timeout:35000});
   if(!await b('Увімкнути мікрофон').isVisible())await surface.click();
   await b('Увімкнути мікрофон').click();
   await b('Дозволити мікрофон').click();
   await expect(b('Вимкнути мікрофон')).toBeVisible();
   await expect.poll(()=>waves.size,{timeout:12000}).toBe(8);
   await page.waitForTimeout(350);
   // Timeout here only says the worker is warming, not that any filler played.
   await page.waitForFunction(()=>performance.getEntriesByName('tykho:piper-warm-ready').length>0,undefined,{timeout:35000});
   const runTurn=async(text)=>{
     await page.evaluate(async text=>{
       const {mic}=window.ackReview;
       mic.begin();await new Promise(r=>setTimeout(r,80));mic.end();mic.final(text);
     },text);
     await page.waitForFunction(()=>{
       const endedAt=ackReview.ends.at(-1);
       return performance.getEntriesByName('tykho:local-voice-start').some(x=>x.startTime>endedAt);
     },undefined,{timeout:18000});
     const stats=await page.evaluate(()=>{
       const {ends,sources,synthesis}=ackReview;
       const endedAt=ends.at(-1);
       const ack=performance.getEntriesByName('tykho:call-ack-start').find(x=>x.startTime>endedAt);
       const main=performance.getEntriesByName('tykho:local-voice-start').find(x=>x.startTime>endedAt);
       const clip=ack&&sources.find(x=>ack.startTime-x.at>=-.1&&ack.startTime-x.at<12);
       const request=synthesis.find(x=>x.at>endedAt);
       return {id:ack?.detail.id??null,sourceStarted:clip?clip.firstMs-endedAt:null,
         mainStarted:main.startTime-endedAt,
         overlap:clip?Math.max(0,(clip.stopped??clip.tail)-main.startTime):0,
         synthesisDuringClip:!!(clip&&request&&request.at<clip.tail),ticked:clip?.ticked??false};
     });
     return stats;
   };
   const rows=[];
   for(const phrase of ['Сьогодні я гуляв у парку.','Завтра я піду в кіно.','Я люблю слухати музику.','Мені подобається читати книжки.','Я готував вечерю вдома.'])rows.push(await runTurn(phrase));
   const played=rows.filter(row=>row.id!==null);
   expect(played).toHaveLength(2);
   expect(new Set(played.map(row=>row.id)).size).toBe(2);
   for(const row of played){
     expect(row.sourceStarted).toBeGreaterThan(0);
     expect(row.sourceStarted).toBeLessThanOrEqual(500);
     expect(row.ticked).toBe(true);
     expect(row.overlap).toBeLessThanOrEqual(20);
   }
   expect(played.some(row=>row.synthesisDuringClip)).toBe(true);
   // A congested event loop can legitimately drop a late optional clip.
   // Observe the next *played* preview in the page and inject VAD immediately.
   const cut=await page.evaluate(async()=>{
     const {mic}=ackReview;
     const wait=ms=>new Promise(r=>setTimeout(r,ms));
     ackReview.cutNext=true;
     for(let i=0;i<5&&ackReview.cutNext;i++){
       mic.begin();await wait(70);mic.end();mic.final('Сьогодні був спокійний день.');
       await wait(720);
     }
     return ackReview.cut??null;
   });
   expect(cut).not.toBeNull();expect(cut).toBeLessThanOrEqual(100);
   expect(errors).toEqual([]);
   // Confirm the exact versioned Cache Storage contains all WAVs and read
   // their RIFF bodies with networking off. Playwright WebKit may block
   // page fetches before service-worker dispatch in offline emulation.
   const fetched=[...waves];
   await page.waitForFunction(async urls=>{
     const tag=document.getElementById('boot-plan');
     const voiceId=tag&&JSON.parse(tag.textContent).voiceId;
     const key='tykho-voice:'+location.pathname.replace(/index[.]html$/,'')+':'+voiceId;
     if(!await caches.has(key))return false;
     const cache=await caches.open(key);
     return (await Promise.all(urls.map(url=>cache.match(url)))).every(Boolean);
   },fetched,{timeout:15000});
   await page.waitForFunction(()=>!!navigator.serviceWorker?.controller,undefined,{timeout:20000});
   await page.context().setOffline(true);
   const cached=await page.evaluate(async urls=>{
     const voiceId=JSON.parse(document.getElementById('boot-plan').textContent).voiceId;
     const path=location.pathname.replace(/index[.]html$/,'');
     const cache=await caches.open('tykho-voice:'+path+':'+voiceId);
     return (await Promise.all(urls.map(async url=>{
       const response=await cache.match(url);
       return response?.ok&&new TextDecoder().decode((await response.arrayBuffer()).slice(0,4))==='RIFF';
     }))).filter(Boolean).length;
   },fetched);
   await page.context().setOffline(false);
   expect(cached).toBe(8);
   results.push({cast,clipsFetched:waves.size,cachedClipsReadableOffline:cached,filled:played.length,eligible:rows.length,
     rows:rows.map(row=>({...row,sourceStarted:row.sourceStarted!=null?Math.round(row.sourceStarted):null,
       mainStarted:Math.round(row.mainStarted),overlap:Math.round(row.overlap)})),interruptMs:Math.round(cut)});
   await page.close();
 }
 const proof={site,profile:'Playwright Desktop Safari WebKit at 390×844',
   scope:'injected SpeechRecognition VAD/finals → scheduled real AudioBufferSource PCM at first 5 ms RMS > .015; clock movement verified; not device microphone/speaker or acoustic latency',results};
 if(process.env.CALL_ACK_OUT){
   await mkdir(process.env.CALL_ACK_OUT,{recursive:true});
   await writeFile(process.env.CALL_ACK_OUT+'/ack-timings.json',JSON.stringify(proof,null,2)+'\n');
 }
 console.log(JSON.stringify(proof));
}finally{await browser?.close();server?.kill()}
