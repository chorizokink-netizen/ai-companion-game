import {webkit,devices,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {createReadStream,readFileSync,readdirSync,statfsSync} from 'node:fs';
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import assert from 'node:assert/strict';
import {startMemoryProfiler,captureNativeFrame} from './profile-memory-v8-call.mjs';

const [site,deviceName,dest,arm='after']=process.argv.slice(2);
assert(site&&dest&&['iPhone 13','iPhone SE'].includes(deviceName)&&['before','after'].includes(arm));
const useWasm=false;const nativeDirect=true;const probeAudio=process.env.V8_MUX_AUDIO_PROBE==='1';
const seconds=Number(process.env.V8_SOAK_SECONDS??1200);
const width=process.env.V8_ADAPTIVE_SE==='1'&&deviceName==='iPhone SE'?Number(process.env.V8_SE_WIDTH??360):1080,height=width*16/9;
assert(Number.isInteger(seconds)&&seconds>=25);
const root=resolve(site), out=resolve(dest);
await mkdir(out,{recursive:true});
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
function pss(){
 const rows=[];
 for(const pid of readdirSync('/proc').filter(x=>/^\d+$/.test(x))){
  try{
   const status=readFileSync('/proc/'+pid+'/status','utf8');
   const name=/^Name:\s*(\S+)/m.exec(status)?.[1];
   if(!/^(?:MiniBrowser|WPEWebProcess|WPENetworkProce|WPEWPEService|WebKitWebProces|WebKitNetworkPr)$/.test(name))continue;
   const rollup=readFileSync('/proc/'+pid+'/smaps_rollup','utf8');
   const metrics={};for(const key of ['Pss','Pss_Anon','Pss_File','Pss_Shmem','Private_Clean','Private_Dirty','Shared_Clean','Shared_Dirty','Rss','Anonymous']){const match=new RegExp('^'+key+':\\s*(\\d+) kB','m').exec(rollup);metrics[key]=match?Number(match[1])*1024:null;}
   const bytes=metrics.Pss;if(Number.isFinite(bytes))rows.push({pid:Number(pid),name,bytes,metrics});
  }catch{}
 }
 assert(rows.some(p=>/WebProces/.test(p.name)),'Missing WebKit web-process PSS; cannot prove the gate');
 let shm=null;
 try{
  const {blocks,bfree,bsize}=statfsSync('/dev/shm');
  shm={usedBytes:(blocks-bfree)*bsize,capacityBytes:blocks*bsize};
 }catch{}
 return {bytes:rows.reduce((sum,row)=>sum+row.bytes,0),processes:rows,shm};
}
const browser=await webkit.launch({executablePath:process.env.V8_WEBKIT_EXECUTABLE||undefined});
const context=await browser.newContext({...devices[deviceName],locale:'uk-UA'});
const page=await context.newPage();
const hits=new Map(), appErrors=[];
let crash=false, epoch, failure=null, end;
const samples=[], observed=new Set(), networkFailures=[];
let turns=0,maxVideo=0,maxLiveUrls=0,renderedFrames=0,framesStart=0,displayFrames=0,displayStart=0,recordedStarts=0;let startup=[],startupTimer;const transports=new Set();let maxSlots=0;
page.on('crash',()=>{crash=true;});
page.on('pageerror',e=>appErrors.push(String(e)));
page.on('requestfailed',r=>{if(new URL(r.url()).pathname.endsWith('.mp4')&&networkFailures.length<20)networkFailures.push(r.failure()?.errorText??'unknown network failure');});
page.on('response',r=>{const p=new URL(r.url()).pathname;if(p.endsWith('.mp4')&&r.ok())hits.set(p,(hits.get(p)??0)+1);});
try{
 await page.addInitScript(({night,probeAudio})=>{
  if(window===parent){localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:call-memory-browser','off');return;}
  Date.prototype.getHours=()=>night?23:12;
  let mic,index=0,peak=0,videoFrames=0,rafFrames=0,videoGeneration=0,decodedAudios=0,audioNonzero=false,recordedStarts=0;const live=new Set(), mediaEvents=[], progress=new Map(), muxProof={}, dialogueEvidence=[];let contextRef,analyser,mediaSource,pcm,probeError;
  const AC=window.AudioContext||window.webkitAudioContext;
  if(probeAudio&&AC){try{const Wrapped=new Proxy(AC,{construct(target,args){const ctx=Reflect.construct(target,args);contextRef=ctx;return ctx;}});if(window.AudioContext)Object.defineProperty(window,'AudioContext',{configurable:true,value:Wrapped});else Object.defineProperty(window,'webkitAudioContext',{configurable:true,value:Wrapped});}catch(e){probeError=String(e);}const resume=AC.prototype?.resume;if(resume)AC.prototype.resume=function(...args){contextRef=this;return resume.apply(this,args);};}
  if(AC?.prototype?.decodeAudioData){const original=AC.prototype.decodeAudioData;AC.prototype.decodeAudioData=function(...args){const result=original.apply(this,args);if(result?.then)return result.then(buffer=>{decodedAudios++;const samples=buffer.getChannelData(0);for(let i=0;i<samples.length;i+=16)if(Math.abs(samples[i])>0.001){audioNonzero=true;break;}return buffer;});return result;};}
  document.addEventListener('DOMContentLoaded',()=>{const c=document.querySelector('#call');if(c)new MutationObserver(rows=>{if(rows.some(r=>r.attributeName==='data-speech-revision')&&c.dataset.speechRevision==='v8'&&c.dataset.reply==='cached')recordedStarts++;if(rows.some(r=>r.attributeName==='data-diagnostic-dialogue')&&c.dataset.diagnosticDialogue&&dialogueEvidence.length<130)try{dialogueEvidence.push({t:performance.now(),...JSON.parse(c.dataset.diagnosticDialogue)});}catch{}}).observe(c,{attributes:true});});
  function raf(){rafFrames++;requestAnimationFrame(raf);}requestAnimationFrame(raf);
  document.addEventListener('playing',event=>{const v=event.target;if(!(v instanceof HTMLVideoElement)||typeof v.requestVideoFrameCallback!=='function')return;const gen=++videoGeneration;
   if(probeAudio&&!mediaSource&&contextRef?.state==='running'&&v.currentSrc.includes('/say-'))try{mediaSource=contextRef.createMediaElementSource(v);analyser=contextRef.createAnalyser();analyser.fftSize=512;pcm=new Float32Array(512);mediaSource.connect(analyser);analyser.connect(contextRef.destination);}catch(e){probeError=String(e);}
   const tick=(now,m)=>{if(gen!==videoGeneration||v.paused||!v.getAttribute('src'))return;videoFrames++;const key=new URL(v.currentSrc,location.href).pathname.split('/').at(-1);const prior=progress.get(key)||0;if(Number.isFinite(m?.mediaTime))progress.set(key,Math.max(prior,m.mediaTime));if(key.startsWith('say-')){const q=muxProof[key]??={callbacks:0,trackCount:0,hasAudio:false,decodedBytes:0,unmuted:false,audioSamples:0,nonzero:false};q.callbacks++;q.trackCount=Math.max(q.trackCount,v.audioTracks?.length??0);q.hasAudio ||= v.webkitHasAudio===true;q.decodedBytes=Math.max(q.decodedBytes,Number(v.webkitAudioDecodedByteCount)||0);q.unmuted ||= !v.muted&&v.volume>0;if(analyser&&pcm&&!v.muted){analyser.getFloatTimeDomainData(pcm);q.audioSamples++;if(pcm.some(x=>Math.abs(x)>.001))q.nonzero=true;}}v.requestVideoFrameCallback(tick);};v.requestVideoFrameCallback(tick);},true);
  document.addEventListener('emptied',()=>{videoGeneration++;},true);
  for(const name of ['loadedmetadata','loadeddata','playing','emptied','stalled','error']){
   document.addEventListener(name,event=>{
    const v=event.target;
    if(!(v instanceof HTMLVideoElement))return;
    if(mediaEvents.length>=25)mediaEvents.shift();
    mediaEvents.push({name,clip:v.currentSrc?new URL(v.currentSrc,location.href).pathname.split('/').at(-1):null,time:v.currentTime,rate:v.playbackRate,muted:v.muted,source:v.currentSrc.startsWith('blob:')?'blob':v.currentSrc?'url':'none',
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
   diagnostics:()=>({h264:document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'),mediaEvents}),
   stats(){
    const c=document.querySelector('#call');
    const videos=[...c.querySelectorAll('video.film')];
    const v=videos.find(x=>x.dataset.front==='true'&&x.dataset.ready==='true');
    const canvas=c.querySelector('canvas.film[data-renderer="h264-wasm"]');
    const activeCanvas=canvas?.dataset.front==='true'&&canvas?.dataset.ready==='true'?canvas:null;
    const media=activeCanvas??v;
    return {screen:c.dataset.screen,portrait:c.dataset.portrait,clip:c.dataset.clip,audio:c.dataset.audio,w:media?.videoWidth??0,h:media?.videoHeight??0,time:media?.currentTime??0,seeking:media?.seeking??false,paused:media?.paused??true,readyState:media?.readyState??0,loopRecoveries:JSON.parse(c.dataset.diagnosticLoopRecovery||'[]'),frames:videoFrames,displayFrames:rafFrames,recordedStarts,decodedAudios,audioNonzero,clipProgress:Object.fromEntries(progress),muxProof,probeError,releaseBoundaries:JSON.parse(c.dataset.diagnosticReleaseBoundaries||'[]'),dialogueEvidence,speechRevision:c.dataset.speechRevision,preload:v?.preload??null,canvasWidth:canvas?.width??0,canvasHeight:canvas?.height??0,heap:Number(canvas?.dataset.decoderHeap||0),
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
 },{night:deviceName==='iPhone SE',probeAudio});
 await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'domcontentloaded'});
 const frame=page.frameLocator('iframe'), call=frame.locator('#call');
 const stats=()=>call.evaluate(()=>window.memoryV8Probe.stats());
 const listen=deviceName==='iPhone SE'?'night-listen':'listen';
 startup.push({t:0,...pss(),...await stats()});const started=performance.now();startupTimer=setInterval(()=>{try{startup.push({t:(performance.now()-started)/1000,...pss()});}catch{}},250);
 await frame.locator('#answer').tap();
 await expect(call).toHaveAttribute('data-screen','active',{timeout:15000});
 await expect.poll(async()=>{const p=await stats();return [p.clip,p.w,p.h,p.mic];},{timeout:20000}).toEqual([listen,width,height,true]);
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
  if(p.w>0){assert.equal(p.preload,'metadata');assert.equal(p.w,width);assert.equal(p.h,height);observed.add(p.clip);transports.add(p.transport);maxSlots=Math.max(maxSlots,p.slots);}
  if(elapsed-lastSample>=1000){
   samples.push({t:elapsed/1000,...pss(),...p});lastSample=elapsed;
  }
  if(elapsed>=next&&p.clip===listen&&p.audio==='idle'){
   const text=deviceName==='iPhone SE'?reactions[turns%2===0?0:3]:reactions[turns%reactions.length];
   if(await call.evaluate((_,words)=>window.memoryV8Probe.speak(words),text)){turns++;next+=12000;}
  }
  await page.waitForTimeout(170);
 }
 end={t:(performance.now()-epoch)/1000,...pss(),...await stats()};samples.push(end);renderedFrames=end.frames;displayFrames=end.displayFrames-displayStart;recordedStarts=end.recordedStarts;
 if(take)await take(seconds);
 assert(observed.has(listen)&&observed.size>=2,'No real listening-to-reaction transitions at selected native tier');
 assert(turns>=(seconds===1200?100:Math.max(2,Math.floor(seconds/12)-3)),'The call did not exercise enough turns');
 assert.equal(appErrors.length,0,appErrors.join('\n'));
 assert([...hits.keys()].every(p=>p.includes('/mira-2/')&&p.includes('media-v8-'+width+'/')),'Disabled portrait video request');
 await page.screenshot({path:join(out,arm+'-end-viewport.png'),scale:'device'});
 const endButton=frame.locator('#end');
 if(!await endButton.isVisible())await frame.locator('#surface').tap();
 await expect(endButton).toBeVisible();
 await endButton.tap();
 await expect(call).toHaveAttribute('data-screen','ended');
 await expect.poll(async()=>{const s=await stats();return [s.live,s.videoSources,s.slots];}).toEqual([0,0,0]);
 assert.deepEqual([...transports],['url'],'Native direct HTTP required');
 assert(maxSlots===1&&maxVideo===1&&maxLiveUrls===0,'One sourced element; no video blob or alternate slot');
 assert(peakActivePaths<=1,'Concurrent requests for different clips');
 assert(displayFrames>=seconds*30,'UI animation callbacks below 30/s');
 // 30fps derivatives are newly sampled analytic frames; count native presentation callbacks, not rAF.
 assert(recordedStarts>=1&&end.decodedAudios===0,'Mux native path did not present a recording or allocated separate decoded audio');
 assert(renderedFrames-framesStart>=end.t*(deviceName==='iPhone 13'?29.5:24),'Native presentation below near-real-time 30fps (day) or night profile source cadence');
 const intro=deviceName==='iPhone SE'?'say-intro-night.mp4':'say-intro-day.mp4';
 assert((end.clipProgress?.[intro]??0)>=3.0,'Exact recorded greeting did not show full speech at native presentation');
 assert((end.clipProgress?.['say-rich-mira-joy-01.mp4']??0)>=4.05,'Rich recorded reply froze or did not present through end');
 for(const name of [intro,'say-rich-mira-joy-01.mp4']){const proof=end.muxProof?.[name];assert(proof?.unmuted,'Native mux video was not unmuted: '+name);if(probeAudio)assert(proof.nonzero,'No actual nonzero analyzed native audio: '+name+' '+end.probeError);else assert(proof.trackCount>0||proof.hasAudio||proof.decodedBytes>0,'Native audio-track signal unavailable: '+name);}
 if(seconds===1200||process.env.V8_SMOKE_PEAK_GATE==='1'){
  assert(end.bytes-start.bytes<=30_000_000,'Final PSS growth exceeds 30 MB');
  assert(Math.max(...samples.map(s=>s.bytes))-start.bytes<=30_000_000,'Peak PSS growth exceeds 30 MB');
  assert(startup.length>0&&Math.max(...startup.concat(samples).map(s=>s.bytes))-startup[0].bytes<=30_000_000,'Answer-to-end PSS peak exceeds 30 MB');
 }

}catch(e){failure=String(e);await page.screenshot({path:join(out,arm+'-failure.png'),scale:'device'}).catch(()=>{});}
finally{
 clearInterval(startupTimer);
 const decoder=await page.frames()[1]?.evaluate(()=>window.memoryV8Probe?.diagnostics()).catch(()=>null);
 let cgroupMemoryEvents;
 try{cgroupMemoryEvents=readFileSync('/sys/fs/cgroup/memory.events','utf8').trim();}catch{}
 const report={decoder,networkFailures,cgroupMemoryEvents,device:deviceName,arm,physicalDevice:false,browser:browser.version(),fixture:'Diagnostic packet-copy mux of exact existing 30fps video and AAC, immutable source hashes, one native video/audio clock. Optional analyzer arm explicitly labeled; no separate audio buffer decode from app. Not production approval.',
  seconds,width,height,releaseBoundary:process.env.V8_RELEASE_BOUNDARY==='1'||(width<1080&&process.env.V8_SE_RELEASE_BOUNDARY==='1'),releaseBoundaryEvidence:end?.releaseBoundaries??samples.at(-1)?.releaseBoundaries,loopRecoveryEvidence:end?.loopRecoveries??samples.at(-1)?.loopRecoveries,easedDiagnostic:process.env.V8_EASED_PHONEME_DIAGNOSTIC==='1',acceptanceRun:seconds===1200,limit:30_000_000,turns,useWasm,nativeDirect,sourceFps:30,probeAudio,muxAudioProof:end?.muxProof??samples.at(-1)?.muxProof,probeError:end?.probeError??samples.at(-1)?.probeError,dialogueEvidence:end?.dialogueEvidence??samples.at(-1)?.dialogueEvidence,displayFrames,recordedStarts,clipProgress:end?.clipProgress??samples.at(-1)?.clipProgress,peakActivePaths,startup,mediaEventsServer,fullPeakDeltaFromPreAnswerBytes:startup.length?Math.max(...startup.concat(samples).map(s=>s.bytes))-startup[0].bytes:null,peakDeltaBytes:samples.length?Math.max(...samples.map(s=>s.bytes))-samples[0].bytes:null,renderedFrames:renderedFrames-framesStart,maxLiveUrls,maxVideo,maxSlots,transports:[...transports],observed:[...observed],hits:Object.fromEntries(hits),appErrors,crash,failure,
  memoryDeltaBytes:end?samples.at(-1).bytes-samples[0].bytes:null,samples};
 await writeFile(join(out,arm+'.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({...report,samples:undefined}));
 await browser.close();await new Promise(r=>server.close(r));
}
if(failure)process.exitCode=1;
