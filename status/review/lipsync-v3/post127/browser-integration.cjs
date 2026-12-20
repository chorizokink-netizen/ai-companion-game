/*
 * The parent game opens the real embedded Video mode. Form contents are a synthetic fixture; the
 * standard form submit and actual Video playback run in the iframe. A
 * local system voice is mocked; cached AAC is decoded normally.
 * Usage: node browser.cjs webkit|chromium after <game-url> <output> <changes.json>
 */
const {chromium,webkit,devices}=require('playwright');
const {expect}=require('@playwright/test');
const {writeFile}=require('node:fs/promises');
const [engine,mode,url,output,assetProof]=process.argv.slice(2);
const {readFileSync}=require('node:fs');
const proof=JSON.parse(readFileSync(assetProof,'utf8'));
if(!['webkit','chromium'].includes(engine)||!['before','after'].includes(mode)||!url||!output)
  throw new Error('Expected engine, comparison mode, URL and receipt file');
const local=new URL(url).hostname==='127.0.0.1';
const fixture=new URL(url);
const portraits=process.env.QA_PORTRAIT?[process.env.QA_PORTRAIT]:['mira-1','marko-1'];
const expectedMedia=id=>id==='mira-1'?'rich-mira-persona-02':'rich-marko-joy-02';
const response=id=>id==='mira-1'?'Розкажи про себе.':'Нарешті вдалося!';
const novel='Мене звати Лада.';
const browsers={webkit,chromium};

async function run(browser,device,id,fault){
 const {defaultBrowserType,...desc}=devices[device];
 const p=engine==='chromium'&&!local&&(process.env.HTTPS_PROXY??process.env.https_proxy);
 const proxyURL=p?new URL(p):null;
 const proxy=proxyURL?{server:proxyURL.origin,...(proxyURL.username?{username:decodeURIComponent(proxyURL.username),password:decodeURIComponent(proxyURL.password)}:{})}:undefined;
 const ctx=await browser.newContext({...desc,locale:'uk-UA',...(proxy?{proxy,ignoreHTTPSErrors:true}:{}),
   ...(fault?{serviceWorkers:'block'}:{})});
 const modelRequests=[],mediaRequests=[];
 try{
  ctx.on('request',req=>{
   const target=new URL(req.url()).pathname;
   if(/voice\/.*\.(onnx|wasm)$/.test(target))modelRequests.push(target);
   if(target.includes('/media-mobile-540-')&&/\.(mp4|m4a)$/.test(target))mediaRequests.push(target);
  });
  await ctx.addInitScript(({id,expected})=>{
   Date.prototype.getHours=()=>12;
   if(!location.pathname.endsWith('/video-mode/')){
    const gender=id.startsWith('mira')?'female':'male';
    localStorage.setItem('tykho:age','true');
    localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
    localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:true,faces:{female:'',male:'',[gender]:id}}));
    return;
   }
   window.faceQA={turn:null,voices:[],pcm:[],frames:[],transitions:[]};
   addEventListener('DOMContentLoaded',()=>{
    const call=document.querySelector('#call');
    const trace=()=>window.faceQA.transitions.push([call?.dataset.clip,call?.dataset.audio,call?.dataset.reply]);
    if(call)new MutationObserver(trace).observe(call,{attributes:true,attributeFilter:['data-clip','data-audio','data-reply']});
   });
   addEventListener('submit',e=>{
    if(e.isTrusted&&e.target.id==='say'){window.faceQA.turn=performance.now();window.faceQA.typed=e.target.querySelector('input')?.value;}
   },true);
   class Speech extends EventTarget{
    getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
    speak(u){if(u.volume>0)window.faceQA.voices.push({now:performance.now(),text:u.text});setTimeout(()=>u.onstart?.(),0);setTimeout(()=>u.onend?.(),350);}
    cancel(){}
   }
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new Speech()});
   Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
   const method=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
    const value=method.apply(this,args);
    if(this.buffer){
     const front=document.querySelector('video.film[data-front=true]');
     window.faceQA.pcm.push({now:performance.now(),length:this.buffer.length,rate:this.buffer.sampleRate,
       videoStartMs:front?1000*front.currentTime:null});
    }
    return value;
   };
   const W=window.Worker;
   window.Worker=class extends W{
    constructor(arg,...args){super(arg,...args);if(String(arg).includes('local-piper'))window.faceQA.workers=(window.faceQA.workers??0)+1;}
   };
   addEventListener('timeupdate',ev=>{
    const v=ev.target,call=document.getElementById('call'),id=call?.dataset.clip,s=window.faceQA;
    if(!(v instanceof HTMLVideoElement)||id!==expected||call.dataset.speechRevision!=='v3'||
       v.dataset.front!=='true'||v.paused||!v.videoWidth||!v.videoHeight||!v.currentTime)return;
    const c=document.createElement('canvas');c.width=12;c.height=16;
    const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(v,0,0,12,16);
    const rgb=g.getImageData(0,0,12,16).data;
    let luma=0;for(let i=0;i<rgb.length;i+=4)luma+=(.2126*rgb[i]+.7152*rgb[i+1]+.0722*rgb[i+2]);
    s.frames.push({width:v.videoWidth,height:v.videoHeight,time:v.currentTime,now:performance.now(),luma:luma/192});
   },true);
  },{id,expected:expectedMedia(id)});
  const page=await ctx.newPage();
  page.on('pageerror',err=>console.error('PAGEERR',String(err),err.stack));
  const {createHash}=require('node:crypto');
  const tapped={};
  page.on('response',resp=>{const p=new URL(resp.url()).pathname;const name=expectedMedia(id); if(!p.includes('/media-mobile-540-'))return; for(const ext of ['mp4','m4a'])if(p.endsWith('/say-'+name+'.'+ext)&&resp.ok())tapped[ext]=resp.body().then(b=>createHash('sha256').update(b).digest('hex')).catch(()=>null);});
  const entry=new URL(fixture);entry.searchParams.set('video','1');entry.searchParams.set('face-qa',String(Date.now()));
  const res=await page.goto(entry.href,{waitUntil:'domcontentloaded',timeout:45000});
  const frame=page.frameLocator('iframe[data-call-video-frame]'),call=frame.locator('#call');
  await expect(call).toHaveAttribute('data-portrait',id,{timeout:35000});
  await frame.getByRole('button',{name:'Відповісти'}).tap();
  await expect(call).toHaveAttribute('data-pack-version','4',{timeout:35000});
  await expect(call).toHaveAttribute('data-video-resolution','540x960');
  await expect(call.locator('video')).toHaveCount(1);
  await expect(call).toHaveAttribute('data-reply',mode==='after'?'cached':'system',{timeout:10000});
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:18000});
  const state=()=>frame.locator('body').evaluate(()=>window.faceQA);
  async function say(text){
    const show=frame.getByRole('button',{name:'Написати',exact:true});
    if(!await show.isVisible())await frame.locator('#surface').tap();
    await show.tap();
    const input=frame.getByRole('textbox',{name:'Твоя репліка'});
    await expect(input).toBeVisible();
    await input.evaluate((element,value)=>{
      element.value=value;
      const form=element.form, handle=form.onsubmit;
      form.onsubmit=function(event){window.faceQA.handlerInput={value:element.value, trusted:event.isTrusted};return handle.call(this,event);};
      form.requestSubmit();
      form.onsubmit=handle;
    },text);
  }
  await expect(call).toHaveAttribute('data-clip','listen',{timeout:15000});
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:15000});
  {
    await say(response(id));
    try{await expect(call).toHaveAttribute('data-clip',id==='mira-1'?'rich-mira-persona-01':'rich-marko-joy-01',{timeout:7500});}catch(e){console.error(JSON.stringify(await state()));throw e;}
    await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
    await expect(call).toHaveAttribute('data-clip','listen',{timeout:4000});
  }
  await say(response(id));
  let snapshot,detail;
  if(mode==='after'){
   await expect(call).toHaveAttribute('data-reply','cached',{timeout:5000});
   await expect(call).toHaveAttribute('data-speech-revision','v3');
   try{await expect(call).toHaveAttribute('data-clip',expectedMedia(id));}catch(e){console.error(JSON.stringify(await state()));throw e;}
   await expect.poll(async()=> (await state()).frames.length,{timeout:5000}).toBeGreaterThanOrEqual(3);
   snapshot=await state();
   const pcm=snapshot.pcm.filter(x=>x.now>=snapshot.turn);
   expect(pcm).toHaveLength(1);
   const times=snapshot.frames.map(x=>x.time);
   expect(snapshot.frames.every(x=>x.width===540&&x.height===960&&x.luma>=18&&x.luma<=238)).toBe(true);
   expect(Math.max(...times)-Math.min(...times)).toBeGreaterThan(.1);
   expect(snapshot.voices.filter(x=>x.now>=snapshot.turn)).toEqual([]);
   expect(mediaRequests.some(x=>x.endsWith('/say-'+expectedMedia(id)+'.mp4'))).toBe(true);
   expect(mediaRequests.some(x=>x.endsWith('/say-'+expectedMedia(id)+'.m4a'))).toBe(true);
   const expected=proof[id+'/'+expectedMedia(id)];
   expect(await tapped.mp4).toBe(expected.mobileSha256); expect(await tapped.m4a).toBe(expected.unchangedAacSha256);
   detail={source:'cached-v3',actualVideoSha:await tapped.mp4,actualAacSha:await tapped.m4a,pcmDispatchMs:pcm[0].now-snapshot.turn,
     videoAtPCMStartMs:pcm[0].videoStartMs,
     frames:snapshot.frames.length,minLuma:Math.min(...snapshot.frames.map(x=>x.luma))};
  }
  await expect(call).toHaveAttribute('data-audio','idle',{timeout:20000});
  await expect(call).toHaveAttribute('data-clip','listen',{timeout:4000});
  expect((await state()).workers??0).toBe(0);
  expect(modelRequests).toEqual([]);
  return {engine,profile:device,portrait:id,fault,mode,embedded:true,physicalDevice:false,served:res.headers()['last-modified'],...detail};
 }finally{await ctx.close();}
}

(async()=>{
 const options=engine==='webkit'?{executablePath:process.env.VIDEO_MODE_WEBKIT_EXECUTABLE}:
   {executablePath:process.env.VIDEO_MODE_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']};
 const b=await browsers[engine].launch(options),results=[];
 try{
  for(const device of ['iPhone 13','iPhone SE']){
    for(const id of portraits){
      const entry=await run(b,device,id,false);results.push(entry);console.log(JSON.stringify(entry));
      await writeFile(output,JSON.stringify(results,null,2)+'\n');
    }
  }
 }finally{await b.close();}
})().catch(err=>{console.error(err);process.exit(1);});
