import {nativeLoopStall} from './native-loop-stall.mjs';
// Memory-budget player: no back decoder or retained inactive media URL.
export function createSingleNeuralPlayer(video,{onFrame,onEmpty,timeoutMs=2200,releaseBoundary=false,onReleaseBoundary=()=>{},loopRecovery=false,onLoopRecovery=()=>{},createLoopWatch=nativeLoopStall}={}){
  let active,retired=Promise.resolve();
  function unloadSource(waitBoundary){
    let boundary=retired;
    if(waitBoundary){
      const start=performance.now();
      boundary=new Promise(resolve=>{
        let timer,finished=false;
        const emptied=()=>finish('emptied');
        const finish=why=>{
          if(finished)return;finished=true;clearTimeout(timer);video.removeEventListener('emptied',emptied);
          let done=false,fall;
          const ready=()=>{if(done)return;done=true;clearTimeout(fall);const row={event:why,elapsedMs:performance.now()-start,readyState:video.readyState,src:video.getAttribute?.('src')??video.src??'',networkState:video.networkState??null};onReleaseBoundary(row);resolve(row);};
          fall=setTimeout(ready,38);
          if(typeof requestAnimationFrame==='function')requestAnimationFrame(ready);else setTimeout(ready,0);
        };
        video.addEventListener('emptied',emptied,{once:true});
        timer=setTimeout(()=>finish('timeout'),80);
      });
    }
    video.pause();
    video.dataset.front='false';video.dataset.ready='false';
    video.removeAttribute('src');video.load();
    return boundary;
  }
  function retire(){
    const t=active;active=null;
    if(!t)return retired;
    clearTimeout(t.timer);clearTimeout(t.tail);clearTimeout(t.probe);clearInterval(t.loopWatch);
    if(t.frame!=null)video.cancelVideoFrameCallback?.(t.frame);
    for(const [event,callback] of t.events)video.removeEventListener(event,callback);
    t.signal?.removeEventListener('abort',t.cancel);
    // If a watchdog already unloaded this clip, reuse its completion boundary.
    // A concurrent replacement waits for the same native teardown, and the
    // old asynchronous watchdog cannot reattach after active ownership changes.
    retired=t.reloadBarrier??unloadSource(releaseBoundary&&t.clip.direct);
    t.clip.release?.();
    onEmpty?.();
    return retired;
  }
  function level({volume=1,muted=false}={}){
    video.volume=Math.max(0,Math.min(1,volume));video.muted=!active?.audible||muted||video.volume===0;
  }
  function show(clip,{loop=false,audible=false,muted=false,volume=1,playbackRate=1,signal,onStart,onEnd,onFail}={}){
    if(!clip?.url||signal?.aborted){clip?.release?.();return false;}
    retire();
    const t={clip,signal,audible,events:[],started:false};active=t;
    const valid=()=>active===t;
    const listen=(event,callback)=>{t.events.push([event,callback]);video.addEventListener(event,callback);};
    t.cancel=()=>{if(valid())retire();};
    function error(e){
      if(!valid())return;
      retire();onFail?.({started:t.started,blocked:e?.name==='NotAllowedError'});
    }
    function ended(){
      if(!valid()||loop||!t.started)return;
      retire();onEnd?.();
    }
    function ready(){
      if(!valid()||t.started||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
      t.started=true;clearTimeout(t.timer);clearTimeout(t.probe);
      if(t.frame!=null)video.cancelVideoFrameCallback?.(t.frame);
      video.dataset.ready='true';video.dataset.front='true';
      // Some engines omit ended after a stalled signed clip.
      const duration=Number.isFinite(video.duration)?video.duration*1000:clip.durationMs;
      if(!loop&&Number.isFinite(duration)&&duration>0)
        t.tail=setTimeout(ended,Math.min(15000,Math.max(0,duration-video.currentTime*1000))+950);
      onFrame?.(clip);onStart?.(video,{warmedFrame:false});
      if(loop&&clip.direct&&loopRecovery){
        const watch=createLoopWatch({recover:info=>{
          if(!valid())return;
          onLoopRecovery(info);
          if(info.action==='seek'){
            // First try a seek within the already-owned active clip.
            try{video.currentTime=info.target;Promise.resolve(video.play()).catch(()=>{});}catch{}
            return;
          }
          // Seek failed: unload this same URL, wait for the media task and
          // only reattach after verified empty state. Retain the single lease.
          if(info.action!=='reload'||!releaseBoundary||t.reloadBarrier||t.restoring)return;
          t.restoring=true;
          t.reloadBarrier=unloadSource(true);retired=t.reloadBarrier;
          Promise.resolve(t.reloadBarrier).then(row=>{
            if(!valid())return;
            t.reloadBarrier=null;
            if(!row||row.readyState!==0||row.src!==''){t.restoring=false;return;}
            video.preload='metadata';video.loop=true;video.src=clip.url;
            t.timer=setTimeout(()=>error(Error('Native loop did not resume')),6000);
            const restored=()=>{
              if(!valid()||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
              t.restoring=false;clearTimeout(t.timer);clearTimeout(t.probe);
              if(t.frame!=null)video.cancelVideoFrameCallback?.(t.frame);
              video.dataset.ready='true';video.dataset.front='true';
              onFrame?.(clip);
            };
            return Promise.resolve(video.play()).then(()=>{
              if(!valid())return;
              if(typeof video.requestVideoFrameCallback==='function'){
                t.frame=video.requestVideoFrameCallback(restored);
                t.probe=setTimeout(()=>{if(video.currentTime>0&&!video.paused)restored();},180);
              }else restored();
            });
          }).catch(error);
        }});
        t.loopWatch=setInterval(()=>{
          if(!valid()||t.restoring)return;
          watch.sample({time:video.currentTime,duration:video.duration,hidden:globalThis.document?.hidden===true,seeking:video.seeking===true});
        },250);
      }
    }
    try{
      video.dataset.dissolve='false';
      video.playsInline=true;video.preload=clip.direct?'metadata':'auto';video.loop=loop;level({volume,muted});
      signal?.addEventListener('abort',t.cancel,{once:true});
      listen('ended',ended);listen('error',error);
      t.timer=setTimeout(error,clip.direct?6000:timeoutMs);
      let playing=false;
      const begin=()=>{if(!valid()||playing)return;playing=true;Promise.resolve(video.play()).then(()=>{
        if(!valid())return;
        if(typeof video.requestVideoFrameCallback==='function'){
          t.frame=video.requestVideoFrameCallback(ready);
          t.probe=setTimeout(()=>{if(video.currentTime>0&&!video.paused)ready();},180);
        }else ready();
      },error);};
      // Active source may play immediately; preload remains metadata and no other clip is loaded.
      // Waiting for loadedmetadata before play creates an extra decoder handshake on every direct transition.
      // Native media must establish its clock before play: post-start rate changes can flush the decoder.
      if(clip.direct){
        if(video.defaultPlaybackRate!==playbackRate)video.defaultPlaybackRate=playbackRate;
        if(video.playbackRate!==playbackRate)video.playbackRate=playbackRate;
      }
      video.src=clip.url;
      begin();
    }catch(e){error(e);}
    return true;
  }
  return {show,hold:retire,reset:retire,level,prepareSilent(){return false;}};
}
