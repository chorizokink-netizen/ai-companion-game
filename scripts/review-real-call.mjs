import { chromium, devices, expect, webkit } from '@playwright/test';
import { createHash } from 'node:crypto';
import strict from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [base, outArg, profile = 'iphone'] = process.argv.slice(2);
strict(base && outArg && ['iphone','iphone-se','android','android-os'].includes(profile),
  'Usage: node real-call.mjs <game URL> <evidence directory> [iphone|iphone-se|android|android-os]');
const out = resolve(outArg);
await mkdir(out, { recursive: true });
const onDevice = profile === 'android-os';
const fault=process.env.REAL_CALL_FAULT??'';
strict(['','permission','early'].includes(fault),'Unknown fault');
strict(!fault||(!onDevice&&process.env.REAL_CALL_FACE==='mira-1'),'Fault cases use the single desktop-driven Mira 1 fixture');
const iphone = profile.startsWith('iphone');
const device = iphone ? devices[profile === 'iphone' ? 'iPhone 13' : 'iPhone SE'] : devices['Pixel 7'];
const engine = iphone ? webkit : chromium;
const cases = [
  ['mira-1','female','Яка буде вечеря?','rich-mira-food-01'],
  ['mira-2','female','Нарешті вдалося!','rich-mira-joy-01'],
  ['mira-3','female','Нарешті вдалося!','rich-mira-joy-01'],
  ['marko-1','male','Розкажи жарт','rich-marko-joke-01'],
  ['marko-2','male','Розкажи жарт','rich-marko-joke-01'],
  ['marko-3','male','Розкажи жарт','rich-marko-joke-01'],
].filter(([face]) => !process.env.REAL_CALL_FACE || face === process.env.REAL_CALL_FACE);
strict(cases.length, 'No matching portrait');
const androidDevice = onDevice
  ? (await (await import('playwright'))._android.devices()).find(d=>d.serial().startsWith('emulator-'))
  : null;
if(onDevice)strict(androidDevice,'Booted Android SDK emulator required, not a desktop mobile profile');
const androidContext = onDevice
  ? await androidDevice.launchBrowser({pkg:'com.android.chrome',viewport:null,hasTouch:true,locale:'uk-UA'})
  : null;
const browser = onDevice ? androidContext.browser() : await engine.launch(iphone
    ? { executablePath: process.env.VIDEO_MODE_WEBKIT_EXECUTABLE }
    : { executablePath: process.env.VIDEO_MODE_CHROMIUM, args: ['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const hash = b => createHash('sha256').update(b).digest('hex');
const rows=[];
const runtime=onDevice?'Android OS emulator / Chrome':iphone?'WPE WebKit / iPhone viewport and touch emulation':'Chromium / Pixel 7 viewport and touch emulation (not Android OS)';
const notes={
  runtime, profile, browser: browser?.version() ?? 'Chrome on Android', physicalDevice:false,
  ...(onDevice?{serial:androidDevice.serial(),model:androidDevice.model(),sdk:String(await androidDevice.shell('getprop ro.build.version.sdk')).trim()}:{}),
  input:'A deterministic final Ukrainian transcript at the SpeechRecognition API boundary; no physical microphone or network speech-recognition score.',
  output:'Actual recorded AAC track and decoded non-silent PCM; sampled advancing video frames from the paired MP4. No synthesized, placeholder or mocked output.',
};
try {
 for (const [face,gender,phrase,goal] of cases) {
  const pageProfile = onDevice ? {} : { ...device, locale:'uk-UA', serviceWorkers:'block' };
  const ctx=onDevice ? androidContext : await browser.newContext(pageProfile);
  const page=await ctx.newPage();
  const assets=[], errors=[], steps = {};
  const sequence = face === 'mira-1';
  const fresh = sequence && !fault;
  const shot = async name => {
    if(!sequence)return;
    const path=resolve(out,`${profile}-${name}.png`);
    if(onDevice)await androidDevice.screenshot({path});else await page.screenshot({path,timeout:5000});
  };
  let releaseManifest;
  try {
   const pendingManifest=new Promise(resolve=>{ releaseManifest=resolve; });
   if(fault==='early')await page.route('**/neural-packs/v4/*/manifest.json',async route=>{
     await pendingManifest;
     await route.continue().catch(()=>{});
   });
   // Clear the browser's preceding fixture if reusing the default CDP context.
   if(onDevice) await ctx.clearCookies();
   await page.addInitScript(({face,gender,goal,fault,fresh})=>{
    Date.prototype.getHours=()=>12;
    if(window.parent===window){
      if(fresh){
        localStorage.removeItem('tykho:age');
        localStorage.removeItem('tykho:avatar');
      }else{
        localStorage.setItem('tykho:age','true');
        localStorage.setItem('tykho:avatar',JSON.stringify({gender}));
      }
      localStorage.setItem('tykho:call-memory-browser','off');
      if(face==='mira-1')localStorage.removeItem('tykho:call-video-v1'); // Real default: no video pref or URL flag.
      else localStorage.setItem('tykho:call-video-v1',JSON.stringify({enabled:false,faces:{[gender]:face}})); // Former 3D pref must not suppress video.
      return;
    }
    const qa=window.realCallQA={mic:null,starts:0,aborts:0,inputAt:null,pcm:[],unexpectedTts:[],frames:[]};
    class RecognitionFixture {
      index=0;
      start(){qa.starts++;qa.mic=this;queueMicrotask(()=>{
        if(fault==='permission'&&qa.starts===1)this.onerror?.({error:'not-allowed'});
        else this.onstart?.();
      });}
      abort(){qa.aborts++;if(qa.mic===this)qa.mic=null;}
      say(transcript){
        if(!this.onresult)throw new Error('Production recognizer is not listening');
        qa.inputAt=performance.now();this.onspeechstart?.();
        const results=Array.from({length:++this.index});
        results[this.index-1]=Object.assign([{transcript,confidence:1}],{isFinal:true});
        this.onresult({resultIndex:this.index-1,results});this.onspeechend?.();
      }
    }
    Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:RecognitionFixture});
    Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:RecognitionFixture});
    class TtsObserver extends EventTarget {
      getVoices(){return [{lang:'uk-UA',localService:true,name:'Тестовий український голос'}];}
      speak(u){if(u.volume>0 && qa.inputAt!==null)qa.unexpectedTts.push(u.text);setTimeout(()=>u.onstart?.(),0);setTimeout(()=>u.onend?.(),350);}
      cancel(){}
    }
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:new TtsObserver()});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text;}}});
    const sample=()=>{
     const c=document.querySelector('#call');
     const v=c?.querySelector('.film[data-front=true][data-ready=true]');
     if(!v||v.paused)return null;
     return {clip:c.dataset.clip,w:v.videoWidth,h:v.videoHeight,t:v.currentTime,renderer:v.dataset.renderer??'native',now:performance.now()};
    };
    const audioStart=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      const result=audioStart.apply(this,args);
      if(this.buffer&&qa.inputAt!==null){
        const pcm=this.buffer.getChannelData(0);let nonzero=0;
        for(let i=0;i<pcm.length;i++) if(Math.abs(pcm[i])>1e-5) nonzero++;
        const source=document.querySelector('#call');
        qa.pcm.push({...sample(),clip:source?.dataset.clip,codec:source?.dataset.audioCodec,now:performance.now(),nonzero,samples:pcm.length,rate:this.buffer.sampleRate});
      }
      return result;
    };
    setInterval(()=>{
      const sampleNow=sample();
      if(sampleNow?.clip===goal&&sampleNow.t>=0&&qa.frames.length<200)qa.frames.push(sampleNow);
    },45);
   },{face,gender,goal,fault,fresh});
   page.on('pageerror', e=>errors.push(String(e)));
   page.on('response',resp=>{
    if(!resp.ok())return;
    const url=new URL(resp.url());
    if(!url.pathname.includes(`/neural-packs/v4/${face}/`)&&!new RegExp(`/media-r6-v3-[a-f0-9]{16}/${face}/`).test(url.pathname))return;
    const filename=url.pathname.split('/').at(-1);
    if(filename==='manifest.json'||filename==='speech.json'||filename===`say-${goal}.mp4`||filename===`say-${goal}.m4a`){
      const body=resp.body().catch(()=>null);
      assets.push({url:resp.url(),filename,path:url.pathname,body});
    }
   });
   await page.goto(base,{waitUntil:'domcontentloaded'});
   if(fresh){
     await page.getByRole('button',{name:'Мені є 18',exact:true}).tap();
     const choices=page.locator('button[data-video-portrait]');
     await expect(choices).toHaveCount(6);
     await choices.filter({hasText:'Міра 1'}).tap();
     steps.freshChooser=true;
   }
   const frame=page.frameLocator('iframe[data-call-video-frame]'), call=frame.locator('#call');
   await expect(page.locator('iframe[data-call-video-frame]')).toBeVisible({timeout:20000});
   await expect(call).toHaveAttribute('data-screen','incoming',{timeout:15000});
   await expect(call).toHaveAttribute('data-portrait',face);
   await expect(frame.locator('#answer')).toBeVisible();
   await expect.poll(()=>frame.locator("#poster").evaluate(img=>img.complete&&img.naturalWidth>0),{timeout:10000}).toBe(true);
   steps.incoming=(await call.getAttribute('data-screen'))==='incoming';
   await shot('01-incoming');
   await frame.locator('#answer').tap();
   await expect(call).toHaveAttribute('data-screen','active',{timeout:20000});
   if(fault==='permission'){
     const recovery=frame.locator('#mic-recovery');
     await expect(recovery).toBeVisible();
     await expect(call).toHaveAttribute('data-mic','denied');
     await recovery.getByRole('button',{name:'Спробувати знову'}).tap();
     await expect(recovery).toBeHidden();
     await expect(call).toHaveAttribute('data-mic','listening');
     steps.microphoneRecovery=true;
   }
   await expect(frame.locator('#mute')).toBeVisible();
   await expect(frame.locator('#end')).toBeVisible();
   await expect(call.locator('button:visible')).toHaveCount(2);
   await expect(call.locator('[role=status]:visible')).toHaveCount(0);
   const fit=await page.locator('iframe[data-call-video-frame]').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight};
   });
   strict(Math.abs(fit.x)<=2&&Math.abs(fit.y)<=2&&Math.abs(fit.vw-fit.w)<=2&&Math.abs(fit.vh-fit.h)<=3,`Iframe does not fill viewport: ${JSON.stringify(fit)}`);
   steps.answer=true;
   const listen=async()=>{
      await expect(call).toHaveAttribute('data-audio','idle',{timeout:18000});
      await expect(call).toHaveAttribute('data-clip','listen',{timeout:18000});
      await expect(call).toHaveAttribute('data-mic','listening');
   };
   if(fault==='early'){
     await expect(call).toHaveAttribute('data-mic','listening');
     await shot('02-answered');
     await call.evaluate((_,words)=>window.realCallQA.mic.say(words),phrase);
     // Keep the manifest blocked longer than the recognizer's quiet window.
     await page.waitForTimeout(900);
     await expect(call).not.toHaveAttribute('data-clip','listen');
     releaseManifest();
     steps.earlyFinal=true;
   }else{
     await listen();
     await shot('02-answered');
     // The app intentionally guards against the companion hearing its own greeting.
     await page.waitForTimeout(1000);
     await call.evaluate((_,words)=>window.realCallQA.mic.say(words),phrase);
   }
   await expect(call).toHaveAttribute('data-clip',goal,{timeout:9000});
   await expect(call).toHaveAttribute('data-speech-revision','v3');
   await shot('03-speaking-a');
   await expect.poll(async()=>await call.evaluate(()=>Math.max(...window.realCallQA.frames.map(x=>x.t),0)),
     {timeout:3000}).toBeGreaterThan(0.65);
   await shot('04-speaking-b');
   const state=await call.evaluate(()=>{const{mic,...qa}=window.realCallQA;return qa;});
   const pcm=state.pcm.filter(x=>x.clip===goal);
   strict.equal(pcm.length,1,JSON.stringify(state.pcm));
   strict(pcm[0].nonzero>1000&&pcm[0].rate>0,'Expected non-silent decoded companion PCM');
   strict.equal(state.unexpectedTts.length,0,'Browser TTS must not replace the exact recorded reply');
   const timestamps=state.frames.map(x=>x.t);
   strict(Math.max(...timestamps)-Math.min(...timestamps)>0.20,'Expected advancing, rather than a static portrait');
   strict.equal(state.frames[0].w * 16,state.frames[0].h * 9,'Expected 9:16 neural video');
   const video=assets.filter(x=>x.filename.endsWith('.mp4')).at(-1);
   const audio=assets.filter(x=>x.filename.endsWith('.m4a')).at(-1);
   strict(video&&audio,'Matched MP4 and M4A network responses expected');
   const dir=video.path.slice(0,video.path.lastIndexOf('/')+1);
   strict.equal(audio.path.slice(0,audio.path.lastIndexOf('/')+1),dir);
   const manifest=assets.find(x=>x.path===dir+'manifest.json'||x.path===dir+'speech.json');
   strict(manifest,'Manifest from the very same source as the video is required');
   const data=JSON.parse(await manifest.body);
   const videoHash=hash(await video.body);
   const audioHash=hash(await audio.body);
   if(data.phrases){
     const clip=data.phrases.find(x=>x.id===goal);
     strict.equal(videoHash,clip.sha256);
     strict.equal(audioHash,clip.audio.sha256);
   }else{
     const [,_file,_videoBytes,expectedVideo,_audioBytes,expectedAudio]=data.rows.find(x=>x[0]===goal);
     strict.equal(videoHash,expectedVideo);
     strict.equal(audioHash,expectedAudio);
   }
   steps.recordedSpeech=true;
   // A silent pause must return to advancing same-face listening without overlays.
   await listen();
   await page.waitForTimeout(750);
   await expect(call).toHaveAttribute('data-clip','listen');
   await expect(call.locator('button:visible')).toHaveCount(2);
   await shot('05-pause');
   steps.pause=true;
   await frame.locator('#mute').tap();
   await expect(frame.locator('#mute')).toHaveAttribute('aria-pressed','true');
   await frame.locator('#mute').tap();
   await expect(frame.locator('#mute')).toHaveAttribute('aria-pressed','false');
   steps.mute=true;
   await frame.locator('#end').tap();
   await expect.poll(async()=>{
      if(await page.locator('iframe[data-call-video-frame]').count()===0)return 'ended';
      return await call.getAttribute('data-screen');
   },{timeout:10000}).toBe('ended');
   // 3D is never exposed as a button in the normal face-first call flow.
   await expect(page.getByRole('button',{name:/Rocketbox/i})).toHaveCount(0);
   if(await page.locator('iframe[data-call-video-frame]').count())
     await expect(frame.getByRole('button',{name:/Rocketbox/i})).toHaveCount(0);
   steps.end=true;
   await shot('06-ended');
   strict.deepEqual(errors,[]);
   rows.push({face,steps,viewport:fit,goal,picture:{width:state.frames[0].w,height:state.frames[0].h,firstTime:timestamps[0],lastTime:timestamps.at(-1),samples:timestamps.length,renderer:state.frames[0].renderer},pcm:pcm[0],video:videoHash,audio:audioHash,verifiedSource:dir});
   await writeFile(resolve(out,`${profile}.json`),JSON.stringify({...notes,results:rows},null,2)+'\n');
   console.log(JSON.stringify({profile,face,steps,nonzeroPCM:pcm[0].nonzero,pixels:[state.frames[0].w,state.frames[0].h]}));
  } finally { releaseManifest?.(); await page.close(); if(!onDevice)await ctx.close(); }
 }
} finally { if(onDevice){await androidContext.close();await androidDevice.close();}else await browser.close(); }
