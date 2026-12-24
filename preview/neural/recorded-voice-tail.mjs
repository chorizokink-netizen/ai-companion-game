// The video decoder and Web Audio use different clocks. Wait for the end of
// the signed audio already dispatched, rather than cancelling it when a
// final video frame arrives fractionally early. A suspended audio context or
// a missing ended event must not lock the next turn or prevent hang-up.
export function waitRecordedVoiceEnd(done,signal,remainingMs){
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{
    let timer,finished=false;
    const finish=()=>{
      if(finished)return;
      finished=true;clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();
    };
    signal.addEventListener('abort',finish,{once:true});
    timer=setTimeout(finish,Math.min(16_000,Math.max(0,Number.isFinite(remainingMs)?remainingMs:0)+250));
    Promise.resolve(done).then(finish,finish);
  });
}
