import {getEnabledCompanionSex} from '../../shared/companions.mjs';
import {callAcknowledgments} from './call-acknowledgment.mjs';
import {hasLocalPiper,loadCallAcknowledgment} from './local-piper.js';
import {voiceContext} from './speech-level.js';

const packs=new Map();
export function primeCallAcknowledgments(cast,lang){
  cast=getEnabledCompanionSex(cast);
  if(lang!=='uk'||!hasLocalPiper())return;
  try{
    const ctx=voiceContext();
    if(!ctx)return;
    const entries=packs.get(cast)??new Map();
    packs.set(cast,entries);
    for(const id of Object.keys(callAcknowledgments))if(!entries.has(id)){
      entries.set(id,null);
      void loadCallAcknowledgment(cast,id).then(wave=>ctx.decodeAudioData(wave.slice(0)))
        .then(buffer=>{
          if(!buffer||buffer.duration<.1||buffer.duration>1.3)throw Error('Invalid backchannel audio');
          entries.set(id,buffer);
        }).catch(()=>entries.delete(id));
    }
  }catch{}
}

export function readyCallAcknowledgments(cast){
  cast=getEnabledCompanionSex(cast);
  return [...packs.get(cast)??[]].filter(([,buffer])=>buffer).map(([id])=>id);
}

// Ready decoded PCM only: never fetch, decode, resume or synthesize on this path.
export function playCallAcknowledgment(cast,id,{volume,rateScale,speechEndedAt,onEnd}){
  cast=getEnabledCompanionSex(cast);
  let ctx,source,gain,done,timer;
  try{
    ctx=voiceContext();
    const buffer=packs.get(cast)?.get(id);
    if(!buffer||ctx?.state!=='running'||volume<=0)return null;
    source=ctx.createBufferSource();gain=ctx.createGain();
    let active=true,release;
    done=new Promise(resolve=>{release=resolve});
    const finish=()=>{
      if(!active)return;
      active=false;clearTimeout(timer);source.onended=null;
      try{source.stop()}catch{}
      source.disconnect();gain.disconnect();
      release();
      onEnd?.();
    };
    source.buffer=buffer;source.playbackRate.value=rateScale;
    gain.gain.value=volume*.78;source.connect(gain);gain.connect(ctx.destination);
    source.onended=finish;
    const start=ctx.currentTime;
    source.start(start);
    performance.mark('tykho:call-ack-start',{detail:{cast,id,speechEndedAt}});
    timer=setTimeout(finish,buffer.duration*1000/rateScale+125);
    return {done,cancel:finish,buffer,clock:()=>Math.max(0,ctx.currentTime-start)*rateScale};
  }catch{
    clearTimeout(timer);
    source?.disconnect();gain?.disconnect();
    return null;
  }
}
