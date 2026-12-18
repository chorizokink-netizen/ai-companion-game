import {makeIdleMotion,neutralMotion,transitionGain} from "./neural-idle-motion.mjs";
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
export function makeIdleStatePlayer({videos,compositor,seed,ranges,closures,setState,onPaint=()=>{},night=false,enableMotion=true}){
 const started=signalTime(),motion=makeIdleMotion(seed);
 let active, frameHandle, transitionAt=null, epoch=0, closing=false, busy=false;
 let lastFrame, stage, cutAt=0, lastDrawStamp=0, listenStarted=0;
 const subscriptions=new Map();
 function stop(){
  epoch++;closing=true;
  if(active&&frameHandle!==undefined) active.cancelVideoFrameCallback(frameHandle);
  for(const [video,handle] of subscriptions) video.cancelVideoFrameCallback(handle);
  for(const video of Object.values(videos)) video.pause();
  compositor.close();
 }
 const screenFrame=(stage,video,stamp)=>{
   const gain=(1-transitionGain(stamp-listenStarted))*(transitionAt===null?1:transitionGain(stamp-transitionAt));
   const amounts=stage==="listen"&&enableMotion ? motion(Math.max(0,stamp-started)/1000,gain) : neutralMotion;
   return compositor.draw(video,amounts,night&&stage==="speech");
 };
 function present(video,kind,ts,metadata,request){
   if(!screenFrame(kind,video,ts)) throw Error("No frame submitted to compositor ("+kind+" "+video.readyState+")");
   lastFrame={...metadata}; lastDrawStamp=ts; stage=kind;
   const epochAtDraw=epoch;
   requestAnimationFrame(()=>{
    const painted=performance.now();
    if(epochAtDraw===epoch&&!closing&&active===video)
     onPaint({kind,requested:request,painted,latencyMs:painted-request,
      decoderTimestamp:ts,expectedDisplayTime:metadata.expectedDisplayTime,mediaTime:metadata.mediaTime});
   });
 }
 function drawLoop(video,kind,token){
  frameHandle=video.requestVideoFrameCallback((ts,metadata)=>{
   if(token!==epoch||closing||active!==video) return;
   if(screenFrame(kind,video,ts)){lastFrame=metadata;lastDrawStamp=ts;} drawLoop(video,kind,token);
  });
 }
 async function activate(kind,request,target=0){
  if(closing) return Promise.reject(Error("closed"));
  const video=videos[kind];
  if(typeof video.requestVideoFrameCallback!=="function") return Promise.reject(Error("No decoded-frame callbacks"));
  if(Math.abs(video.currentTime-target)>.009){
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{video.removeEventListener("seeked",end);reject(Error("seek timeout "+kind));},1850);
    const end=()=>{clearTimeout(timer);resolve();};
    video.addEventListener("seeked",end,{once:true});video.currentTime=target;
   });
  }
  let timer;
  return new Promise((resolve,reject)=>{
   function failure(error){clearTimeout(timer);const h=subscriptions.get(video);if(h!==undefined)video.cancelVideoFrameCallback(h);
     subscriptions.delete(video);video.pause();reject(error);}
   timer=setTimeout(()=>failure(Error("decoded frame timeout for "+kind)),2200);
   const handle=video.requestVideoFrameCallback((ts,metadata)=>{
    if(closing){failure(Error("closed"));return;}
    if(kind!=="listen"&&metadata.mediaTime>.081){failure(Error("first frame missed "+metadata.mediaTime));return;}
    const old=active;
    if(old&&frameHandle!==undefined) old.cancelVideoFrameCallback(frameHandle);
    clearTimeout(timer);subscriptions.delete(video);
    active=video;const token=++epoch;
    if(old&&old!==video) old.pause();
    if(kind==="listen"){transitionAt=null;listenStarted=ts;}
    try {present(video,kind,ts,metadata,request);} catch(error) {failure(error);return;}
    setState(kind,video);drawLoop(video,kind,token);
    resolve(metadata);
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
   try{
    while(!closing){
     if(lastFrame && lastDrawStamp-transitionAt>=120 && safeIdleFrame(lastFrame.mediaTime,ranges,closures)) break;
     if(signalTime()-requested>3650) throw Error("No proved neutral cut");
     await delay(8);
    }
    if(closing)return false;
    cutAt=lastFrame.mediaTime;
    // Freeze the image that actually passed both neutral-window and blink guards.
    videos.listen.pause();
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
    const resume=(next%frames)/fps;
    await activate("listen",signalTime(),resume);
    return true;
   }finally{busy=false;if(!closing&&stage==="listen")transitionAt=null;}
  },
  stop
 };
}
