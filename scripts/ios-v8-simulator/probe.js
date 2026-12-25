if (!location.pathname.endsWith('/bare-native.html') && !location.pathname.endsWith('/mse-native.html')) {
// iOS Simulator diagnostic: same app fixture, synthetic recognition/system voice, native video.
(({night})=>{
  if(window===parent){localStorage.setItem('tykho:age','true');localStorage.setItem('tykho:call-memory-browser','off');localStorage.setItem('tykho:video-handheld-v1',__MIRA_FLAT__?'off':'on');return;}
  Date.prototype.getHours=()=>night?23:12;
  const diag=(kind,data={})=>{try{window.webkit.messageHandlers.probe.postMessage({kind,wallMs:Date.now(),...data});}catch{}};
  addEventListener('error',e=>diag('page_diagnostic',{event:'error',message:String(e.message||e.target?.src||e.target?.href||''),line:e.lineno||0}),true);
  addEventListener('unhandledrejection',e=>diag('page_diagnostic',{event:'unhandledrejection',message:String(e.reason)}));
  let mic,index=0,peak=0,videoFrames=0,rafFrames=0,videoGeneration=0,decodedAudios=0,audioNonzero=false,recordedStarts=0;const live=new Set(), mediaEvents=[], progress=new Map(), muxProof={};
  const AC=window.AudioContext||window.webkitAudioContext;
  if(AC?.prototype?.decodeAudioData){const original=AC.prototype.decodeAudioData;AC.prototype.decodeAudioData=function(...args){const result=original.apply(this,args);if(result?.then)return result.then(buffer=>{decodedAudios++;const samples=buffer.getChannelData(0);for(let i=0;i<samples.length;i+=16)if(Math.abs(samples[i])>0.001){audioNonzero=true;break;}return buffer;});return result;};}
  document.addEventListener('DOMContentLoaded',()=>{const c=document.querySelector('#call');if(c)new MutationObserver(rows=>{if(rows.some(r=>r.attributeName==='data-speech-revision')&&c.dataset.speechRevision==='v8'&&c.dataset.reply==='cached')recordedStarts++;}).observe(c,{attributes:true});});
  function raf(){rafFrames++;requestAnimationFrame(raf);}requestAnimationFrame(raf);
  document.addEventListener('playing',event=>{const v=event.target;if(!(v instanceof HTMLVideoElement)||typeof v.requestVideoFrameCallback!=='function')return;const gen=++videoGeneration;const tick=(now,m)=>{if(gen!==videoGeneration||v.paused||!v.getAttribute('src'))return;videoFrames++;const key=new URL(v.currentSrc,location.href).pathname.split('/').at(-1);const prior=progress.get(key)||0;if(Number.isFinite(m?.mediaTime))progress.set(key,Math.max(prior,m.mediaTime));if(key.startsWith('say-')){const q=muxProof[key]??={callbacks:0,trackCount:0,hasAudio:false,decodedBytes:0,unmuted:false};q.callbacks++;q.trackCount=Math.max(q.trackCount,v.audioTracks?.length??0);q.hasAudio ||= v.webkitHasAudio===true;q.decodedBytes=Math.max(q.decodedBytes,Number(v.webkitAudioDecodedByteCount)||0);q.unmuted ||= !v.muted&&v.volume>0;}v.requestVideoFrameCallback(tick);};v.requestVideoFrameCallback(tick);},true);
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
   diagnostics:()=>({h264:document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'),mediaEvents}),
   stats(){
    const c=document.querySelector('#call');
    const videos=[...c.querySelectorAll('video.film')];
    const v=videos.find(x=>x.dataset.front==='true'&&x.dataset.ready==='true');
    const canvas=c.querySelector('canvas.film[data-renderer="h264-wasm"]');
    const activeCanvas=canvas?.dataset.front==='true'&&canvas?.dataset.ready==='true'?canvas:null;
    const media=activeCanvas??v;
    return {screen:c.dataset.screen,portrait:c.dataset.portrait,clip:c.dataset.clip,handheld:c.dataset.videoHandheld,audio:c.dataset.audio,w:media?.videoWidth??0,h:media?.videoHeight??0,time:media?.currentTime??0,seeking:media?.seeking??false,paused:media?.paused??true,readyState:media?.readyState??0,loopRecoveries:JSON.parse(c.dataset.diagnosticLoopRecovery||'[]'),frames:videoFrames,displayFrames:rafFrames,recordedStarts,decodedAudios,audioNonzero,clipProgress:Object.fromEntries(progress),muxProof,speechRevision:c.dataset.speechRevision,preload:v?.preload??null,canvasWidth:canvas?.width??0,canvasHeight:canvas?.height??0,heap:Number(canvas?.dataset.decoderHeap||0),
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
 })({night:__MIRA_NIGHT__});
if(window===parent){
 const send=(kind,data={})=>window.webkit.messageHandlers.probe.postMessage({kind,wallMs:Date.now(),...data});
 const seconds=__MIRA_SECONDS__;
 const width=__MIRA_NIGHT__?__MIRA_SE_WIDTH__:1080,height=width*16/9;
 let epoch,initial,turns=0,next=2500,last=0,windowStart=0,windowFrames=0,fpsWindows=[],stopped=false,seen=new Set(),maxSlots=0,maxVideo=0,maxBlob=0,frame,call;
 const reactions=['Нарешті вдалося!','Сьогодні мені дуже сумно','Ого, це несподівано!','Розкажи жарт'];
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 async function run(){
  const deadline=performance.now()+120000;let initialized=false,lastReadyLog=0;
  while(performance.now()<deadline){
   frame=document.querySelector('iframe');
   try{
    const doc=frame?.contentDocument;call=doc?.querySelector('#call');const answer=doc?.querySelector('#answer');
    const ready={document:doc?.readyState??null,screen:call?.dataset.screen??null,portrait:call?.dataset.portrait??null,packVersion:call?.dataset.packVersion??null,hasAnswerHandler:typeof answer?.onclick==='function',probe:Boolean(frame?.contentWindow?.memoryV8Probe)};
    if(performance.now()-lastReadyLog>=3000){send('startup_wait',{ready});lastReadyLog=performance.now();}
    if(ready.portrait==='mira-2'&&ready.packVersion==='8'&&ready.screen==='incoming'&&ready.hasAnswerHandler&&ready.probe){initialized=true;break;}
   }catch{}
   await sleep(200);
  }
  if(!initialized)throw Error('Game did not initialize exact Mira 2 V8/answer handler');
  const stats=()=>frame.contentWindow.memoryV8Probe.stats();
  send('incoming',{stats:stats(),viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio}});
  // Give the native pre-answer process sampler time to observe the incoming screen.
  await sleep(5000);
  send('answer');
  // Emit the boundary before synchronously invoking any media allocation.
  await sleep(100);
  frame.contentDocument.querySelector('#answer').click();
  const frameDeadline=performance.now()+65000;let lastFrameLog=0;
  while(performance.now()<frameDeadline){
   const p=stats();if(p.screen==='active'&&p.w===width&&p.h===height&&p.mic){initial=p;break;}
   if(performance.now()-lastFrameLog>=3000){send('first_frame_wait',{stats:p,diagnostics:frame.contentWindow.memoryV8Probe.diagnostics()});lastFrameLog=performance.now();}
   await sleep(200);
  }
  if(!initial)throw Error('No first native tier frame after initialized answer');
  epoch=performance.now();windowFrames=initial.frames;send('active',{stats:initial});
  while(performance.now()-epoch<seconds*1000){
   const elapsed=performance.now()-epoch,p=stats();
   if(p.screen!=='active'||p.portrait!=='mira-2')throw Error('Unexpected screen/portrait');
   maxSlots=Math.max(maxSlots,p.slots);maxVideo=Math.max(maxVideo,p.videoSources);maxBlob=Math.max(maxBlob,p.peak);
   if(p.slots>1||p.videoSources>1||p.peak>0||p.canvasWidth||p.canvasHeight)throw Error('Multiple, blob, or canvas media');
   if(p.w>0){if(p.w!==width||p.h!==height||p.preload!=='metadata'||p.transport!=='url')throw Error('Incorrect native source');seen.add(p.clip);}
   if(elapsed-windowStart>=10000){fpsWindows.push({start:windowStart/1000,end:elapsed/1000,fps:(p.frames-windowFrames)*1000/(elapsed-windowStart)});windowStart=elapsed;windowFrames=p.frames;}
   if(elapsed-last>=1000){send('sample',{t:elapsed/1000,stats:p});last=elapsed;}
   if(elapsed>=next&&p.clip===(true&&__MIRA_NIGHT__?'night-listen':'listen')&&p.audio==='idle'){
    if(frame.contentWindow.memoryV8Probe.speak(__MIRA_NIGHT__?reactions[turns%2===0?0:3]:reactions[turns%reactions.length])){turns++;next+=12000;}
   }
   await sleep(100);
  }
  const end=stats(),elapsed=(performance.now()-epoch)/1000;
  send('result',{elapsed,seconds,turns,width,height,fpsWindows,frameCallbacks:end.frames-initial.frames,uiCallbacks:end.displayFrames-initial.displayFrames,maxSlots,maxVideo,maxBlob,handheld:end.handheld,seen:[...seen],recordedStarts:end.recordedStarts,clipProgress:end.clipProgress,muxProof:end.muxProof,audioNonzero:end.audioNonzero,decodedAudios:end.decodedAudios,stats:end});
  frame.contentDocument.querySelector('#end').click();await sleep(2000);send('ended',{stats:stats()});
 }
 addEventListener('DOMContentLoaded',()=>run().catch(e=>send('error',{error:String(e),stack:String(e.stack)})),{once:true});
}

}
