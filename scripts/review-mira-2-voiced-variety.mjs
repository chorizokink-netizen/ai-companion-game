import {chromium,devices,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';
import {isDisabledCompanionAsset} from '../shared/companions.mjs';

// Run against the normal built game entry, not a standalone dialogue harness.
const url=process.env.MIRA_VARIETY_URL||'http://127.0.0.1:4173/ai-companion-game/';
const out=resolve(process.env.MIRA_VARIETY_REVIEW||'status/review/mira-2-conversation');
const remote=url.startsWith('https://');
const browser=await chromium.launch({executablePath:process.env.MIRA_CALL_CHROMIUM||undefined,
  proxy:remote?{server:process.env.HTTPS_PROXY}:undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const cases=[
 ['Привіт!','hello','Привіт!'],['Привіт!','hi','Вітаю!'],
 ['Мені сумно.','rich-mira-sadness-01','Мені шкода, що тобі так сумно. Хочеш побути з цим у розмові?'],
 ['Мені сумно.','sorry','Мені шкода.'],
 ['Я втомилася.','rich-mira-tired-01','Схоже, день забрав чимало сил. Можна нічого не вирішувати цієї миті.'],
 ['Можемо поговорити?','of-course','Звісно.'],['Дякую!','please','Будь ласка.'],['На добраніч!','good-night','На добраніч.'],
];
const receipts=[],faults=[],requests=[];
await mkdir(out,{recursive:true});
try{
 const ctx=await browser.newContext({...devices['iPhone 13'],ignoreHTTPSErrors:remote,locale:'uk-UA'});
 ctx.on('request',req=>requests.push(req.url()));
 await ctx.addInitScript(()=>{
  Date.prototype.getHours=()=>12;
  if(!location.pathname.includes('/video-mode/'))return;
  const qa=window.varietyQA={pcm:[],states:[],index:0};
  class Mic{start(){window.testRecognizer=this;queueMicrotask(()=>this.onstart?.());}abort(){}}
  Object.defineProperty(window,'SpeechRecognition',{value:Mic});
  Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
  const original=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args){
   const value=original.apply(this,args);
   if(this.buffer){
    const samples=this.buffer.getChannelData(0);let nonzero=0;
    for(const x of samples)if(Math.abs(x)>1e-5)nonzero++;
    qa.pcm.push({nonzero,context:this.context.state,sampleRate:this.buffer.sampleRate});
   }
   return value;
  };
  document.addEventListener('DOMContentLoaded',()=>{
   const call=document.querySelector('#call'),caption=document.querySelector('#caption');
   const sample=()=>qa.states.push({clip:call.dataset.clip,audio:call.dataset.audio,reply:call.dataset.reply,
     revision:call.dataset.speechRevision,caption:caption.textContent,captionVisible:!caption.hidden&&caption.getClientRects().length>0&&getComputedStyle(caption).visibility!=='hidden'});
   new MutationObserver(sample).observe(call,{attributes:true,attributeFilter:['data-clip','data-audio','data-reply','data-speech-revision']});
   new MutationObserver(sample).observe(caption,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','style','class']});
  });
 });
 const page=await ctx.newPage();page.on('pageerror',err=>faults.push(err.message));
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('#entry-yes').tap();
 await expect(page.locator('[data-persona]')).toHaveCount(1);await page.locator('[data-persona=female]').tap();
 const f=page.frameLocator('iframe[data-call-video-frame]'),call=f.locator('#call');
 await expect(call).toHaveAttribute('data-portrait','mira-2');
 await f.getByRole('button',{name:'Відповісти'}).tap();
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:30000});
 await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
 await expect(call).toHaveAttribute('data-mic','listening');
 for(const [input,clip,caption] of cases){
  // Respect the game's intentional 350ms anti-echo guard after a reply.
  await page.waitForTimeout(input==='Привіт!'&&receipts.length===1?1500:600);
  const begin=await f.locator('body').evaluate((_,text)=>{
   const qa=window.varietyQA,start={state:qa.states.length,pcm:qa.pcm.length};
   const result=Object.assign([{transcript:text}],{isFinal:true});
   const results=Array.from({length:qa.index+1},(_,i)=>i===qa.index?result:{isFinal:false});
   window.testRecognizer.onresult({resultIndex:qa.index++,results});return start;
  },input);
  const shown=()=>f.locator('body').evaluate((_,{begin,clip,caption})=>window.varietyQA.states.slice(begin.state)
   .find(s=>s.clip===clip&&s.audio==='playing'&&s.caption===caption&&s.captionVisible&&s.reply==='cached')??null,{begin,clip,caption});
  await expect.poll(shown,{timeout:25000}).not.toBeNull();
  const state=await shown();
  await expect.poll(()=>f.locator('body').evaluate((_,begin)=>window.varietyQA.pcm.slice(begin.pcm).find(x=>x.nonzero>1000&&x.context==='running')??null,begin),{timeout:10000}).not.toBeNull();
  const pcm=await f.locator('body').evaluate((_,begin)=>window.varietyQA.pcm.slice(begin.pcm).find(x=>x.nonzero>1000&&x.context==='running'),begin);
  if(clip==='rich-mira-sadness-01')await page.screenshot({path:resolve(out,'variety-mira-2-reply.png'),scale:'css'});
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
  await expect(call).toHaveAttribute('data-clip','listen',{timeout:7000});
  receipts.push({input,clip,caption,revision:state.revision,pcm,returnedToListen:true});
  console.log(JSON.stringify(receipts.at(-1)));
 }
 assertDistinct(receipts.map(r=>r.clip));
 function assertDistinct(items){if(new Set(items).size!==items.length)throw Error('Repeated recorded phrase');}
 expect(faults).toEqual([]);
 expect(requests.filter(u=>isDisabledCompanionAsset(new URL(u).pathname))).toEqual([]);
 await ctx.close();
}finally{
 await writeFile(resolve(out,'variety-browser.json'),JSON.stringify({url,browser:browser.version(),device:'iPhone 13 emulated',physicalDevice:false,recognitionFixture:true,rows:receipts,faults},null,2)+'\n');
 await browser.close();
}
