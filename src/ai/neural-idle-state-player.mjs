import {makeIdleMotion,neutralMotion,transitionGain} from "./neural-idle-motion.mjs";
import {makeReactionPrimer} from "./neural-idle-reaction-primer.mjs";
const fps=25, frames=1500;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const due=(ranges,local)=>ranges.some(([a,b])=>local>=a&&local<=b);
const signalTime=()=>performance.now();

export function safeIdleFrame(mediaTime,ranges,closures){
 const n=((Math.round(mediaTime*fps)%frames)+frames)%frames;
 return due(ranges,n)&&!closures.some(c=>{const d=Math.abs(n-c);return Math.min(d,frames-d)<=5});
}

// incoming video changes only after the actual decoded frame draws. "paint" is the
// next composition opportunity after draw, not a loadedmetadata/play() timestamp.
export function makeIdleStatePlayer({videos,compositor,seed,ranges,closures,setState,onPaint=()=>{},night=false,enableMotion=true,fastReaction=true}){
 const started=signalTime(),motion=makeIdleMotion(seed);
 let active, frameHandle, transitionAt=null, epoch=0, closing=false, busy=false;
 let lastFrame, stage, cutAt=0, lastDrawStamp=0, listenStarted=0, returnedListen=false;
 const subscriptions=new Map();
 const primer=fastReaction?makeReactionPrimer(videos.reaction):null;
 let reactionTrace, reactionFirstDraw, bridgeStarted=null, bridgeTracked=false;
 const rampMs=120, escapeMs=150, bridgeMs=55;

 function stop(){
  epoch++;closing=true;primer?.stop();
  if(active&&frameHandle!==undefined) active.cancelVideoFrameCallback(frameHandle);
  for(const [video,handle] of subscriptions) video.cancelVideoFrameCallback(handle);
  for(const video of Object.values(videos)) video.pause();
  compositor.close();
 }
 const screenFrame=(stage,video,stamp)=>{
   const gain=(1-transitionGain(stamp-listenStarted))*(transitionAt===null?1:transitionGain(stamp-transitionAt));
   const amounts=stage==="listen"&&enableMotion ? motion(Math.max(0,stamp-started)/1000,gain) : neutralMotion;
   const delta=bridgeStarted===null?null:Math.max(0,stamp-bridgeStarted);
   const mix=stage!=="reaction"||delta===null ? 1 : .24+.76*Math.min(1,delta/bridgeMs);
   const drawn=compositor.draw(video,amounts,night&&stage==="speech",mix);
   if(drawn&&fastReaction&&stage==="reaction"&&mix===1&&!bridgeTracked){
    bridgeTracked=true;
    const token=epoch, req=reactionTrace?.requested;
    if(req!==undefined) requestAnimationFrame(()=>{
     if(token!==epoch||closing) return;
     onPaint({kind:"reactionFull",requested:req,latencyMs:performance.now()-req});
     // The offscreen listen decoder remains running between states. Pausing
     // it while the reaction decoder is playing can stall WebKit for seconds.
    });
   }
   return drawn;
 };
 function present(video,kind,ts,metadata,request){
   if(!screenFrame(kind,video,ts)) throw Error("No frame submitted to compositor ("+kind+" "+video.readyState+")");
   lastFrame={...metadata}; lastDrawStamp=ts; stage=kind;
   const epochAtDraw=epoch;
   requestAnimationFrame(()=>{
    const painted=performance.now();
    if(epochAtDraw===epoch&&!closing&&active===video)
     onPaint({kind,requested:request,painted,latencyMs:painted-request,
      decoderTimestamp:ts,expectedDisplayTime:metadata.expectedDisplayTime,mediaTime:metadata.mediaTime,
      ...(kind==="reaction"&&reactionTrace?{...reactionTrace,firstDraw:reactionFirstDraw}:{})});
   });
 }
 function drawLoop(video,kind,token){
  let fallback;
  const valid=()=>token===epoch&&!closing&&active===video;
  const accept=(ts,metadata)=>{
   clearTimeout(fallback);
   if(!valid())return;
   if(screenFrame(kind,video,ts)){lastFrame=metadata;lastDrawStamp=ts;}
   drawLoop(video,kind,token);
  };
  frameHandle=video.requestVideoFrameCallback(accept);
  if(fastReaction&&kind==="listen"&&returnedListen)fallback=setTimeout(()=>{
   if(!valid())return;
   // If the engine suppresses rVFC on the tiny source video, only borrow a
   // new frame when decoded data is available and the actual clock advanced.
   if(video.readyState>=2&&!video.paused&&!video.seeking&&Math.abs(video.currentTime-(lastFrame?.mediaTime??0))>.016){
    const ts=signalTime();video.cancelVideoFrameCallback(frameHandle);
    accept(ts,{expectedDisplayTime:ts,mediaTime:video.currentTime});
   }
  },110);
 }
 async function activate(kind,request,target=0){
  if(closing) return Promise.reject(Error("closed"));
  const video=videos[kind];
  if(typeof video.requestVideoFrameCallback!=="function") return Promise.reject(Error("No decoded-frame callbacks"));
  if(target!==null&&Math.abs(video.currentTime-target)>.009){
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{video.removeEventListener("seeked",end);reject(Error("seek timeout "+kind));},1850);
    const end=()=>{clearTimeout(timer);resolve();};
    video.addEventListener("seeked",end,{once:true});video.currentTime=target;
   });
  }
  if(kind==="reaction"&&reactionTrace){
   reactionTrace.playAt=signalTime();reactionTrace.readyStateAtPlay=video.readyState;
  }
  function first(ts,metadata){
   if(closing) throw Error("closed");
   if(kind!=="listen"&&metadata.mediaTime>.081)throw Error("first frame missed "+metadata.mediaTime);
   const old=active;
   if(old&&frameHandle!==undefined) old.cancelVideoFrameCallback(frameHandle);
   active=video;const token=++epoch;
   if(old&&old!==video&&!old.ended&&!(kind==="reaction"&&fastReaction)) old.pause();
   if(kind==="listen"){transitionAt=null;listenStarted=ts;bridgeStarted=null;returnedListen=target===null;}
   if(kind==="reaction"){
    reactionFirstDraw=signalTime();
    bridgeStarted=reactionTrace?.bridge?ts:null;
    bridgeTracked=false;
   }
   present(video,kind,ts,metadata,request);
   setState(kind,video);drawLoop(video,kind,token);
   if(kind==="listen") void primer?.start();
   return metadata;
  }
  if(kind==="listen"&&fastReaction&&target===null&&video.readyState>=2&&!video.seeking&&!video.paused){
   const ts=signalTime();
   return first(ts,{expectedDisplayTime:ts,mediaTime:video.currentTime,preparedFrame:true});
  }
  if(kind==="reaction"&&fastReaction&&video.readyState>=2&&!video.seeking&&video.currentTime<.01){
   // We already have the exact decoded paused frame. Present it before play
   // advances the media clock; some engines may otherwise notify at 120 ms.
   const ts=signalTime();
   reactionTrace.presentedPaused=true;
   const displayed=first(ts,{expectedDisplayTime:ts,mediaTime:video.currentTime,preparedFrame:true});
   await video.play();
   return displayed;
  }
  let timer;
  return new Promise((resolve,reject)=>{
   function failure(error){clearTimeout(timer);const h=subscriptions.get(video);if(h!==undefined)video.cancelVideoFrameCallback(h);
     subscriptions.delete(video);video.pause();reject(error);}
   timer=setTimeout(()=>failure(Error("decoded frame timeout for "+kind)),2200);
   const handle=video.requestVideoFrameCallback((ts,metadata)=>{
    clearTimeout(timer);subscriptions.delete(video);
    try { resolve(first(ts,metadata)); } catch(error) { failure(error); }
   });
   subscriptions.set(video,handle);void video.play().catch(failure);
  });
 }
 return {
  async start(request=signalTime()) {return activate("listen",request);},
  async reply(){
   if(closing||busy||stage!=="listen") return false;
   busy=true;
   const requested=signalTime();transitionAt=requested;
   reactionTrace={requested,readyStateAtRequest:videos.reaction.readyState};
   try{
    while(!closing){
     if(lastFrame && lastDrawStamp-transitionAt>=rampMs && safeIdleFrame(lastFrame.mediaTime,ranges,closures)) break;
     if(fastReaction&&lastFrame&&signalTime()-requested>=escapeMs) break;
     if(signalTime()-requested>3650) throw Error("No proved neutral cut");
     await delay(8);
    }
    if(closing)return false;
    cutAt=lastFrame.mediaTime;
    reactionTrace.gateAt=signalTime();
    const direct=lastDrawStamp-transitionAt>=rampMs&&safeIdleFrame(cutAt,ranges,closures);
    // Keep the normal v6 cut when it is on budget. On a long unsafe stretch,
    // fade the frozen, already visible listen image instead of hard-cutting it.
    reactionTrace.bridge=Boolean(!direct&&fastReaction&&compositor.holdOutgoing?.());
    if(!direct&&!reactionTrace.bridge) {
     throw Error("No proved neutral cut and no reaction bridge");
    }
    reactionTrace.warmed=primer?.take()??false;
    // Hold what was actually visible until the first decoded reaction frame.
    if(!fastReaction) videos.listen.pause();
    if(frameHandle!==undefined)videos.listen.cancelVideoFrameCallback(frameHandle);
    const ready=activate("reaction",requested), reaction=videos.reaction;
    await ready;
    const ended=()=>new Promise(resolve=>reaction.ended?resolve():reaction.addEventListener("ended",resolve,{once:true}));
    await ended();
    if(closing)return false;
    const speech=videos.speech;await activate("speech",signalTime());
    await new Promise(resolve=>speech.ended?resolve():speech.addEventListener("ended",resolve,{once:true}));
    if(closing)return false;
    let next=Math.round(cutAt*fps)+1;
    while(!safeIdleFrame(next/fps,ranges,closures))next++;
    const resume=fastReaction?null:(next%frames)/fps;
    await activate("listen",signalTime(),resume);
    return true;
   }finally{busy=false;if(!closing&&stage==="listen")transitionAt=null;}
  },
  stop
 };
}
