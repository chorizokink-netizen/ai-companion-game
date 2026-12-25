// A replacement heroine has exactly one native video lease. No fetched MP4
// blobs, software image buffers, canvas, sample tables, or standby decoder.
export const HEROINE_DECODE_CAP=Object.freeze({width:540,height:960,fps:30});
export const boundedHeroinePack=data=>Boolean(data&&data.variant==='mobile-540'&&data.width===540&&data.height===960&&data.fps===30&&data.nativeMuxed===true);
export function createBoundedHeroinePlayer(video,{onFrame,onEmpty,onPresented,timeoutMs=6500,visible=()=>true}={}){
 let active=null,disposed=false,sequence=0;
 let peakCallbacks=0,callbacks=0,opened=0,closed=0,presented=0;
 video.preload='none';video.playsInline=true;
 const cancelFrame=t=>{if(t?.frame==null)return; if(t.useRVFC)video.cancelVideoFrameCallback?.(t.frame);else globalThis.cancelAnimationFrame?.(t.frame);t.frame=null;callbacks=0;};
 const empty=()=>{video.pause();video.dataset.front='false';video.dataset.ready='false';video.dataset.dissolve='false';video.removeAttribute('src');video.srcObject=null;video.load();onEmpty?.();};
 function retire(reason='replace',notify=true){
  const t=active;active=null;sequence++;if(t){clearTimeout(t.timer);clearTimeout(t.endTimer);cancelFrame(t);for(const [event,callback] of t.events)video.removeEventListener(event,callback);t.signal?.removeEventListener('abort',t.cancel);closed++;}
  // The outgoing media resource is fully detached before any next assignment.
  empty();if(t&&notify&&reason!=='ended')t.onFail?.({started:t.started,reason});
 }
 function level({volume=1,muted=false}={}){video.volume=Math.max(0,Math.min(1,volume));video.muted=!active?.audible||muted||video.volume===0;}
 function show(clip,{loop=false,audible=false,muted=false,volume=1,signal,onStart,onEnd,onFail}={}){
  if(disposed||!visible()||signal?.aborted||!clip?.url||clip.width!==540||clip.height!==960||clip.fps!==30||clip.nativeMuxed!==true||clip.blob||clip.trackData||!/^https?:/.test(clip.url)){onFail?.({started:false,reason:'invalid-or-hidden'});return false;}
  retire();const token=++sequence,t={token,clip,signal,audible,loop,onFail,events:[],started:false,useRVFC:typeof video.requestVideoFrameCallback==='function',frame:null};active=t;opened++;
  const valid=()=>active===t&&sequence===token&&!disposed&&!signal?.aborted;
  const listen=(event,callback)=>{t.events.push([event,callback]);video.addEventListener(event,callback);};
  const error=()=>{if(valid())retire('failed');};
  const ended=()=>{if(!valid()||loop||!t.started||!video.ended)return;retire('ended',false);onEnd?.();};
  const metadata=()=>{if(valid()&&(video.videoWidth!==540||video.videoHeight!==960))error();};
  function schedule(){if(!valid()||t.frame!=null)return;callbacks=1;peakCallbacks=Math.max(peakCallbacks,callbacks);t.frame=t.useRVFC?video.requestVideoFrameCallback(frame):globalThis.requestAnimationFrame(frame);}
  function frame(now,metadata){t.frame=null;callbacks=0;if(!valid())return;if(!visible()){retire('hidden');return;}
   if(video.readyState>=2&&video.videoWidth===540&&video.videoHeight===960&&!t.started){t.started=true;clearTimeout(t.timer);video.dataset.ready='true';video.dataset.front='true';onFrame?.(clip);onStart?.(video,{warmedFrame:false});
    // A missing native ended is a failure, never a successful synthetic tail.
    if(!loop&&Number.isFinite(video.duration))t.endTimer=setTimeout(error,Math.ceil(video.duration*1000)+2500);
   }
   if(valid()&&t.useRVFC&&Number.isFinite(metadata?.mediaTime)&&metadata.mediaTime!==t.lastMedia){t.lastMedia=metadata.mediaTime;presented++;onPresented?.({time:now,mediaTime:metadata.mediaTime,total:presented,clip:clip.id},video);}
   if(valid()&&!video.ended)schedule();
  }
  t.cancel=()=>{if(active===t)retire('aborted');};signal?.addEventListener('abort',t.cancel,{once:true});
  listen('loadedmetadata',metadata);listen('resize',metadata);listen('loadeddata',()=>{if(!valid())return;metadata();if(valid()&&video.readyState>=2){video.dataset.ready='true';video.dataset.front='true';}});listen('ended',ended);listen('error',error);
  video.preload='none';video.loop=loop;level({volume,muted});t.timer=setTimeout(error,timeoutMs);
  // Yield the task after load() so retired resource callbacks cannot be
  // confused with the new URL. New requests are issued only by the one video.
  queueMicrotask(()=>{if(!valid()||!visible()){if(active===t)retire('hidden');return;}
   try{video.src=clip.url;Promise.resolve(video.play()).then(()=>{if(valid())schedule();},error);}catch{error();}
  });return true;
 }
 return {show,hold:()=>retire('hidden'),reset:()=>retire('reset'),dispose(){disposed=true;retire('disposed');},level,prepareSilent(){return false;},active:()=>active?.clip.id??null,metrics:()=>({opened,closed,activeSlots:active?1:0,callbacks,peakCallbacks,presented,videoSources:video.hasAttribute('src')?1:0})};
}
