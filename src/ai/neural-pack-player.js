// The incoming frame is decoded in the back element. Never remove/reset the
// front element until the replacement has presented a frame.
export function createNeuralPackPlayer(nodes,{onFrame,onEmpty,timeoutMs=2200}={}){
  let front=-1,pending=null,active=null,under=-1,cover,coverUntil=0,warm=null;
  const decodedStart=video=>video.paused&&!video.seeking&&video.currentTime<.01&&
    video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0;
  function discardWarm(){
    if(!warm)return;
    clearTimeout(warm.defer);warm.signal?.removeEventListener('abort',warm.cancel);warm=null;
  }
  // Reuse the hidden back slot after the previous visible dissolve. Preload
  // passively: never play/pause/seek the warm slot or touch the front decoder.
  function prepareSilent(clip,{signal}={}){
    if(!clip?.url||signal?.aborted||front<0||pending)return false;
    const index=front===0?1:0,video=nodes[index];
    if(warm?.clip.url===clip.url&&warm.index===index)return true;
    discardWarm();
    const task={index,clip,signal};warm=task;
    task.cancel=()=>{if(warm===task)discardWarm();};
    signal?.addEventListener('abort',task.cancel,{once:true});
    const arm=()=>{
      if(warm!==task||signal?.aborted||pending||front===index||under===index||!video.paused){task.cancel();return;}
      try{
        video.playsInline=true;video.preload='auto';video.muted=true;
        if(video.getAttribute('src')!==clip.url)video.src=clip.url;
      }catch{task.cancel();}
    };
    task.defer=setTimeout(arm,under===index?Math.max(16,coverUntil-performance.now()+16):0);
    return true;
  }
  function settleCover(){
    clearTimeout(cover);coverUntil=0;
    if(under>=0&&under!==front)nodes[under].dataset.ready='false';
    under=-1;
  }
  function clear(task){
    if(!task)return;
    clearTimeout(task.timer);clearTimeout(task.probe);clearTimeout(task.tail);
    const video=nodes[task.index];
    video.removeEventListener('ended',task.ended);
    video.removeEventListener('error',task.failed);
    task.signal?.removeEventListener('abort',task.cancel);
    if(task.frame!==undefined)video.cancelVideoFrameCallback?.(task.frame);
  }
  function stop(){
    const next=pending;
    pending=null;active=null;
    clear(next);
    for(const video of nodes)video.pause();
  }
  // Also remove any handlers on the front video when replacing it or ending a call.
  function hold(){
    discardWarm();
    clear(active);
    stop();
  }
  function reset(){
    hold();settleCover();
    front=-1;
    for(const video of nodes){
      video.dataset.ready='false';video.dataset.front='false';video.dataset.dissolve='false';
      video.removeAttribute('src');video.load();
    }
    onEmpty?.();
  }
  function level({volume=1,muted=false}={}){
    const value=Math.max(0,Math.min(1,volume));
    for(let i=0;i<nodes.length;i++){
      const task=active?.index===i?active:pending?.index===i?pending:null;
      const video=nodes[i];
      video.volume=value;
      video.muted=!task?.audible||muted||value===0;
    }
  }
  function show(clip,{loop=false,audible=false,muted=false,volume=1,warmReaction=false,signal,onStart,onEnd,onFail}={}){
    if(!clip?.url||signal?.aborted)return false;
    if(loop&&active?.clip.url===clip.url&&active?.loop&&!nodes[front].paused)return true;
    const index=front===0?1:0, video=nodes[index];
    const reuse=Boolean(warmReaction&&!audible&&warm?.index===index&&warm.clip.url===clip.url&&
      video.getAttribute('src')===clip.url&&video.paused&&!video.seeking&&video.currentTime<.01);
    hold();settleCover();
    const task={index,clip,signal,loop,audible,warmedFrame:false};
    pending=task;
    const valid=()=>active===task||pending===task;
    task.cancel=()=>{
      if(!valid())return;
      clear(task);video.pause();
      if(active===task)active=null;
      if(pending===task)pending=null;
    };
    task.failed=error=>{
      if(!valid())return;
      const started=active===task;
      task.cancel();
      if(started){
        video.dataset.ready='false';
        if(reuse&&under>=0&&nodes[under].dataset.ready==='true'){
          front=under;nodes[front].dataset.front='true';settleCover();
        }else{front=-1;onEmpty?.();}
      }
      onFail?.(error?.name==='NotAllowedError'?{started,blocked:true}:{started});
    };
    task.ended=()=>{
      if(active!==task||loop)return;
      clear(task);active=null;
      onEnd?.();
    };
    function ready(){
      if(pending!==task||video.readyState<2||video.videoWidth<1||video.videoHeight<1)return;
      clearTimeout(task.timer);clearTimeout(task.probe);
      if(task.frame!==undefined)video.cancelVideoFrameCallback?.(task.frame);
      pending=null;active=task;
      const previous=front;
      video.dataset.dissolve=String(previous>=0&&previous!==index);
      video.dataset.front='true';video.dataset.ready='true';
      front=index;
      if(previous>=0&&previous!==index){
        nodes[previous].dataset.front='false';
        under=previous;
        coverUntil=performance.now()+220;
        cover=setTimeout(settleCover,220);
      }
      // A stalled fragmented stream sometimes never emits 'ended'. Return
      // control after its real/signed duration plus grace; never replay it.
      const duration=Number.isFinite(video.duration)?video.duration*1000:clip.durationMs;
      if(!loop&&Number.isFinite(duration)&&duration>0){
        const left=Math.max(0,duration-video.currentTime*1000);
        task.tail=setTimeout(()=>{
          if(active!==task)return;
          video.pause();task.ended();
        },Math.min(15_000,left)+950);
      }
      onFrame?.(clip);
      onStart?.(video,{warmedFrame:task.warmedFrame});
    }
    function present(){
      if(pending!==task)return;
      if(typeof video.requestVideoFrameCallback==='function'){
        task.frame=video.requestVideoFrameCallback(ready);
        // Some WebKit releases don't call rVFC until a transparent media
        // element is composited. Already-advancing decoded frames are safe.
        task.probe=setTimeout(()=>{
          if(video.currentTime>0&&!video.paused)ready();
        },180);
      }else if(video.readyState>=2)ready();
      else task.probe=setTimeout(ready,120);
    }
    try{
      video.dataset.ready='false';video.dataset.front='false';video.dataset.dissolve='false';
      video.playsInline=true;video.preload='auto';video.loop=loop;
      video.volume=Math.max(0,Math.min(1,volume));
      video.muted=!audible||muted||volume===0;
      video.addEventListener('ended',task.ended);
      video.addEventListener('error',task.failed);
      signal?.addEventListener('abort',task.cancel,{once:true});
      task.timer=setTimeout(task.failed,timeoutMs);
      // Pause keeps the old video decoded. A reused loop can continue from its held frame.
      if(video.getAttribute('src')!==clip.url)video.src=clip.url;
      else if(!reuse&&(video.ended||!loop))video.currentTime=0;
      if(reuse&&decodedStart(video)){task.warmedFrame=true;ready();}
      Promise.resolve(video.play()).then(present,task.failed);
      return true;
    }catch{task.failed();return true;}
  }
  return {show,hold,reset,level,prepareSilent};
}
