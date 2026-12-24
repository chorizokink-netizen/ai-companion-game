// Some native MP4 loops can remain at time zero with a live video element.
// After a measured boundary stall, try one seek and (if it fails) one
// teardown/reload of that same clip, never an additional decoded source.
export function nativeLoopStall({now=()=>performance.now(),stallMs=1000,reloadWaitMs=1500,recover}) {
  let lastTime=null,lastProgress=now(),phase=0,lastAction=0;
  return {
    sample({time,duration,hidden=false,seeking=false}){
      const t=now();
      if(hidden||!Number.isFinite(time)||!Number.isFinite(duration)||duration<=.25){
        lastTime=null;lastProgress=t;return;
      }
      if(lastTime===null){lastTime=time;lastProgress=t;return;}
      if(Math.abs(time-lastTime)>.009){
        // A 1-frame corrective seek is not proof of recovered playback.
        if(time>.12&&time<duration-.12)phase=0;
        lastTime=time;lastProgress=t;return;
      }
      if(time>.10&&duration-time>.10)return;
      if(phase===0&&t-lastProgress>=(seeking?stallMs+1500:stallMs)){
        phase=1;lastAction=t;recover({action:'seek',time,duration,stalledMs:t-lastProgress,seeking,target:Math.min(1/30,duration/2)});
      }else if(phase===1&&t-lastAction>=reloadWaitMs&&t-lastProgress>=reloadWaitMs){
        phase=2;lastAction=t;recover({action:'reload',time,duration,stalledMs:t-lastProgress,seeking});
      }
    },
  };
}
