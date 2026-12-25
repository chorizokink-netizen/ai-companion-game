import {readH264Track} from './h264-track.mjs';

export const native540Dimensions=Object.freeze({width:540,height:960});
export function nativePhoneDimensions(width=540){
 if(width!==360&&width!==432&&width!==540)throw Error('Unsupported phone tier');
 return {width,height:width*16/9};
}
const cap=2*1024*1024;
const hashPattern=/^[a-f0-9]{64}$/u;

// Signed, transient bytes only. Validate the track BEFORE a browser decoder
// sees it, not simply after setting CSS width. No worker, canvas, MSE, cache
// warmup or persistent blob map is needed.
export async function fetchNative540Clip(clip,{signal,fetcher=globalThis.fetch,cryptoImpl=globalThis.crypto,width=540}={}){
 const dimensions=nativePhoneDimensions(width);
 if(!clip?.url||!Number.isSafeInteger(clip.bytes)||clip.bytes<64||clip.bytes>cap||!hashPattern.test(clip.sha256??''))throw Error('Unsigned mobile clip');
 if(signal?.aborted)throw signal.reason;
 const response=await fetcher(clip.url,{signal,cache:'no-store',credentials:'same-origin',redirect:'error'});
 if(response.status!==200)throw Error('Missing mobile clip');
 const declared=response.headers?.get?.('content-length');
 if(declared!==null&&declared!==undefined&&Number(declared)!==clip.bytes)throw Error('Unexpected mobile size');
 const blob=await response.blob();
 if(blob.size!==clip.bytes)throw Error('Unexpected mobile size');
 const raw=await blob.arrayBuffer();
 try{
  if(signal?.aborted)throw signal.reason;
  if(raw.byteLength!==clip.bytes)throw Error('Unexpected mobile size');
  const digest=Array.from(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
  if(signal?.aborted)throw signal.reason;
  if(digest!==clip.sha256)throw Error('Mobile clip checksum mismatch');
  // The parser still validates the full signed MP4 packet layout and AVC
  // container dimensions before decoder allocation.
  const {config}=readH264Track(raw,{phone360:width===360,phone432:width===432,metadataOnly:true});
  if(config.codedWidth!==dimensions.width||config.codedHeight!==dimensions.height)throw Error('Only '+dimensions.width+'x'+dimensions.height+' is allowed');
 }finally{
  // The original immutable Blob is already the decoder source; the checksum
  // copy need not wait for GC. Older browsers retain the previous behavior.
  if(typeof raw.transfer==='function')raw.transfer(0);
 }
 // Reuse the fetched Blob; avoid another full encoded-packet copy.
 return blob.type==='video/mp4'?blob:blob.slice(0,blob.size,'video/mp4');
}

// A single element owns one generation, one transient URL, and at most one
// outstanding video-frame callback (rAF fallback only on older browsers).
// Replacing/ending/aborting always releases the former decoder before any
// subsequent fetch. Poster is a separate sibling, never a video overlay.
export function createNative540Player(video,{poster,onFrame,onEmpty,onPresented,timeoutMs=6500,loadClip=fetchNative540Clip,
 width=540,posterUrl,retainSmallPoster=false,urls=globalThis.URL,raf=globalThis.requestAnimationFrame?.bind(globalThis),caf=globalThis.cancelAnimationFrame?.bind(globalThis)}={}){
 const dimensions=nativePhoneDimensions(width);
 let active=null,releasedAt=-Infinity;
 // Keep only the URL string, not an image or decoded bitmap. Hidden images
 // otherwise remain attached and can retain their decoded surfaces.
 let posterSource=posterUrl;
 const releasePoster=()=>{if(poster){poster.hidden=true;poster.removeAttribute?.('src');}};
 const restorePoster=()=>{if(!poster)return;posterSource??=poster.getAttribute?.('src');if(posterSource&&poster.getAttribute?.('src')!==posterSource)poster.setAttribute?.('src',posterSource);poster.hidden=false;};
 video.preload='none';video.playsInline=true;video.muted=true;video.removeAttribute('poster');
 const front=value=>{video.dataset.ready=video.dataset.front=String(value);if(value){posterSource??=poster?.getAttribute?.('src');if(retainSmallPoster&&poster)poster.hidden=true;else releasePoster();}else restorePoster();};
 const cancelFrame=t=>{
  if(t.frame==null)return;
  if(t.useVideoFrame)video.cancelVideoFrameCallback?.(t.frame);else caf?.(t.frame);
  t.frame=null;
 };
 function retire(){
  const t=active;active=null;
  if(!t)return;
  t.owner.abort();clearTimeout(t.timer);cancelFrame(t);
  for(const [event,callback] of t.events)video.removeEventListener(event,callback);
  t.signal?.removeEventListener('abort',t.cancel);
  video.pause();video.removeAttribute('src');video.load();
  if(t.url){urls.revokeObjectURL(t.url);releasedAt=performance.now();}
  t.url=null;front(false);onEmpty?.();
 }
 function level(){video.muted=true;} // AAC is independently clocked; never play embedded audio.
 function show(clip,{loop=false,signal,onStart,onEnd,onFail}={}){
  if(!clip?.url||signal?.aborted)return false;
  retire();
  const t={owner:new AbortController(),signal,events:[],frame:null,url:null,started:false,useVideoFrame:typeof video.requestVideoFrameCallback==='function'};
  active=t;
  const valid=()=>active===t&&!t.owner.signal.aborted;
  t.cancel=()=>{if(active===t)retire();};
  signal?.addEventListener('abort',t.cancel,{once:true});
  const listen=(event,callback)=>{t.events.push([event,callback]);video.addEventListener(event,callback);};
  function failed(error){
   if(!valid())return;
   const started=t.started;retire();onFail?.({started,blocked:error?.name==='NotAllowedError',reason:error?.message??'Media error'});
  }
  function ended(){
   if(!valid()||loop||!t.started)return;
   const q=video.getVideoPlaybackQuality?.();
   const quality=q?{totalVideoFrames:q.totalVideoFrames,droppedVideoFrames:q.droppedVideoFrames,corruptedVideoFrames:q.corruptedVideoFrames}:null;
   retire();onEnd?.({quality});
  }
  function dimensionsOK(){return video.videoWidth===dimensions.width&&video.videoHeight===dimensions.height;}
  function schedule(){
   if(!valid()||t.frame!=null||(!t.useVideoFrame&&!raf))return;
   t.frame=t.useVideoFrame?video.requestVideoFrameCallback(frame):raf(now=>frame(now,null));
  }
  function frame(now,metadata){
   t.frame=null;
   if(!valid())return;
   if(video.readyState>=2&&video.videoWidth>0){
    if(!dimensionsOK()){failed(Error('Decoder dimensions rejected'));return;}
    if(!t.started){
     t.started=true;clearTimeout(t.timer);front(true);onFrame?.(clip);onStart?.(video,{warmedFrame:false});
     if(!valid())return;
     // Fail and free a stalled finite reply. Do not invent an ended event
     // or count the watchdog as successful decoded playback.
     const duration=Number.isFinite(video.duration)?video.duration:clip.durationMs/1000;
     if(!loop&&Number.isFinite(duration)&&duration>0){
      const secondsLeft=Math.max(0,duration-video.currentTime);
      const rate=Math.max(.25,Number(video.playbackRate)||1);
      t.timer=setTimeout(()=>failed(Error('Native 540 playback stalled')),Math.min(60_000,secondsLeft/rate*1000+1200));
     }
    }
    onPresented?.(video,now,metadata);
   }
   if(!t.started||onPresented)schedule();
  }
  listen('error',()=>failed(Error('Native decode error')));
  listen('loadedmetadata',()=>{if(valid()&&!dimensionsOK())failed(Error('Decoder dimensions rejected'));});
  listen('ended',ended);
  front(false);video.dataset.dissolve='false';video.preload='none';video.loop=loop;video.muted=true;
  t.timer=setTimeout(()=>failed(Error('Native 540 first-frame timeout')),timeoutMs);
  // Retire previous source synchronously, then load only requested data.
  void (async()=>{
   try{
    // Chromium releases decoder surfaces asynchronously after load(). Keep
    // one short empty-source interval before the next allocation. It is not
    // another rendering loop and the poster covers this interval.
    const delay=Math.max(0,120-(performance.now()-releasedAt));
    if(delay>0)await new Promise(resolve=>{
     const wake=()=>{clearTimeout(timer);t.owner.signal.removeEventListener('abort',wake);resolve();};
     const timer=setTimeout(wake,delay);t.owner.signal.addEventListener('abort',wake,{once:true});
    });
    if(!valid())return;
    const blob=await loadClip(clip,{signal:t.owner.signal,width});
    if(!valid())return;
    t.url=urls.createObjectURL(blob);
    video.src=t.url;
    await video.play();
    if(!valid())return;
    if(t.useVideoFrame||raf)schedule();else frame(performance.now(),null);
   }catch(error){failed(error);}
  })();
  return true;
 }
 return {show,hold:retire,reset(){retire();releasePoster();},level,prepareSilent(){return false;}};
}
