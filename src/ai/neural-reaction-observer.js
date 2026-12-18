// The opt-in video route's diagnostic clock. No transcript, user data or
// network traffic: a browser test supplies an in-page callback explicitly.
export function observeNeuralReaction({
 notify,portrait,clip,signal,isCurrent=()=>true,
 now=()=>performance.now(), frame=fn=>requestAnimationFrame(fn), cancelFrame=id=>cancelAnimationFrame(id),
 style=video=>getComputedStyle(video),isDocumentVisible=()=>!document.hidden,deadlineMs=3000,
}={}){
 if(typeof notify!=='function'||signal?.aborted)return null;
 const signalAt=now();
 let timer,handle,finished=false,decodedAt=null,video;
 function finish(status,visibleAt=null){
  if(finished)return;
  finished=true;clearTimeout(timer);
  if(handle!==undefined)cancelFrame(handle);
  signal?.removeEventListener('abort',cancel);
  try{notify({portrait,clip,status,signalAt,decodedAt,visibleAt,ms:visibleAt===null?null:visibleAt-signalAt});}
  catch{/* Diagnostics never affect the call. */}
 }
 const cancel=()=>finish('cancelled');
 function paint(){
  handle=undefined;
  if(finished)return;
  if(!isCurrent()||signal?.aborted){cancel();return;}
  if(video?.readyState>=2&&video.videoWidth>0&&video.videoHeight>0&&
     video.dataset.ready==='true'&&video.dataset.front==='true'&&isDocumentVisible()){
   const css=style(video);
   if(css.display!=='none'&&css.visibility!=='hidden'&&Number(css.opacity)>.01){
    // After an eligible computed visual state, sample a subsequent animation
    // frame to bracket a real paint opportunity before recording it.
    handle=frame(()=>{
     handle=undefined;
     if(!isCurrent()||signal?.aborted){cancel();return;}
     if(video?.dataset.ready==='true'&&video.dataset.front==='true'&&isDocumentVisible())finish('visible',now());
     else handle=frame(paint);
    });
    return;
   }
  }
  handle=frame(paint);
 }
 signal?.addEventListener('abort',cancel,{once:true});
 timer=setTimeout(()=>finish('no-frame'),deadlineMs);
 return {media(element){
  if(finished||decodedAt!==null)return;
  decodedAt=now();video=element;handle=frame(paint);
 },fail:()=>finish('unavailable'),cancel};
}
