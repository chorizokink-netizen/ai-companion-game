import {createFrameRenderer} from './wasm-packed-renderer.mjs';
import {readH264Track} from './h264-track.mjs';

const MAX_PACKET=524288, PADDING=64;
let corePromise,sharedCore;
const retiredCores=new WeakSet();
function retireCore(core){
 if(!core)return;
 retiredCores.add(core);
 if(sharedCore===core){sharedCore=null;corePromise=null;}
}
export function openCore(){
 const url=new URL('h264-packed-core.mjs',location.href);
 return corePromise??=import(url.href).then(({default:make})=>make({
  locateFile:file=>new URL(file,url).href,
 })).then(m=>{
  if(m.HEAPU8.byteLength>33554432)throw Error('Decoder memory exceeds startup ceiling');
  sharedCore=m;return m;
 }).catch(error=>{corePromise=null;throw error;});
}

// Media is verified by the app before it reaches the decoder. Output is
// consumed directly from a bounded arena and never stored as a VideoFrame.
export function createStreamingWasmPlayer(canvas,{onFrame,onEmpty,timeoutMs=2200,loadCore=openCore}={}){
 let active=null,renderer=null,core=null,input=0;
 const warmTracks=new WeakMap(),packedCap=1280*1280*3/2;
 let packedOutput=0,total=0;
 // Load the shared decoder during the incoming call; failures leave native video available.
 void loadCore().catch(()=>{});
 const valid=t=>active===t&&!t.signal?.aborted;

 function quarantined(owner,error){
  if(!owner||retiredCores.has(owner))return;
  retireCore(owner);
  canvas.dataset.decoderRecoveries=String(1+Number(canvas.dataset.decoderRecoveries||0));
  console.warn('Packed video decoder quarantined',String(error));
 }

 function clear({dropRenderer=false}={}){
  const t=active;active=null;
  if(t){
   clearTimeout(t.deadline);clearTimeout(t.timer);
   t.signal?.removeEventListener('abort',t.cancel);
   t.track=null;t.clip=null;
  }
  const owner=core;
  if(owner&&input&&!retiredCores.has(owner)){
   try{owner._clip_close();}
   catch(error){quarantined(owner,error);}
  }
  canvas.paused=true;canvas.loop=false;
  // Keep the last complete frame on the same composited surface during local
  // clip hand-offs. Toggling opacity for every reaction allocates new WebKit
  // layer backings and exposes the poster between clips.
  if(dropRenderer||(owner&&retiredCores.has(owner))){
   const arena=packedOutput,packet=input;packedOutput=0;input=0;core=null;
   if(owner&&!retiredCores.has(owner)){
    try{if(packet)owner._free(packet);if(arena)owner._free(arena);}
    catch(error){quarantined(owner,error);}
   }
   if(renderer){renderer.release();renderer=null;canvas.width=0;canvas.height=0;}
   canvas.dataset.front='false';canvas.dataset.ready='false';
   canvas.readyState=0;
   onEmpty?.();
  }
 }
 function fail(t,error){
  if(!valid(t))return;
  const started=t.started;
  if(error instanceof WebAssembly.RuntimeError)quarantined(core,error);
  clear({dropRenderer:true});
  console.debug('WASM player fallback',String(error));
  t.onFail?.({started});
 }
 function schedule(t,ms){
  if(!valid(t))return;
  clearTimeout(t.timer);t.timer=setTimeout(()=>void present(t),ms);
 }
 function init(t){
  if(!valid(t))return;
  if(!input){input=core._malloc(MAX_PACKET+PADDING);if(!input)throw Error('Decoder packet buffer unavailable');}
  const description=t.track.config.description;
  if(description.length>MAX_PACKET)throw Error('AVC description out of bounds');
  core.HEAPU8.set(description,input);
  if(core._clip_begin(input,description.length)!==0)throw Error('WASM AVC initialization failed');
  t.packet=0;t.flushing=false;t.pending=null;t.epoch=null;
 }
 function next(t){
  for(let tries=0;tries<20;tries++){
   const code=core._clip_receive();
   if(code===0){t.pending=core._clip_pts();return true;}
   if(code===2){t.pending=null;return false;}
   if(code!==1)throw Error('WASM decoder receive '+code);
   const item=t.track.frames[t.packet++];
   if(!item){
    if(t.flushing)throw Error('WASM decoder did not drain');
    t.flushing=true;
    if(core._clip_flush()!==0)throw Error('WASM decoder flush failed');
    continue;
   }
   if(item.data.length>MAX_PACKET)throw Error('AVC packet out of bounds');
   core.HEAPU8.set(item.data,input);
   core.HEAPU8.fill(0,input+item.data.length,input+item.data.length+PADDING);
   const sent=core._clip_send(input,item.data.length,item.timestamp);
   if(sent!==0)throw Error('WASM decoder send '+sent);
  }
  throw Error('WASM decoder did not present within decode budget');
 }
 function present(t){
  if(!valid(t))return;
  try{
   if(t.pending===null&&!next(t)){
    const until=t.epoch+t.track.duration/(1000*(canvas.playbackRate||1));
    if(until-performance.now()>4){schedule(t,until-performance.now());return;}
    if(!t.loop){clear();t.onEnd?.();return;}
    init(t);
    if(!next(t))throw Error('WASM empty listen loop');
   }
   const rate=canvas.playbackRate||1, now=performance.now();
   if(t.epoch===null)t.epoch=now;
   const due=t.epoch+t.pending/(1000*rate);
   if(due-now>6){schedule(t,Math.min(45,due-now));return;}
   const pts=t.pending,width=core._clip_width(),height=core._clip_height();
   if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
   if(!packedOutput){packedOutput=core._malloc(packedCap);if(!packedOutput)throw Error('Packed I420 arena unavailable');}
   if(core._clip_copy_i420(packedOutput,packedCap)!==0)throw Error('Invalid packed I420 frame');
   renderer??=createFrameRenderer(canvas);
   renderer.drawPacked(core,packedOutput,width,height);
   if(!valid(t))return;
   t.pending=null;canvas.currentTime=pts/1e6;
   canvas.readyState=4;canvas.paused=false;total++;
   if(!t.started){
    t.started=true;clearTimeout(t.deadline);
    if(canvas.dataset.ready!=='true')canvas.dataset.ready='true';
    if(canvas.dataset.front!=='true')canvas.dataset.front='true';
    canvas.dataset.renderer='h264-wasm';canvas.dataset.decoderHeap=String(core.HEAPU8.byteLength);
    onFrame?.(t.clip);t.onStart?.(canvas,{warmedFrame:false});
   }
   schedule(t,10);
  }catch(error){fail(t,error);}
 }

 function show(clip,{loop=false,signal,onStart,onEnd,onFail}={}){
  if(!clip?.trackData||signal?.aborted)return false;
  clear();
  const t={clip,track:null,signal,onStart,onEnd,onFail,loop,started:false};
  active=t;canvas.loop=loop;canvas.playbackRate=1;
  t.cancel=()=>{if(active===t)clear();};
  signal?.addEventListener('abort',t.cancel,{once:true});
  t.deadline=setTimeout(()=>fail(t,'startup deadline'),timeoutMs);
  void loadCore().then(m=>{
   if(!valid(t))return;
   if(retiredCores.has(m))throw Error('Decoder instance already quarantined');
   core=m;
   if(clip.hotState){
    t.track=warmTracks.get(clip.trackData);
    if(!t.track){t.track=readH264Track(clip.trackData);warmTracks.set(clip.trackData,t.track);}
   }else t.track=readH264Track(clip.trackData);
   init(t);schedule(t,0);
  }).catch(error=>fail(t,error));
  return true;
 }
 canvas.getVideoPlaybackQuality=()=>({totalVideoFrames:total,droppedVideoFrames:0});
 return {show,reset:()=>clear({dropRenderer:true}),hold:()=>clear({dropRenderer:true}),level(){},prepareSilent(){return false;}};
}
