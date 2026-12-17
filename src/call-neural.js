// The renderer is opt-in. The only media sent is the synthesized companion
// WAV; user microphone, camera and transcript stay in their existing paths.
const videoMime='application/vnd.apple.mpegurl';
const wavLimit=2_000_000;
const replyWaitMs=4200;
const callIdPattern=/^[A-Za-z0-9_-]{12,96}$/;
const hlsPath=/\.m3u8$/iu;

function secureUrl(raw,base){
 const url=new URL(raw,base);
 if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error('Use HTTPS without embedded credentials');
 return url;
}
export function neuralSettings(address,pairing,gender){
 const input=String(address??'').trim();
 if(!input)return null;
 const endpoint=secureUrl(input),token=String(pairing??'').trim();
 if(hlsPath.test(endpoint.pathname)&&!token)return {mode:'feed',endpoint:endpoint.href,gender};
 if(endpoint.search||hlsPath.test(endpoint.pathname)||!/^[!-~]{12,160}$/.test(token))throw Error('Invalid neural pairing');
 return {mode:'paired',endpoint:endpoint.href.replace(/\/+$/u,''),token};
}
function mediaUrl(raw,base){
 if(typeof raw!=='string'||raw.length>2048)throw Error('Missing media URL');
 const url=secureUrl(raw,base+'/');
 if(url.origin!==new URL(base).origin||(!hlsPath.test(url.pathname)&&!url.pathname.endsWith('.mp4')))throw Error('Unexpected media origin or format');
 return url.href;
}
function cancelIn(ms,signal){
 const ctrl=new AbortController();
 const cancel=()=>ctrl.abort();
 const timer=setTimeout(cancel,ms);
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 return {signal:ctrl.signal,clear(){clearTimeout(timer);signal?.removeEventListener('abort',cancel)}};
}
const wait=(ms,signal)=>new Promise(resolve=>{
 const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
 const timer=setTimeout(finish,ms);
 if(signal.aborted)finish();else signal.addEventListener('abort',finish,{once:true});
});
async function waitForNeuralIdle(session,signal){
 if(!session.check)return !signal.aborted;
 const deadline=cancelIn(9000,signal);
 try{
  while(!deadline.signal.aborted){
   if(await session.check(deadline.signal))return true;
   await wait(250,deadline.signal);
  }
  return false;
 }catch{return false}finally{deadline.clear()}
}
export function isNeuralWave(wave){
 if(!(wave instanceof ArrayBuffer)||wave.byteLength<44||wave.byteLength>wavLimit)return false;
 const view=new DataView(wave);
 return view.getUint32(0)===0x52494646&&view.getUint32(8)===0x57415645;
}

export async function connectNeural(config,gender,{signal,fetchImpl=globalThis.fetch}={}){
 if(!config||signal?.aborted)return null;
 if(config.mode==='feed')return config.gender===gender?{playlist:config.endpoint,dispose(){}}:null;
 const base=config.endpoint;
 const request=(path,options={})=>fetchImpl(base+path,{mode:'cors',credentials:'omit',cache:'no-store',
  redirect:'error',referrerPolicy:'no-referrer',...options,headers:{Authorization:'Bearer '+config.token,...options.headers}});
 const deadline=cancelIn(9000,signal);
 let root,disposed=false;
 const dispose=()=>{
  if(disposed||!root)return;
  disposed=true;
  void request(root,{method:'DELETE',keepalive:true}).catch(()=>{});
 };
 try{
  const res=await request('/sessions',{method:'POST',signal:deadline.signal,
   body:JSON.stringify({avatar:gender==='male'?'marko':'mira'}),headers:{'Content-Type':'application/json'}});
  if(!res.ok)throw Error('Neural renderer unavailable');
  const session=await res.json();
  if(!callIdPattern.test(session.id))throw Error('Unexpected session ID');
  root='/sessions/'+session.id;
  if(deadline.signal.aborted)throw Error('Closed neural session');
  const playlist=mediaUrl(session.playlistUrl,base);
  return {playlist,dispose,async check(signal){
   const response=await request(root,{signal});
   return response.ok&&(await response.json()).ready===true;
  },async prepare(wave,signal){
   if(disposed||signal?.aborted||!isNeuralWave(wave))return null;
   const res=await request(root+'/audio',{method:'POST',body:wave,signal,headers:{'Content-Type':'audio/wav'}});
   if(!res.ok)throw Error('Neural audio unavailable');
   const clip=await res.json();
   return mediaUrl(clip.clipUrl,base);
  }};
 }catch(error){dispose();throw error}finally{deadline.clear()}
}

// Native HLS on Safari and any platform that exposes it. The optional MSE
// library is never imported by the default/non-neural call path.
export async function playNeuralMedia(video,url,{signal,rate=1,timeout=9000,fromStart=false,repeat=false,onLoss=()=>{}}={}){
 if(!video||signal?.aborted)return null;
 const deadline=cancelIn(timeout,signal);
 let hls,frameTimer,progressTimer,frameHandle,finished=false,ready=false;
 let resolveStart;
 const first=new Promise(resolve=>{resolveStart=resolve});
 const primary=new URL(url);
 const listeners=[];
 const watch=(event,listener)=>{video.addEventListener(event,listener);listeners.push([event,listener]);};
 const forceMute=()=>{
  // Native HLS and MSE can detach/reattach the selected audio track while
  // loading. The existing Web Audio player, not the video, owns voice output.
  video.defaultMuted=true;
  if(!video.muted)video.muted=true;
  if(video.volume!==0)video.volume=0;
 };
 const stop=()=>{
  if(finished)return;
  finished=true;clearTimeout(frameTimer);clearInterval(progressTimer);
  if(frameHandle!==undefined)video.cancelVideoFrameCallback?.(frameHandle);
  deadline.signal.removeEventListener('abort',stop);deadline.clear();
  signal?.removeEventListener('abort',stop);
  for(const [event,listener] of listeners)video.removeEventListener(event,listener);
  hls?.destroy();video.pause();video.removeAttribute('src');video.load();forceMute();
  if(ready)onLoss();else resolveStart(null);
 };
 let lastTime=-1,lastProgress=0;
 function playing(){
  if(ready||finished||!video.videoWidth||video.paused)return;
  forceMute();ready=true;
  deadline.signal.removeEventListener('abort',stop);deadline.clear();
  lastTime=video.currentTime;lastProgress=performance.now();
  progressTimer=setInterval(()=>{
   forceMute();
   if(Math.abs(video.currentTime-lastTime)>.016){lastTime=video.currentTime;lastProgress=performance.now()}
   else if(performance.now()-lastProgress>2500)stop();
  },250);
  resolveStart({stop,elapsed:()=>Math.max(0,video.currentTime-(video.seekable?.length?video.seekable.start(0):0))});
 }
 function afterPlaying(){
  if(frameHandle!==undefined||ready||finished)return;
  if(typeof video.requestVideoFrameCallback==='function')frameHandle=video.requestVideoFrameCallback(playing);
  // Older WebKit: the `playing` event already means playback left buffering.
  frameTimer=setTimeout(playing,frameHandle===undefined?16:200);
 }
 deadline.signal.addEventListener('abort',stop,{once:true});
 signal?.addEventListener('abort',stop,{once:true});
 forceMute();video.playsInline=true;
 video.crossOrigin='anonymous';video.loop=false;
 watch('volumechange',forceMute);watch('loadedmetadata',forceMute);
 watch('playing',afterPlaying);watch('error',stop);
 watch('ended',()=>{
  if(!repeat||finished){stop();return;}
  // HLS/MSE engines don't all honor the HTML loop attribute for a VOD.
  // Rewind the completed idle shot explicitly; the talk clip still ends.
  try{video.currentTime=video.seekable?.length?video.seekable.start(0):0;
   lastProgress=performance.now();void video.play().catch(stop);
  }catch{stop();}
 });
 if(fromStart)watch('loadedmetadata',()=>{
  try{const start=video.seekable?.length?video.seekable.start(0):0;
   if(Math.abs(video.currentTime-start)>.025)video.currentTime=start;
  }catch{}
 });
 try{
  if(!hlsPath.test(primary.pathname)||video.canPlayType(videoMime)){
   video.src=url;video.playbackRate=rate;forceMute();
   void video.play().catch(stop);
  }else{
   const {default:Hls}=await import('hls.js/light');
   if(finished)return null;
   if(!Hls.isSupported())throw Error('No HLS support');
   hls=new Hls({progressive:true,startPosition:fromStart?0:-1,liveSyncDurationCount:2,maxLiveSyncPlaybackRate:1.04,
    fetchSetup:(context,init)=>{
     try{
      if(secureUrl(context.url).origin!==primary.origin)throw Error('Unexpected media origin');
      return new Request(context.url,{...init,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
     }catch(error){return Promise.reject(error);}
    }});
   hls.on(Hls.Events.ERROR,(_,error)=>{if(error.fatal)stop()});
   hls.on(Hls.Events.MANIFEST_PARSED,()=>{video.playbackRate=rate;forceMute();void video.play().catch(stop)});
   hls.loadSource(url);hls.attachMedia(video);
  }
 }catch{stop()}
 return first;
}

export function createNeuralReceiver({idle,clip,config,gender,onState=()=>{},connect=connectNeural,play=playNeuralMedia}){
 const ctrl=new AbortController();
 let status='connecting',session,clipRun,retryAt=0,heartbeat,lost=false,disposed=false;
 const mediaCtrl=new AbortController();
 const mediaSignal=AbortSignal.any([ctrl.signal,mediaCtrl.signal]);
 const dispose=()=>{if(session&&!disposed){disposed=true;session.dispose();}};
 const update=next=>{status=next;if(!ctrl.signal.aborted)onState(next)};
 void (async()=>{
  try{
   session=await connect(config,gender,{signal:ctrl.signal});
   if(ctrl.signal.aborted){dispose();return;}
   if(!session){update('fallback');return;}
   const lose=()=>{if(lost||ctrl.signal.aborted)return;lost=true;clearInterval(heartbeat);update('fallback');mediaCtrl.abort();clipRun?.abort();dispose();};
   if(!await waitForNeuralIdle(session,mediaSignal)){lose();return;}
   const source=await play(idle,session.playlist,{signal:mediaSignal,repeat:Boolean(session.prepare),onLoss:lose});
   if(ctrl.signal.aborted)return;
   if(!source){lose();return;}
   update('ready');
   if(session.check)heartbeat=setInterval(async()=>{
    const check=cancelIn(1800,mediaSignal);
    try{if(!await session.check(check.signal))lose();}catch{lose();}finally{check.clear();}
   },3500);
  }catch{update('fallback')}
 })();
 return {
  // A non-ready renderer never queues or delays local speech. For a renderer
  // that was ready, give it one short bounded window and keep the same WAV
  // and existing Web Audio clock regardless of video failure.
  canPrepare:()=>!ctrl.signal.aborted&&status==='ready'&&Boolean(session?.prepare)&&performance.now()>retryAt,
  prepare(wave,{rate=1,signal}={}){
   if(!this.canPrepare()||!isNeuralWave(wave))return null;
   clipRun?.abort();
   const deadline=cancelIn(replyWaitMs,signal?AbortSignal.any([signal,ctrl.signal]):ctrl.signal);
   const clipCtrl=new AbortController(),run={abort:()=>clipCtrl.abort()};
   clipRun=run;
   const mediaSignal=AbortSignal.any([clipCtrl.signal,deadline.signal,ctrl.signal]);
   return (async()=>{
    let tracking;
    const finish=()=>{clearInterval(tracking);const current=clipRun===run;if(current)clipRun=null;clipCtrl.abort();deadline.clear();if(current&&status==='speaking')update('ready');};
    try{
     const url=await session.prepare(wave,mediaSignal);
     if(!url||mediaSignal.aborted){if(!clipCtrl.signal.aborted)retryAt=performance.now()+8000;finish();return null;}
     const playback=await play(clip,url,{rate,signal:mediaSignal,timeout:replyWaitMs,fromStart:true,onLoss:finish});
     if(!playback||mediaSignal.aborted||(playback.elapsed?.()??0)>.12){if(!clipCtrl.signal.aborted)retryAt=performance.now()+8000;finish();return null;}
     deadline.clear();
     update('speaking');
     return {finish,elapsed:playback.elapsed,align(clock){
      if(!playback.elapsed)return;
      let outOfSync=0;
      tracking=setInterval(()=>{
       if(Math.abs(playback.elapsed()-clock())>.15){if(++outOfSync>=2)finish();}
       else outOfSync=0;
      },125);
     }};
    }catch{if(!clipCtrl.signal.aborted)retryAt=performance.now()+8000;finish();return null;}
   })();
  },
  stop(){clearInterval(heartbeat);ctrl.abort();clipRun?.abort();dispose();},
 };
}
