import {webkit,devices,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {createReadStream,readFileSync,readdirSync,statfsSync} from 'node:fs';
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import assert from 'node:assert/strict';
import {startMemoryProfiler,captureNativeFrame} from './profile-memory-v8-call.mjs';

const [site,deviceName,dest,arm='after']=process.argv.slice(2);
assert(site&&dest&&['iPhone 13','iPhone SE'].includes(deviceName)&&['before','after'].includes(arm));
const useWasm=false;const nativeDirect=true; const mode=process.env.V8_SEGMENT_CONTROL;assert(['bare-loop','preview-loop','preview-switch'].includes(mode));
const seconds=Number(process.env.V8_SOAK_SECONDS??1200);
assert(Number.isInteger(seconds)&&seconds>=25);
const root=resolve(site), out=resolve(dest);
await mkdir(out,{recursive:true});
const listen=deviceName==='iPhone SE'?'night-listen':'listen';
await writeFile(join(root,'bare-probe.html'), '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#000}video{width:100vw;height:100dvh;object-fit:cover}</style><div id="call" data-screen="active" data-portrait="mira-2" data-clip="'+listen+'" data-audio="idle" data-video-slots="1"><video class="film" data-front="true" data-ready="true" preload="metadata" loop muted playsinline></video></div>');
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.mp4':'video/mp4','.m4a':'audio/mp4','.webp':'image/webp','.mjs':'application/javascript','.wasm':'application/wasm'};
const activeMedia=new Map(),mediaEventsServer=[];let peakActivePaths=0;const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.replace(/\/$/,'/index.html')));
  if(!path.startsWith(root+sep)){res.writeHead(400).end();return;}
  const {size}=await stat(path);
  const headers={'content-type':types[extname(path)]??'application/octet-stream','accept-ranges':'bytes','cache-control':'no-store'};
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  let start=0,end=size-1;
  if(range){
   start=Number(range[1]);end=Math.min(end,range[2]?Number(range[2]):end);
   if(start>end){res.writeHead(416,{'content-range':`bytes */${size}`}).end();return;}
   headers['content-range']=`bytes ${start}-${end}/${size}`;
  }
  res.writeHead(range?206:200,{...headers,'content-length':end-start+1});
  if(req.method==='HEAD'){res.end();return;}
  if(path.endsWith('.mp4')){const name=path.slice(root.length);activeMedia.set(name,(activeMedia.get(name)||0)+1);peakActivePaths=Math.max(peakActivePaths,activeMedia.size);mediaEventsServer.push({t:Date.now(),event:'start',name,range:req.headers.range||null,activePaths:activeMedia.size});res.once('close',()=>{const left=(activeMedia.get(name)||1)-1;if(left)activeMedia.set(name,left);else activeMedia.delete(name);mediaEventsServer.push({t:Date.now(),event:'close',name,activePaths:activeMedia.size});});}
  const stream=createReadStream(path,{start,end});
  res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
// macOS Playwright WebKit mobile viewport emulation; RSS is intentionally NOT Linux PSS.
function pss(){
 const rows=[];
 const out=execFileSync('/bin/ps',['-axo','pid=,rss=,comm='],{encoding:'utf8'});
 for(const line of out.trim().split('\n')){
  const m=line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);if(!m)continue;
  const executable=m[3].split('/').at(-1);
  if(!/^(?:MiniBrowser|Playwright|com\.apple\.WebKit\.(?:WebContent|Networking|GPU)(?:\.Development)?|WebKitWebProcess|WebKitNetworkProcess|WebKitGPUProcess)$/i.test(executable))continue;
  rows.push({pid:Number(m[1]),name:executable,bytes:Number(m[2])*1024});
 }
 assert(rows.some(p=>/WebContent|WebProcess/i.test(p.name)),'Missing macOS WebKit content-process RSS; diagnostic cannot report memory');
 return {bytes:rows.reduce((sum,row)=>sum+row.bytes,0),processes:rows,metric:'summed RSS bytes (not PSS; shared memory may double count)'};
}
const browser=await webkit.launch({executablePath:process.env.V8_WEBKIT_EXECUTABLE||undefined});
const context=await browser.newContext({...devices[deviceName],locale:'uk-UA'});
const page=await context.newPage();
const hits=new Map(), appErrors=[];
let crash=false, epoch, failure=null, end;
const samples=[], observed=new Set(), networkFailures=[];
let segments=[];let turns=0,maxVideo=0,maxLiveUrls=0,renderedFrames=0,framesStart=0,displayFrames=0,displayStart=0,recordedStarts=0;let startup=[],startupTimer;const transports=new Set();let maxSlots=0;
page.on('crash',()=>{crash=true;});
page.on('pageerror',e=>appErrors.push(String(e)));
page.on('requestfailed',r=>{if(new URL(r.url()).pathname.endsWith('.mp4')&&networkFailures.length<20)networkFailures.push(r.failure()?.errorText??'unknown network failure');});
page.on('response',r=>{const p=new URL(r.url()).pathname;if(p.endsWith('.mp4')&&r.ok())hits.set(p,(hits.get(p)??0)+1);});
try{
 await page.addInitScript(({night,bare})=>{
  if(window===parent&&!bare){localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:call-memory-browser','off');return;}
  Date.prototype.getHours=()=>night?23:12;
  let mic,index=0,peak=0,videoFrames=0,rafFrames=0,videoGeneration=0,decodedAudios=0,audioNonzero=false,recordedStarts=0;const live=new Set(), mediaEvents=[], segments=[];
  const AC=window.AudioContext||window.webkitAudioContext;
  if(AC?.prototype?.decodeAudioData){const original=AC.prototype.decodeAudioData;AC.prototype.decodeAudioData=function(...args){const result=original.apply(this,args);if(result?.then)return result.then(buffer=>{decodedAudios++;const samples=buffer.getChannelData(0);for(let i=0;i<samples.length;i+=16)if(Math.abs(samples[i])>0.001){audioNonzero=true;break;}return buffer;});return result;};}
  document.addEventListener('DOMContentLoaded',()=>{const c=document.querySelector('#call');if(c)new MutationObserver(rows=>{if(rows.some(r=>r.attributeName==='data-speech-revision')&&c.dataset.speechRevision==='v8'&&c.dataset.reply==='cached')recordedStarts++;}).observe(c,{attributes:true});});
  function raf(){rafFrames++;requestAnimationFrame(raf);}requestAnimationFrame(raf);
  document.addEventListener('playing',event=>{const v=event.target;if(!(v instanceof HTMLVideoElement)||typeof v.requestVideoFrameCallback!=='function')return;const gen=++videoGeneration;const q=()=>{const x=v.getVideoPlaybackQuality?.();return x?{totalVideoFrames:x.totalVideoFrames,droppedVideoFrames:x.droppedVideoFrames,corruptedVideoFrames:x.corruptedVideoFrames}:null;};const seg={generation:gen,src:new URL(v.currentSrc,location.href).pathname,playingAtMs:performance.now(),callbacks:0,wraps:0,firstMedia:null,lastMedia:null,firstPresented:null,lastPresented:null,initialQuality:q()??null};segments.push(seg);const tick=(now,m)=>{if(gen!==videoGeneration||v.paused||!v.getAttribute('src'))return;videoFrames++;seg.callbacks++;if(seg.firstMedia===null){seg.firstMedia=m.mediaTime;seg.firstAtMs=now;seg.firstPresented=m.presentedFrames;}if(seg.lastMedia!==null&&m.mediaTime<seg.lastMedia-.1)seg.wraps++;seg.lastMedia=m.mediaTime;seg.lastAtMs=now;seg.lastPresented=m.presentedFrames;seg.lastQuality=q()??null;v.requestVideoFrameCallback(tick);};v.requestVideoFrameCallback(tick);},true);
  document.addEventListener('emptied',()=>{videoGeneration++;},true);
  for(const name of ['loadedmetadata','loadeddata','playing','emptied','stalled','error']){
   document.addEventListener(name,event=>{
    const v=event.target;
    if(!(v instanceof HTMLVideoElement))return;
    if(mediaEvents.length>=25)mediaEvents.shift();
    mediaEvents.push({name,source:v.currentSrc.startsWith('blob:')?'blob':v.currentSrc?'url':'none',
     width:v.videoWidth,height:v.videoHeight,ready:v.readyState,network:v.networkState,
     error:v.error?{code:v.error.code,message:v.error.message}:null});
   },true);
  }
  const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=blob=>{const url=create(blob);if(blob.type==='video/mp4'){live.add(url);peak=Math.max(peak,live.size);}return url;};
  URL.revokeObjectURL=url=>{live.delete(url);return revoke(url);};
  class Recognition{
   start(){mic=this;queueMicrotask(()=>this.onstart?.());}
   abort(){if(mic===this)mic=null;}
  }
  Object.defineProperties(window,{SpeechRecognition:{value:Recognition},webkitSpeechRecognition:{value:Recognition}});
  class Speech extends EventTarget{
   getVoices(){return [{lang:'uk-UA',localService:true}];}
   speak(u){setTimeout(()=>{u.onstart?.();setTimeout(()=>u.onend?.(),180);},0);}
   cancel(){}
  }
  Object.defineProperties(window,{speechSynthesis:{value:new Speech()},SpeechSynthesisUtterance:{value:class{constructor(text){this.text=text;}}}});
  window.memoryV8Probe={
   segments:()=>segments,diagnostics:()=>({h264:document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'),mediaEvents}),
   stats(){
    const c=document.querySelector('#call');
    const videos=[...c.querySelectorAll('video.film')];
    const v=videos.find(x=>x.dataset.front==='true'&&x.dataset.ready==='true');
    const canvas=c.querySelector('canvas.film[data-renderer="h264-wasm"]');
    const activeCanvas=canvas?.dataset.front==='true'&&canvas?.dataset.ready==='true'?canvas:null;
    const media=activeCanvas??v;
    return {screen:c.dataset.screen,portrait:c.dataset.portrait,clip:c.dataset.clip,audio:c.dataset.audio,w:media?.videoWidth??0,h:media?.videoHeight??0,time:media?.currentTime??0,frames:videoFrames,displayFrames:rafFrames,recordedStarts,decodedAudios,audioNonzero,speechRevision:c.dataset.speechRevision,preload:v?.preload??null,canvasWidth:canvas?.width??0,canvasHeight:canvas?.height??0,heap:Number(canvas?.dataset.decoderHeap||0),
     transport:activeCanvas?'wasm-i420':v?.currentSrc.includes('/__verified-v8-video/')?'verified-range':v?.currentSrc.startsWith('blob:')?'blob':v?.currentSrc?'url':'none',slots:Number(c.dataset.videoSlots||0),live:live.size,peak,videoSources:videos.filter(v=>v.getAttribute('src')||v.srcObject).length,mic:!!mic};
   },
   speak(text){
    if(!mic?.onresult)return false;
    mic.onspeechstart?.();
    const results=Array.from({length:++index});
    results[index-1]=Object.assign([{transcript:text,confidence:1}],{isFinal:true});
    mic.onresult({resultIndex:index-1,results});mic.onspeechend?.();return true;
   }
  };
 },{night:deviceName==='iPhone SE',bare:mode==='bare-loop'});
 const bare=mode==='bare-loop';
 await page.goto('http://127.0.0.1:'+server.address().port+'/'+(bare?'bare-probe.html':''),{waitUntil:'domcontentloaded'});
 const frame=bare?page:page.frameLocator('iframe'), call=frame.locator('#call');
 const stats=()=>call.evaluate(()=>window.memoryV8Probe.stats());
 startup.push({t:0,...pss(),...await stats()});const started=performance.now();startupTimer=setInterval(()=>{try{startup.push({t:(performance.now()-started)/1000,...pss()});}catch{}},250);
 if(bare)await call.evaluate((c,path)=>{const v=c.querySelector('video');v.src=path;return v.play();},'/media-v8-1080/neural-packs/v8/mira-2/state-'+listen+'.mp4');
 else await frame.locator('#answer').tap();
 await expect(call).toHaveAttribute('data-screen','active',{timeout:15000});
 await expect.poll(async()=>{const p=await stats();return [p.clip,p.w,p.h];},{timeout:20000}).toEqual([listen,1080,1920]);
 const profiling=process.env.V8_PROFILING==='1';
 const take=profiling?startMemoryProfiler(page,call,out,arm,pss):null;
 if(take){
  await take(0);
  await page.screenshot({path:join(out,arm+'-call-viewport.png'),scale:'device'});
 }else await page.screenshot({path:join(out,arm+'-call-viewport.png'),scale:'device'});
 const checkpoints=[300,600];
 epoch=performance.now();
 clearInterval(startupTimer);startupTimer=null;const start=pss();
 const initial=await stats();framesStart=initial.frames;displayStart=initial.displayFrames;
 samples.push({t:0,...start,...initial});
 const reactions=['Нарешті вдалося!','Сьогодні мені дуже сумно','Ого, це несподівано!','Розкажи жарт'];
 let next=2500, lastSample=0;
 while(performance.now()-epoch<seconds*1000){
  const elapsed=performance.now()-epoch,p=await stats();
  if(take&&checkpoints.length&&elapsed>=checkpoints[0]*1000)await take(checkpoints.shift());
  assert.equal(p.screen,'active','Call exited before the soak finished');assert.equal(p.portrait,'mira-2');assert(p.slots<=1);maxSlots=Math.max(maxSlots,p.slots);
  assert(!crash,'WebKit page crashed');
  renderedFrames=Math.max(renderedFrames,p.frames);
  maxLiveUrls=Math.max(maxLiveUrls,p.peak);maxVideo=Math.max(maxVideo,p.videoSources);
  if(p.w>0){assert.equal(p.preload,'metadata');assert.equal(p.w,1080);assert.equal(p.h,1920);observed.add(p.clip);transports.add(p.transport);maxSlots=Math.max(maxSlots,p.slots);}
  if(elapsed-lastSample>=1000){
   samples.push({t:elapsed/1000,...pss(),...p});lastSample=elapsed;
  }
  if(mode==='preview-switch'&&elapsed>=next&&p.clip===listen&&p.audio==='idle'){
   const text=deviceName==='iPhone SE'?reactions[turns%2===0?0:3]:reactions[turns%reactions.length];
   if(await call.evaluate((_,words)=>window.memoryV8Probe.speak(words),text)){turns++;next+=12000;}
  }
  await page.waitForTimeout(170);
 }
 end={t:(performance.now()-epoch)/1000,...pss(),...await stats()};samples.push(end);renderedFrames=end.frames;displayFrames=end.displayFrames-displayStart;recordedStarts=end.recordedStarts;
 if(take)await take(seconds);
 assert(observed.has(listen),'Missing active clip');if(mode==='preview-switch'){assert(observed.size>=2,'No switches');assert(turns>=2,'No turns');}else assert.equal(turns,0);
 assert.equal(appErrors.length,0,appErrors.join('\n'));
 assert([...hits.keys()].every(p=>p.includes('/mira-2/')),'Disabled portrait video request');
 await page.screenshot({path:join(out,arm+'-end-viewport.png'),scale:'device'});
 segments=await call.evaluate(()=>window.memoryV8Probe.segments());
 if(bare){await call.evaluate(c=>{const v=c.querySelector('video');v.pause();v.removeAttribute('src');v.load();});}else{
 const endButton=frame.locator('#end');
 if(!await endButton.isVisible())await frame.locator('#surface').tap();
 await expect(endButton).toBeVisible();await endButton.tap();
 await expect(call).toHaveAttribute('data-screen','ended');
 await expect.poll(async()=>{const q=await stats();return [q.live,q.videoSources,q.slots];}).toEqual([0,0,0]);}
 assert.deepEqual([...transports],['url']);
 assert(maxSlots===1&&maxVideo===1&&maxLiveUrls===0);
 assert(peakActivePaths<=1);
 // Diagnostic control only. Keep gate thresholds untouched and report actual FPS/PSS regardless.

}catch(e){failure=String(e);await page.screenshot({path:join(out,arm+'-failure.png'),scale:'device'}).catch(()=>{});}
finally{
 clearInterval(startupTimer);
 const decoder=failure?await page.frames()[1]?.evaluate(()=>window.memoryV8Probe?.diagnostics()).catch(()=>null):undefined;
 let cgroupMemoryEvents;
 try{cgroupMemoryEvents=readFileSync('/sys/fs/cgroup/memory.events','utf8').trim();}catch{}
 const report={platform:process.platform,memoryMetric:'summed RSS bytes, not Linux PSS',mode,segments,decoder,networkFailures,cgroupMemoryEvents,device:deviceName,arm,physicalDevice:false,browser:browser.version(),fixture:'macOS Apple WebKit viewport emulation; not physical iOS nor release acceptance. Diagnostic matched 30fps source: bare native loop vs full preview loop vs preview switches. No JS decoded frames or video blobs. Not release acceptance.',
  seconds,acceptanceRun:false,limit:30_000_000,turns,useWasm,nativeDirect,sourceFps:30,displayFrames,recordedStarts,peakActivePaths,startup,mediaEventsServer,peakDeltaBytes:samples.length?Math.max(...samples.map(s=>s.bytes))-samples[0].bytes:null,renderedFrames:renderedFrames-framesStart,maxLiveUrls,maxVideo,maxSlots,transports:[...transports],observed:[...observed],hits:Object.fromEntries(hits),appErrors,crash,failure,
  memoryDeltaBytes:end?samples.at(-1).bytes-samples[0].bytes:null,samples};
 await writeFile(join(out,arm+'.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({...report,samples:undefined}));
 await browser.close();await new Promise(r=>server.close(r));
}
if(failure)process.exitCode=1;
