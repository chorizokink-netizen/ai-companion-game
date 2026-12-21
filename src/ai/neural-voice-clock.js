import {voiceContext} from './speech-level.js';

export function startNeuralVoice(buffer,{volume,rateScale,duration,onEnd,onLevel,clearSourceBuffer=false}){
 const ctx=voiceContext();
 if(!ctx||ctx.state!=='running')return null;
 const source=ctx.createBufferSource(), gain=ctx.createGain();
 const finish=()=>{
   if(!active)return;
   active=false;source.onended=null;
   try{source.stop()}catch{}
   source.disconnect();gain.disconnect();
   if(clearSourceBuffer)try{source.buffer=null;}catch{}
   onEnd?.();
 };
 const setLevel=value=>{gain.gain.value=value};
 let active=true;
 source.buffer=buffer;source.playbackRate.value=rateScale;
 setLevel(volume);source.connect(gain);gain.connect(ctx.destination);
 source.onended=finish;
 const start=ctx.currentTime;
 try{if(Number.isFinite(duration)&&duration>0&&duration<buffer.duration)source.start(start,0,duration);else source.start(start)}catch{finish();return null}
 onLevel?.(setLevel);
 return {cancel:finish,clock:()=>Math.max(0,ctx.currentTime-start)*rateScale};
}
