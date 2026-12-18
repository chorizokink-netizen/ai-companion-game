// The opt-in video route's diagnostic clock. No transcript, user data or
// network traffic: a browser test supplies an in-page callback explicitly.
export function observeNeuralReaction({
 notify,portrait,clip,signal,isCurrent=()=>true,
 now=()=>performance.now(), frame=fn=>requestAnimationFrame(fn), cancelFrame=id=>cancelAnimationFrame(id),
 style=video=>getComputedStyle(video),isDocumentVisible=()=>!document.hidden,deadlineMs=3000,
}={}){
 if(typeof notify!=='function'||signal?.aborted)return null;
 const signalAt=now();
 let timer,handle,finished=false,decodedAt=null,visibleAt=null,fullAt=null,warmedFrame=false,video;
 function finish(status){
  if(finished)return;
  finished=true;clearTimeout(timer);
  if(handle!==undefined)cancelFrame(handle);
  signal?.removeEventListener('abort',cancel);
  try{notify({portrait,clip,status,signalAt,decodedAt,visibleAt,fullAt,warmedFrame,
    ms:visibleAt===null?null:visibleAt-signalAt,fullMs:fullAt===null?null:fullAt-signalAt});}
  catch{/* Diagnostics never affect the call. */}
 }
 const cancel=()=>finish('cancelled');
 const selected=()=>video?.readyState>=2&&video.videoWidth>0&&video.videoHeight>0&&
  video.dataset.ready==='true'&&video.dataset.front==='true'&&isDocumentVisible();
 function opacity(){
  if(!selected())return 0;
  const css=style(video);
  return css.display==='none'||css.visibility==='hidden'?0:Number(css.opacity);
 }
 function paint(){
  handle=undefined;
  if(finished)return;
  if(!isCurrent()||signal?.aborted){cancel();return;}
  if(visibleAt!==null&&!selected()){finish('visible');return;}
  const alpha=opacity();
  if(alpha>.01&&visibleAt===null){
   // Bracket an actual browser paint opportunity after a nonzero opacity.
   handle=frame(()=>{
    handle=undefined;
    if(!isCurrent()||signal?.aborted){cancel();return;}
    const current=opacity();
    if(current>.01){
     visibleAt=now();
     if(current>=.99){fullAt=visibleAt;finish('visible');return;}
    }
    handle=frame(paint);
   });
   return;
  }
  if(visibleAt!==null&&alpha>=.99){fullAt=now();finish('visible');return;}
  handle=frame(paint);
 }
 signal?.addEventListener('abort',cancel,{once:true});
 timer=setTimeout(()=>finish(visibleAt===null?'no-frame':'visible'),deadlineMs);
 return {media(element,info){
  if(finished||decodedAt!==null)return;
  decodedAt=now();warmedFrame=info?.warmedFrame===true;video=element;handle=frame(paint);
 },fail:()=>finish('unavailable'),cancel};
}
