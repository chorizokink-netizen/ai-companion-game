import {chromium,devices,webkit,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';

const [base,dist,output,caseFile]=process.argv.slice(2);
assert(base&&dist&&output,'Usage: node graded-integration.mjs <game URL> <exact dist> <receipt.json>');
const variantRoot=resolve(dist,'video-mode');
const compiled=await readFile(resolve(variantRoot,'preview.js'),'utf8');
const hash=b=>createHash('sha256').update(b).digest('hex');
const devicesUnderTest=[['iPhone 13',720,1280],['iPhone SE',540,960]];
const cases=caseFile?JSON.parse(await readFile(caseFile,'utf8')):[['mira-1','female','Розкажи про себе.','rich-mira-persona-01','rich-mira-persona-02'],['marko-1','male','Нарешті вдалося!','rich-marko-joy-01','rich-marko-joy-02']];
const compiledSha256=hash(compiled);
const previous=await readFile(output,'utf8').then(JSON.parse).catch(()=>null);
const results=previous?.compiledSha256===compiledSha256?previous.results:[];
const live=new URL(base).protocol==='https:';
await mkdir(dirname(output),{recursive:true});
for(const [kind,engine,exe] of [['WebKit',webkit,process.env.VIDEO_MODE_WEBKIT_EXECUTABLE],['Chromium',chromium,process.env.VIDEO_MODE_CHROMIUM]]){
 if(process.env.VIDEO_MODE_BROWSER_ONLY && process.env.VIDEO_MODE_BROWSER_ONLY!==kind)continue;
 const browser=await engine.launch({executablePath:exe,...(kind==='Chromium'?{args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{} )});
 try{
 for(const [device,w,h] of devicesUnderTest)for(const [face,gender,phrase,warm,goal] of cases){
  if(results.some(r=>r.kind===kind&&r.device===device&&r.face===face&&r.goal===goal))continue;
  const tier=compiled.match(new RegExp(`(media-mobile-${w}-[a-f0-9]{16})/`))?.[1];assert(tier);
  const manifest=JSON.parse(await readFile(resolve(variantRoot,tier,'neural-packs/v4',face,'manifest.json'),'utf8'));
  const clip=manifest.phrases.find(p=>p.id===goal);assert(clip?.audio?.sha256);
  const rawProxy=live&&kind==='Chromium'&&(process.env.HTTPS_PROXY??process.env.https_proxy);
  const p=rawProxy?new URL(rawProxy):null;
  const proxy=p?{server:p.origin,...(p.username?{username:decodeURIComponent(p.username),password:decodeURIComponent(p.password)}:{})}:undefined;
  const context=await browser.newContext({...devices[device],locale:'uk-UA',serviceWorkers:'block',...(proxy?{proxy,ignoreHTTPSErrors:true}:{})});
  try{
   await context.addInitScript(({face,gender,goal})=>{
    Date.prototype.getHours=()=>12;
    if(window.parent===window){
     localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
     localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{[gender]:face}}));
     localStorage.setItem('tykho:call-memory-browser','off');return;
    }
    const qa=window.gradedQA={submit:null,pcm:[],voices:[],frames:[]};
    addEventListener('submit',e=>{if(e.isTrusted&&e.target.id==='say')qa.submit=performance.now();},true);
    class Speech extends EventTarget{
     getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
     speak(u){if(u.volume>0)qa.voices.push(performance.now());setTimeout(()=>u.onstart?.(),0);setTimeout(()=>u.onend?.(),350);}
     cancel(){}
    }
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new Speech()});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
    const sample=()=>{const c=document.querySelector('#call');const v=c?.querySelector('.film[data-front=true][data-ready=true]');
     if(c?.dataset.clip!==goal||!v||v.paused)return null;
     return {w:v.videoWidth,h:v.videoHeight,time:v.currentTime,renderer:v.dataset.renderer??'native',codec:c.dataset.audioCodec??null,now:performance.now()};};
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){const result=start.apply(this,args);const v=sample();if(this.buffer&&v){const pcm=this.buffer.getChannelData(0);let nonzero=0;for(let i=0;i<pcm.length;i++) if(Math.abs(pcm[i])>1e-5) nonzero++;qa.pcm.push({...v,pcmSamples:this.buffer.length,nonzero});}return result;};
    setInterval(()=>{const v=sample();if(v&&v.time>0&&qa.frames.length<100)qa.frames.push(v);},55);
   },{face,gender,goal});
   const page=await context.newPage(), bodies=new Map(),errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('response',resp=>{
    const path=new URL(resp.url()).pathname;
    for(const [name,extension] of [[clip.file,'mp4'],[clip.file.replace(/\.mp4$/,'.m4a'),'m4a']])
     if(path.endsWith(`/${tier}/neural-packs/v4/${face}/${name}`)&&resp.ok())bodies.set(extension,resp.body().then(hash));
   });
   await page.goto(new URL('?video=1',base).href);
   const frame=page.frameLocator('iframe[data-call-video-frame]'),call=frame.locator('#call');
   await frame.getByRole('button',{name:'Відповісти'}).tap();
   await expect(call).toHaveAttribute('data-video-resolution',`${w}x${h}`,{timeout:20_000});
   const listen=async()=>{
    await expect(call).toHaveAttribute('data-audio','idle',{timeout:20_000});
    await expect(call).toHaveAttribute('data-clip','listen',{timeout:8_000});
   };
   const say=async()=>{
    const button=frame.getByRole('button',{name:'Написати',exact:true});
    if(!await button.isVisible())await frame.locator('#surface').tap();
    await button.tap();const textbox=frame.getByRole('textbox',{name:'Твоя репліка'});
    await textbox.fill(phrase);await textbox.press('Enter');
   };
   if(warm){await listen();await say();await expect(call).toHaveAttribute('data-clip',warm,{timeout:7_000});}
   await listen();await say();await expect(call).toHaveAttribute('data-clip',goal,{timeout:7_000});
   await expect(call).toHaveAttribute('data-speech-revision','v3');
   const state=()=>call.evaluate(()=>window.gradedQA);
   await expect.poll(async()=> (await state()).frames.length,{timeout:6_000}).toBeGreaterThanOrEqual(3);
   const observed=await state();
   const hit=observed.pcm.filter(x=>x.now>=observed.submit);assert.equal(hit.length,1);assert(hit[0].nonzero>1000,'silence in decoded reply');
   assert(observed.frames.every(x=>x.w===w&&x.h===h));
   assert(Math.max(...observed.frames.map(x=>x.time))-Math.min(...observed.frames.map(x=>x.time))>.06);
   assert(!observed.voices.some(t=>t>=observed.submit));
   assert.equal(await bodies.get('mp4'),clip.sha256);assert.equal(await bodies.get('m4a'),clip.audio.sha256);
   await listen();assert.deepEqual(errors,[]);
   const row={kind,device,face,goal,pixels:[w,h],renderer:hit[0].renderer,codec:hit[0].codec,frames:observed.frames.length,pcmSamples:hit[0].pcmSamples,nonzeroPCM:hit[0].nonzero,video:clip.sha256,audio:clip.audio.sha256,returnedToListen:true};
   console.log(JSON.stringify(row));results.push(row);
   await writeFile(output,JSON.stringify({physicalDevice:false,compiledSha256,results},null,2)+'\n');
  }finally{await context.close();}
 }
 }finally{await browser.close();}
}
