import {commonPiperKind} from './piper-chunks.mjs';
import {loadLocalGreeting} from './local-piper.js';
import {voiceContext} from './speech-level.js';

const lines={
 female:{day:'Привіт! Як до тебе звертатися?',night:'Не спиться? Як до тебе звертатися?'},
 male:{day:'Привіт! Я Марко, а тебе як звати?',night:'Не спиться? Я Марко, а тебе як звати?'},
};
const version='r1';
export const neuralStateMs=200;
export const neutralNeuralClips=['listen','think'];
export const neuralSpeechClips=['hello','aha','understand','bye','farewell','day','night'];

export function neuralClipFor(text,gender,lang){
 if(lang!=='uk'||!Object.hasOwn(lines,gender)||typeof text!=='string')return null;
 const value=text.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/'/gu,'’');
 for(const [key,line] of Object.entries(lines[gender]))if(value===line)return key;
 const kind=commonPiperKind(value);
 if(kind===(gender==='male'?'marko-farewell':'mira-farewell'))return 'farewell';
 return ['hello','aha','understand','bye'].includes(kind)?kind:null;
}
export function localNeuralPhase({active,playing,remote,thinking,fallback,ready}){
 if(playing)return 'speak';
 if(!active)return 'off';
 if(remote)return 'stream';
 if(fallback||!ready)return '3d';
 return thinking?'think':'listen';
}

const videos=new Map(), waveBuffers=new Map();
export function loadNeuralVideo(gender,kind){
 if(!Object.hasOwn(lines,gender)||![...neutralNeuralClips,...neuralSpeechClips].includes(kind))return Promise.reject(Error('Unknown video clip'));
 const id=gender+'-'+kind;
 if(videos.has(id))return videos.get(id);
 const pending=(async()=>{
   const base=new URL(import.meta.env.BASE_URL,document.baseURI);
   const url=new URL('neural-call/'+version+'/'+id+'.mp4',base);
   const cache=await globalThis.caches?.open('tykho-neural:'+base.pathname+':'+version).catch(()=>null);
   let reply=await cache?.match(url.href).catch(()=>null);
   const cached=!!reply;
   if(!reply)reply=await fetch(url,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});
   // Request the whole MP4, then use a Blob URL: Safari's media byte ranges
   // don't depend on HTTP Range responses from the service worker when offline.
   if(reply.status!==200||!/^video\/mp4(?:;|$)/i.test(reply.headers.get('content-type')||''))throw Error('Missing video clip');
   const blob=await reply.blob();
   if(blob.size<1_000||blob.size>1_500_000)throw Error('Invalid video clip size');
   if(cache&&!cached)await cache.put(url.href,new Response(blob,{headers:{'content-type':'video/mp4'}})).catch(()=>{});
   return blob;
 })().catch(error=>{videos.delete(id);throw error});
 videos.set(id,pending);
 return pending;
}
export function loadNeuralVoice(gender,kind){
 const key=gender+'-'+kind;
 if(waveBuffers.has(key))return waveBuffers.get(key);
 const ctx=voiceContext();
 if(!ctx)return Promise.reject(Error('No audio context'));
 const variant=kind==='farewell'?(gender==='male'?'marko-farewell':'mira-farewell'):kind;
 const pending=loadLocalGreeting(gender,variant).then(wav=>ctx.decodeAudioData(wav.slice(0)))
   .catch(error=>{waveBuffers.delete(key);throw error});
 waveBuffers.set(key,pending);
 return pending;
}
export function startNeuralVoice(buffer,{volume,rateScale,onEnd,onLevel}){
 const ctx=voiceContext();
 if(!ctx||ctx.state!=='running')return null;
 const source=ctx.createBufferSource(), gain=ctx.createGain();
 const finish=()=>{
   if(!active)return;
   active=false;source.onended=null;
   try{source.stop()}catch{}
   source.disconnect();gain.disconnect();onEnd?.();
 };
 const setLevel=value=>{gain.gain.value=value};
 let active=true;
 source.buffer=buffer;source.playbackRate.value=rateScale;
 setLevel(volume);source.connect(gain);gain.connect(ctx.destination);
 source.onended=finish;
 const start=ctx.currentTime;
 try{source.start(start)}catch{finish();return null}
 onLevel?.(setLevel);
 return {cancel:finish,clock:()=>Math.max(0,ctx.currentTime-start)*rateScale};
}
