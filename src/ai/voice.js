import {speechTag} from './companion.js';
import {nativePlugin} from './platform.js';
import {createVisemeClock,estimateVisemes,normalizeVisemeTimings,sampleVisemes} from './visemes.js';
import {idleSpeech, pcmSpeechLevel, primeVoiceContext, pronunciationEstimate, voiceContext} from './speech-level.js';

const remove=handle=>Promise.resolve(handle?.remove()).catch(()=>{});
const call=(fn)=>Promise.resolve().then(fn);
let playback,sequence=0;

function startNativeRecognition(plugin,lang,{onText,onStart,onEnd,onError}){
  let active=true,stopPending=false,started=false,timer;
  const handles=[];
  const close=()=>{
    if(!active)return false;
    active=false;
    clearTimeout(timer);
    handles.splice(0).forEach(remove);
    return true;
  };
  const finish=error=>{
    if(!close())return;
    if(error)onError(error);
    onEnd();
  };
  async function add(name,handler){
    const handle=await plugin.addListener(name,data=>{if(active)handler(data)});
    if(active)handles.push(handle);else await remove(handle);
  }
  async function stop(){
    stopPending=true;
    if(!active||!started)return;
    try{
      await plugin.stop();
      if(active)timer=setTimeout(()=>{call(()=>plugin.cancel()).catch(()=>{});finish('no-speech')},5000);
    }catch{finish('audio-capture')}
  }
  (async()=>{
    try{
      await Promise.all([
        add('result',data=>{if(data?.transcript?.trim())onText(data.transcript.trim())}),
        add('error',data=>finish(data?.error||'audio-capture')),
        add('end',()=>finish())
      ]);
      if(!active)return;
      const service=await plugin.availability();
      if(!active)return;
      if(!service.available){finish('service-unavailable');return}
      await plugin.start({lang:speechTag(lang)});
      if(!active){call(()=>plugin.cancel()).catch(()=>{});return}
      started=true;
      onStart?.();
      if(stopPending)void stop();
    }catch(error){finish(error?.code||'audio-capture')}
  })();
  return {stop,abort(){
    if(!close())return;
    call(()=>plugin.cancel()).catch(()=>{});
    onEnd();
  }};
}

function speakNative(plugin,line,lang,{onStart,onEnd,onError}){
  playback?.cancel();
  const requestId=String(++sequence);
  const handles=[];
  let active=true;
  const envelope=pronunciationEstimate(line);
  const mouth=createVisemeClock(line,lang);
  const cancel=()=>{
    if(!active)return;
    active=false;envelope.stop();mouth.stop();handles.splice(0).forEach(remove);
    if(playback?.requestId===requestId)playback=null;
  };
  playback={requestId,cancel,plugin,read:envelope.read,readVisemes:mouth.read};
  const finish=(error)=>{
    if(!active)return;
    cancel();
    if(error)onError?.(error);
    onEnd?.();
  };
  async function add(event,handler){
    const handle=await plugin.addListener(event,data=>{
      if(active&&data?.requestId===requestId)handler(data);
    });
    if(active)handles.push(handle);else await remove(handle);
  }
  (async()=>{
    try{
      await Promise.all([
        add('speechStart',()=>{envelope.start();mouth.start();onStart?.()}),
        add('speechEnd',()=>finish()),
        add('speechError',data=>finish(data?.error||'speech-error'))
      ]);
      if(active)await plugin.speak({text:line,lang:speechTag(lang),rate:.9,requestId});
    }catch(error){finish(error?.code||'speech-error')}
  })();
  return true;
}

export function stopSpeech(){
  const plugin=playback?.plugin??nativePlugin('CompanionSpeech');
  playback?.cancel();
  if(plugin?.stopSpeaking)call(()=>plugin.stopSpeaking()).catch(()=>{});
  globalThis.window?.speechSynthesis?.cancel();
}

export function unlockSpeech(){
  primeVoiceContext();
  if(nativePlugin('CompanionSpeech'))return;
  const engine=window.speechSynthesis;
  if(!engine||!window.SpeechSynthesisUtterance)return;
  // iOS may only unlock its synthesizer during a real tap.
  try{
    engine.resume();
    const unlock=new window.SpeechSynthesisUtterance('Hi');
    unlock.volume=0;
    engine.speak(unlock);
  }catch{}
}
export function readSpeechVisemes(){return playback?.readVisemes?.()??null}

export function readSpeechLevel(){
  return playback?.read?.() ?? idleSpeech;
}

function speakBrowser(line,lang,{onStart,onEnd,onError}){
  const host=globalThis.window;
  const engine=host?.speechSynthesis;
  if(!engine||!host.SpeechSynthesisUtterance)return false;
  const envelope=pronunciationEstimate(line);
  const mouth=createVisemeClock(line,lang);
  let utterance;
  const task={read:envelope.read,readVisemes:mouth.read,cancel(){
    if(playback===task)playback=null;
    envelope.stop();mouth.stop();
    if(utterance)utterance.onstart=utterance.onend=utterance.onerror=utterance.onboundary=null;
  }};
  try{
    engine.cancel();
    engine.resume();
    utterance=new host.SpeechSynthesisUtterance(line);
    utterance.lang=speechTag(lang);
    utterance.rate=.9;
    const voice=engine.getVoices().find(v=>v.lang.toLowerCase().startsWith(lang));
    if(voice)utterance.voice=voice;
    utterance.onstart=()=>{if(playback===task){envelope.start();mouth.start();onStart?.()}};
    utterance.onboundary=e=>{if(playback===task&&e.name!=='sentence'){envelope.boundary(e.charIndex);mouth.boundary(e.charIndex)}};
    utterance.onend=()=>{if(playback===task){task.cancel();onEnd?.()}};
    utterance.onerror=e=>{
      if(playback!==task)return;
      task.cancel();
      if(e.error!=='canceled'&&e.error!=='interrupted')onError?.(e.error);
      onEnd?.();
    };
    playback=task;
    engine.speak(utterance);
    return true;
  }catch{task.cancel();return false}
}

function speakWave(wave, fallback, {onStart,onEnd,onError,text,lang,visemes}){
  let ctx;
  try{ctx=voiceContext()}catch{return false}
  if(!ctx)return false;
  let source,analyser,started=false,timer,startTime=0,rate=1;
  const timed=normalizeVisemeTimings(visemes),estimated=estimateVisemes(text,lang);
  const shapes=timed??estimated.spans;
  const state={source:'pcm',level:0};
  const samples=new Float32Array(512);
  const task={
    readVisemes(){return started?sampleVisemes(shapes,(ctx.currentTime-startTime)*1000*rate):null},
    read(){
      if(!started||ctx.state!=='running')return idleSpeech;
      analyser.getFloatTimeDomainData(samples);
      state.level=pcmSpeechLevel(samples);
      return state;
    },
    cancel(){
      if(playback!==task)return;
      playback=null;
      started=false;
      clearTimeout(timer);
      if(source){
        source.onended=null;
        try{source.stop()}catch{}
        source.disconnect();
      }
      analyser?.disconnect();
    },
  };
  playback=task;
  (async()=>{
    try{
      if(ctx.state!=='running'){
        // A genuine Send/settings tap prepares this context. If the OS still
        // does not allow sound, keep the platform speech fallback.
        await Promise.race([ctx.resume(),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('Audio gesture unavailable')),500);
        })]);
        clearTimeout(timer);
      }
      if(playback!==task)return;
      const buffer=await ctx.decodeAudioData(wave.slice(0));
      if(playback!==task)return;
      if(ctx.state!=='running'||buffer.duration<=0||buffer.duration>25)
        throw new Error('Unsupported reply audio');
      analyser=ctx.createAnalyser();
      analyser.fftSize=samples.length;
      source=ctx.createBufferSource();
      source.buffer=buffer;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      source.onended=()=>{if(playback===task){task.cancel();onEnd?.()}};
      rate=timed?1:estimated.duration/Math.max(1,buffer.duration*1000);
      startTime=ctx.currentTime;
      source.start(startTime);
      started=true;
      onStart?.();
    }catch{
      if(playback!==task)return;
      task.cancel();
      if(!fallback()){onError?.('voice-audio');onEnd?.()}
    }
  })();
  return true;
}

export function speakLine(line,lang,{onStart,onEnd,onError,wave,visemes}={}){
  const handlers={onStart,onEnd,onError};
  const plugin=nativePlugin('CompanionSpeech');
  const previous=playback;
  previous?.cancel();
  if(previous?.plugin?.stopSpeaking)call(()=>previous.plugin.stopSpeaking()).catch(()=>{});
  if(previous&&!previous.plugin)globalThis.window?.speechSynthesis?.cancel();
  const fallback=()=>plugin?.speak?speakNative(plugin,line,lang,handlers):speakBrowser(line,lang,handlers);
  return wave&&speakWave(wave,fallback,{...handlers,text:line,lang,visemes})||fallback();
}
export function startRecognition(lang,{onText,onStart,onEnd,onError}){
  const plugin=nativePlugin('CompanionSpeech');
  if(plugin?.start)return startNativeRecognition(plugin,lang,{onText,onStart,onEnd,onError});
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition)return null;
  const r=new Recognition();
  r.lang=speechTag(lang);
  r.interimResults=false;
  r.continuous=false;
  r.maxAlternatives=1;
  r.onstart=onStart;
  r.onresult=e=>{
    const transcript=e.results[e.resultIndex??0]?.[0]?.transcript;
    if(transcript)onText(transcript);
  };
  r.onend=onEnd;
  r.onerror=e=>onError(e.error);
  // Safari's permission request must come from this user gesture.
  r.start();
  return r;
}
