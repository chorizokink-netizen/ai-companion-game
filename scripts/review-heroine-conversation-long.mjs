// Real game entry and existing recorded PCM, with a transparent Web Speech fixture
// for novel text. The fixture records exact dispatches; it generates no sound.
import {chromium,devices,expect} from '@playwright/test';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,join,extname} from 'node:path';
import sharp from 'sharp';
import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {heroineDialogueProfile} from '../shared/heroine-dialogue-profile.mjs';
import {heroineSourceFingerprint,sha256} from './heroine-status-fingerprint.mjs';
import {isDisabledCompanionAsset} from '../shared/companions.mjs';
const base='/ai-companion-game/';
const remote=Boolean(process.env.HEROINE_LONG_URL);
const root=resolve(process.env.HEROINE_LONG_DIST||'dist');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.json':'application/json','.css':'text/css','.webp':'image/webp','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.mp4':'video/mp4','.m4a':'audio/mp4','.wav':'audio/wav','.wasm':'application/wasm','.onnx':'application/octet-stream'};
const server=remote?null:createServer(async(req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 if(!p.startsWith(base)){res.writeHead(404).end();return;}
 try{const n=p.slice(base.length)+(p.endsWith('/')?'index.html':'');res.writeHead(200,{'content-type':types[extname(n)]||'application/octet-stream'}).end(await readFile(join(root,n)));}
 catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
if(server)await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=process.env.HEROINE_LONG_URL||`http://127.0.0.1:${server.address().port}${base}`;
const out=resolve(process.env.HEROINE_LONG_REVIEW||'status/review/heroine-conversation-long');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.HEROINE_LONG_CHROMIUM,proxy:remote?{server:process.env.HTTPS_PROXY}:undefined,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']});
const device=process.env.HEROINE_LONG_DEVICE||'iPhone 13';
const noVoice=process.env.HEROINE_LONG_NO_VOICE==='1';
const screenshots=process.env.HEROINE_LONG_NO_SCREENSHOTS!=='1';
const ctx=await browser.newContext({...devices[device],locale:'uk-UA',ignoreHTTPSErrors:remote,permissions:['microphone']});
const requests=[],errors=[],rows=[];
const sourceDigest=process.env.HEROINE_LONG_SOURCE_ROOT?await heroineSourceFingerprint(resolve(process.env.HEROINE_LONG_SOURCE_ROOT)):null;
ctx.on('request',r=>requests.push(r.url()));
const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e.message)));
await ctx.addInitScript(({noVoice})=>{
 Date.prototype.getHours=()=>12;
 if(!location.pathname.includes('/video-mode/'))return;
 window.qa={pcm:[],speech:[],index:0,turnStart:0,frames:[],heap:[]};
 class Mic{start(){window.testRecognizer=this;queueMicrotask(()=>this.onstart?.());}abort(){}}
 Object.defineProperty(window,'SpeechRecognition',{value:Mic});Object.defineProperty(window,'webkitSpeechRecognition',{value:Mic});
 class Voice extends EventTarget{
  getVoices(){return noVoice?[]:[{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
  speak(v){if(v.volume!==0)qa.speech.push({text:v.text,lang:v.lang,at:performance.now()});setTimeout(()=>v.onstart?.(),0);setTimeout(()=>v.onend?.(),500);}
  cancel(){}
 }
 Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new Voice()});
 Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
 const proto=AudioBufferSourceNode.prototype,start=proto.start;
 proto.start=function(...args){const result=start.apply(this,args);if(this.buffer){const x=this.buffer.getChannelData(0);let nonzero=0;for(let i=0;i<x.length;i++)if(Math.abs(x[i])>1e-5)nonzero++;qa.pcm.push({nonzero,at:performance.now(),duration:this.buffer.duration});}return result;};
 const watch=()=>{const call=document.querySelector('#call'),film=call?.querySelector('.film[data-front=true][data-ready=true]');if(call?.dataset.audio==='playing'&&film){qa.frames.push({at:performance.now(),clip:call.dataset.clip,media:film.currentTime,displayed:film.getVideoPlaybackQuality?.().totalVideoFrames??null});if(qa.frames.length>10000)qa.frames.shift();}requestAnimationFrame(watch);};requestAnimationFrame(watch);
},{noVoice});
const newScenarios=process.env.HEROINE_LONG_SCENARIOS==='1';
const scenarioInputs=[['У мене був поганий день.','scenario:badDay'],['Мені самотньо ввечері.','scenario:lonelyEvening'],['Доброго ранку!','scenario:morningGreeting'],['Розкажи новий жарт.','scenario:joke'],['Як минув твій день, Міро?','scenario:heroineDay'],['Підтримай мене перед важливою справою.','scenario:importantEvent'],['Доброї ночі, Міро.','scenario:nightGoodbye']];
const turns=noVoice?[["Ти ШІ?",'identity']]:newScenarios?[['Привіт!',null],['Мене звати Олена.','name'],['Мою кішку звати Луна.',null],['Сьогодні важко на роботі.',null],['Що ще?','topic'],['Про що ми говорили?','topicRecall'],...scenarioInputs,...scenarioInputs,...scenarioInputs,['Нагадай, як звати мою кішку?','pet'],['А нагадаєш, як мене звати?','nameRecall'],['Ти ШІ?','identity'],['На добраніч.','bye']]:[
 ['Привіт!',null],['Мене звати Олена.','name'],['Я втомилася.',null],['Я сьогодні мала важкий день.',null],['Мою кішку звати Луна.',null],['Нагадай, як звати мою кішку?','pet'],['А нагадаєш, як мене звати?','nameRecall'],['Розкажи жарт.',null],['Ще один.',null],['Ти ШІ?','identity'],['Ти ШІ?','identity'],['Ти ШІ?','identity'],['Скажи чесно, ти ШІ?','identity'],['Чи ти бот?','identity'],['Я зробила робота.','notIdentity'],['Сьогодні важко на роботі.',null],['Що ще?', 'topic'],['Про що ми говорили?', 'topicRecall'],['Я дуже рада.',null],['Мені хочеться тиші.',null],['На добраніч.','bye']
];
// Sum PSS only for the Chromium process subtree created by this harness.
// This is an end-to-end short-call measurement, not a 10/20-minute leak gate.
async function browserPss(){
 const table=await Promise.all((await readdir('/proc')).filter(n=>/^\d+$/.test(n)).map(async n=>{try{const t=await readFile('/proc/'+n+'/status','utf8');return {pid:Number(n),ppid:Number(t.match(/^PPid:\s+(\d+)/m)?.[1]),name:t.match(/^Name:\s+(.+)/m)?.[1]};}catch{return null;}}));
 const all=table.filter(Boolean),desc=new Set([process.pid]);
 for(let changed=true;changed;){changed=false;for(const p of all)if(desc.has(p.ppid)&&!desc.has(p.pid)){desc.add(p.pid);changed=true;}}
 const browserProcesses=all.filter(p=>desc.has(p.pid)&&/headless_shell|chromium|chrome/u.test(p.name??''));
 const samples=await Promise.all(browserProcesses.map(async p=>{try{return Number((await readFile('/proc/'+p.pid+'/smaps_rollup','utf8')).match(/^Pss:\s+(\d+) kB/m)?.[1]);}catch{return NaN;}}));
 return samples.length&&samples.every(Number.isFinite)?samples.reduce((a,b)=>a+b,0)/1024:null;
}
let fatal=null,startPss=null,startAt=null,release=null;const pss=[];
try{
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('#entry-yes').tap();await expect(page.locator('[data-persona]')).toHaveCount(1);await page.locator('[data-persona=female]').tap();
 const f=page.frameLocator('iframe[data-call-video-frame]'),call=f.locator('#call');
 await expect(call).toHaveAttribute('data-portrait',ACTIVE_HEROINE.id,{timeout:15000});await f.getByRole('button',{name:'Відповісти'}).tap();
 await expect(call).toHaveAttribute('data-audio','playing',{timeout:30000});await expect(call).toHaveAttribute('data-audio','idle',{timeout:30000});
 const capture=await f.locator('body').evaluate(async()=>{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const track=stream.getAudioTracks()[0];const state=track.readyState;track.stop();return state;});expect(capture).toBe('live');startPss=await browserPss();startAt=Date.now();
 for(const [input,check] of turns){
  await expect(call).toHaveAttribute('data-mic','listening',{timeout:10000});await page.waitForTimeout(600);
  const before=await f.locator('body').evaluate(()=>({pcm:qa.pcm.length,speech:qa.speech.length,frames:qa.frames.length,heap:performance.memory?.usedJSHeapSize??null}));
  await f.locator('body').evaluate((_,text)=>{qa.turnStart=performance.now();const result=Object.assign([{transcript:text}],{isFinal:true});const results=Array.from({length:qa.index+1},(_,i)=>i===qa.index?result:{isFinal:false});window.testRecognizer.onresult({resultIndex:qa.index++,results});},input);
  if(noVoice)await expect(f.locator('#caption')).toContainText('ШІ',{timeout:15000});else await expect.poll(()=>f.locator('body').evaluate((_,b)=>{const a=qa.pcm.slice(b.pcm).find(x=>x.nonzero>1000),s=qa.speech.slice(b.speech).find(x=>x.text);return Boolean(a||s);},before),{timeout:30000}).toBe(true);
  await expect(f.locator('#caption')).not.toHaveText('');
  const caption=(await f.locator('#caption').textContent()).trim();const reply=await call.getAttribute('data-reply');const clip=await call.getAttribute('data-clip');
  if(check?.startsWith('scenario:')){expect(heroineDialogueProfile().scenario[check.slice(9)]).toContain(caption);expect(reply).toBe('system');}
  if(check==='identity')expect(caption).toMatch(/ШІ|штучн(?:ий|ого|им) інтелект/iu);if(check==='topicRecall')expect(caption).toMatch(/робот/iu);if(check==='notIdentity')expect(caption).not.toMatch(/Я ШІ-співрозмовниця/iu);if(check==='name')expect(caption).toMatch(/Олен/iu);if(check==='nameRecall')expect(caption).toMatch(/Олена/iu);if(check==='pet')expect(caption).toMatch(/Лун/iu);if(check==='bye')expect(caption).toMatch(/ніч|зустріч|бувай|бережи|відпочин/iu);
  const speech=await f.locator('body').evaluate((_,b)=>qa.speech.slice(b.speech).filter(x=>x.text),before);if(noVoice){expect(speech).toEqual([]);await expect(f.locator('#state')).toContainText('субтитри працюють');}else if(reply==='system')expect(speech.at(-1)?.text).toBe(caption);
  if(screenshots&&(newScenarios?[1,6,7,8,9,10,11,12,16,19,23,26,28]:[1,5,9,13,17]).includes(rows.length))await sharp(await page.screenshot({scale:'css'})).webp({quality:86}).toFile(join(out,`long-${device.replaceAll(' ','-')}-${rows.length+1}.webp`));
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:22000});await expect(call).toHaveAttribute('data-clip','listen',{timeout:10000});
  const data=await f.locator('body').evaluate((_,b)=>({pcm:qa.pcm.slice(b.pcm).filter(x=>x.nonzero>1000),speech:qa.speech.slice(b.speech),frames:qa.frames.slice(b.frames),heap:performance.memory?.usedJSHeapSize??null,inputAt:qa.turnStart}),before);
  const frames=data.frames.filter(x=>x.clip===clip&&x.displayed!==null&&x.at>=data.inputAt),span=frames.length>1?(frames.at(-1).at-frames[0].at)/1000:0;
  const fps=reply==='cached'&&span>0.5?(frames.at(-1).displayed-frames[0].displayed)/span:null;
  const memory=await browserPss();pss.push(memory);
  const row={input,caption,check,reply,clip,recordedPcm:data.pcm.map(x=>({nonzero:x.nonzero,ms:Math.round(x.at-data.inputAt),duration:x.duration})),systemFixture:data.speech,displayedFps:fps===null?null:Math.round(fps*10)/10,jsHeapBytes:data.heap,browserPssMiB:memory,returnedToListen:true};rows.push(row);console.log(JSON.stringify(row));
 }
 if(newScenarios){const scenarioRows=rows.filter(r=>r.check?.startsWith('scenario:'));expect(scenarioRows).toHaveLength(21);expect(scenarioRows.every(r=>r.recordedPcm.length===0&&r.systemFixture.some(v=>v.text===r.caption))).toBe(true);}
 const ordinary=rows.filter(r=>r.check!=='identity');expect(new Set(ordinary.map(r=>r.caption)).size).toBe(ordinary.length);
 expect(requests.filter(u=>isDisabledCompanionAsset(new URL(u).pathname))).toEqual([]);expect(errors).toEqual([]);
 if(sourceDigest){
  const requestUrl=requests.find(u=>new URL(u).pathname.endsWith('/neural-packs/v4/'+ACTIVE_HEROINE.id+'/manifest.json'));
  if(!requestUrl)throw Error('Missing observed handset manifest');
  const [pack,bundle]=await Promise.all([ctx.request.get(requestUrl),ctx.request.get(new URL('video-mode/preview.js',url).href)]);
  if(!pack.ok()||!bundle.ok())throw Error('Could not bind receipt to served media');
  release={sourceDigest,packPath:new URL(requestUrl).pathname,packDigest:sha256(await pack.body()),bundleDigest:sha256(await bundle.body())};
 }
}catch(e){fatal=String(e.stack||e);console.error(fatal);process.exitCode=1;}
finally{
 const evidence={url,newScenarios,release,activeHeroine:ACTIVE_HEROINE.id,testedAt:new Date().toISOString(),device,browser:browser.version(),physicalDevice:false,screenshots,recognitionFixture:true,systemSpeechFixture:true,generatedAudio:false,noVoice,shortCallPss:{seconds:startAt===null?null:Math.round((Date.now()-startAt)/1000),startMiB:startPss,endMiB:pss.at(-1)??null,peakMiB:startPss===null?null:Math.max(startPss,...pss.filter(Number.isFinite)),growthMiB:startPss===null||pss.at(-1)==null?null:pss.at(-1)-startPss},rows,errors,disabledRequests:requests.filter(u=>isDisabledCompanionAsset(new URL(u).pathname)),fatal};
 await writeFile(join(out,'long-checks.json'),JSON.stringify(evidence,null,2)+'\n');
 const report=['# Розмова з Мірою 2', '',`Сторінка: ${url}`,`Chromium ${evidence.browser}, профіль ${device}. Короткі відтворені підписані кліпи/PCM — реальні наявні медіа. Нові текстові репліки перевірено через інструментований системний голос (точний текст dispatch, звук не генерується); синтетичний мікрофон, не фізичний телефон.`, '',...rows.flatMap((r,i)=>[`${i+1}. **Гравець:** ${r.input}`,`   **Міра:** ${r.caption} (${r.reply==='cached'?'підписаний кліп '+r.clip:noVoice?'лише субтитри, голос недоступний':'точна репліка системного тестового голосу'})`]),'',fatal?'Перевірка не завершена: '+fatal.split('\n')[0]:`Пройдено ${rows.length}/${turns.length}; заборонених запитів 0.`];
 await writeFile(join(out,'long-transcript.md'),report.join('\n')+'\n');await ctx.close();await browser.close();server?.close();
}
