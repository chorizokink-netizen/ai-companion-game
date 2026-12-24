// Some native MP4 loops can remain at time zero with a live video element.
// Only intervene after a measured boundary stall. Never add a source or decode a second clip.
export function nativeLoopStall({now=()=>performance.now(),stallMs=1000,recover}) {
  let lastTime=null,lastProgress=now(),attempted=false;
  return {
    sample({time,duration,hidden=false,seeking=false}){
      const t=now();
      if(hidden||!Number.isFinite(time)||!Number.isFinite(duration)||duration<=.25){
        lastTime=null;lastProgress=t;return;
      }
      if(lastTime===null){lastTime=time;lastProgress=t;return;}
      if(Math.abs(time-lastTime)>.009){
        // A 1-frame corrective seek is not proof of recovered playback.
        if(time>.12&&time<duration-.12)attempted=false;
        lastTime=time;lastProgress=t;return;
      }
      if(!attempted&&(time<=.10||duration-time<=.10)&&t-lastProgress>=(seeking?stallMs+1500:stallMs)){
        attempted=true;recover({time,duration,stalledMs:t-lastProgress,seeking,target:Math.min(1/30,duration/2)});
      }
    },
  };
}
