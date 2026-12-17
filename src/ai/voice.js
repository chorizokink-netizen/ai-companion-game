import {speechTag} from './companion.js';
import {nativePlugin} from './platform.js';
import {hasLocalPiper,streamLocalPiper} from './local-piper.js';
import {piperStyle,readPiperStyle} from './piper-style.mjs';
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

function speakNative(plugin,line,lang,{onStart,onEnd,onError,rateScale,volume}){
  playback?.cancel();
  const requestId=String(++sequence);
  const handles=[];
  let active=true;
  const envelope=pronunciationEstimate(line);
  const cancel=()=>{
    if(!active)return;
    active=false;envelope.stop();handles.splice(0).forEach(remove);
    if(playback?.requestId===requestId)playback=null;
  };
  playback={requestId,cancel,plugin,read:envelope.read};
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
        add('speechStart',()=>{envelope.start();onStart?.()}),
        add('speechEnd',()=>finish()),
        add('speechError',data=>finish(data?.error||'speech-error'))
      ]);
      if(active)await plugin.speak({text:line,lang:speechTag(lang),rate:.9*rateScale,volume,requestId});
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
export function readSpeechLevel(){
  return playback?.read?.() ?? idleSpeech;
}

function speakBrowser(line,lang,{onStart,onEnd,onError,onBoundary,companion,rateScale,volume}){
  const host=globalThis.window;
  const engine=host?.speechSynthesis;
  if(!engine||!host.SpeechSynthesisUtterance)return false;
  const envelope=pronunciationEstimate(line);
  let utterance;
  const task={read:envelope.read,cancel(){
    if(playback===task)playback=null;
    envelope.stop();
    if(utterance)utterance.onstart=utterance.onend=utterance.onerror=utterance.onboundary=null;
  }};
  try{
    engine.cancel();
    engine.resume();
    utterance=new host.SpeechSynthesisUtterance(line);
    utterance.lang=speechTag(lang);
    utterance.rate=.9*rateScale;
    utterance.volume=volume;
    if(companion)utterance.pitch=companion==='male'?.84:1.12;
    const voice=engine.getVoices().find(v=>v.lang.toLowerCase().startsWith(lang));
    if(voice)utterance.voice=voice;
    utterance.onstart=()=>{if(playback===task){envelope.start();onStart?.()}};
    utterance.onboundary=e=>{if(playback===task&&e.name!=='sentence'){envelope.boundary(e.charIndex);onBoundary?.(e.charIndex)}};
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

function speakWave(wave, fallback, {onStart,onEnd,onError,onAudioClock,rateScale,volume,prepareSpeech,prepareVisual}){
  let ctx;
  try{ctx=voiceContext()}catch{return false}
  if(!ctx)return false;
  let source,analyser,gain,started=false,timer,startTimer,visual;
  const visualSignal=prepareVisual?new AbortController():null;
  const state={source:'pcm',level:0};
  const samples=new Float32Array(512);
  const task={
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
      visualSignal?.abort();visual?.finish();
      clearTimeout(timer);clearTimeout(startTimer);
      if(source){
        source.onended=null;
        try{source.stop()}catch{}
        source.disconnect();
      }
      analyser?.disconnect();
      gain?.disconnect();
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
      if(rateScale!==1)source.playbackRate.value=rateScale;
      source.connect(analyser);
      if(volume!==1){
        gain=ctx.createGain();gain.gain.value=volume;
        analyser.connect(gain);gain.connect(ctx.destination);
      }else analyser.connect(ctx.destination);
      const finish=()=>{if(playback===task){task.cancel();onEnd?.()}};
      source.onended=finish;
      const preparation=prepareVisual?.(wave,{rate:rateScale,signal:visualSignal.signal});
      if(preparation){try{visual=await preparation}catch{}if(playback!==task){visual?.finish();return;}}
      const offset=visual?.elapsed?.()??0;
      if(visual&&(offset>.12||offset>=buffer.duration-.035)){visual.finish();visual=null;}
      const initial=visual?offset:0;
      const lead=visual?0:Math.max(0,prepareSpeech?.()||0);
      const audioStart=ctx.currentTime+lead/1000;
      const clock=()=>Math.max(0,ctx.currentTime-audioStart)*rateScale+initial;
      source.start(audioStart,initial);
      visual?.align?.(clock);
      // WebKit can lose the ended event when its audio device is throttled or
      // suspended, e.g. in a restored call. Don't wedge the streaming queue.
      timer=setTimeout(finish,lead+(buffer.duration-initial)*1000/rateScale+1250);
      const begin=()=>{
        if(playback!==task)return;
        started=true;onStart?.();
        onAudioClock?.(clock,buffer.duration*1000,buffer);
      };
      if(lead)startTimer=setTimeout(begin,lead);else begin();
    }catch{
      if(playback!==task)return;
      task.cancel();
      if(!fallback()){onError?.('voice-audio');onEnd?.()}
    }
  })();
  return true;
}

export function speakLine(line,lang,{onStart,onEnd,onError,onAudioClock,onBoundary,wave,companion,rateScale=1,volume=1,signal,waitFor,voiceStyle,prepareSpeech,prepareVisual}={}){
  if(signal?.aborted)return false;
  const handlers={onStart,onEnd,onError,onAudioClock,onBoundary,companion,rateScale,volume,prepareSpeech,prepareVisual};
  const plugin=nativePlugin('CompanionSpeech');
  const previous=playback;
  previous?.cancel();
  if(previous?.plugin?.stopSpeaking)call(()=>previous.plugin.stopSpeaking()).catch(()=>{});
  if(previous&&!previous.plugin)globalThis.window?.speechSynthesis?.cancel();
  const style=readPiperStyle(voiceStyle);
  const profile=piperStyle(style);
  const fallbackHandlers=style?{...handlers,rateScale:rateScale*(profile.speed/.95),volume:volume*profile.gain}:handlers;
  const fallback=()=>plugin?.speak?speakNative(plugin,line,lang,fallbackHandlers):speakBrowser(line,lang,fallbackHandlers);
  if(wave)return speakWave(wave,fallback,handlers)||fallback();
  // Native platforms and non-Ukrainian locales retain their existing speech path.
  if(plugin?.speak||lang!=='uk'||!hasLocalPiper())return fallback();
  return speakLocalStream(line,fallback,{...handlers,signal,waitFor,voiceStyle:style});
}

function speakLocalStream(line,fallback,{onStart,onEnd,onError,onAudioClock,rateScale,volume,companion,signal,waitFor,voiceStyle,prepareSpeech,prepareVisual}){
  let ctx;
  try{ctx=voiceContext()}catch{}
  if(!ctx)return fallback();
  const controller=new AbortController();
  const samples=new Float32Array(512), state={source:'pcm',level:0};
  const queue=[];
  let analyser,gain,source,release,timer,wake,done=false,failed=false,started=false,earliest=0;
  const notify=()=>{const fn=wake;wake=null;fn?.()};
  const abort=()=>task.cancel();
  const task={
    read(){
      if(!source||ctx.state!=='running')return idleSpeech;
      analyser.getFloatTimeDomainData(samples);
      state.level=pcmSpeechLevel(samples);
      return state;
    },
    cancel(){
      if(playback!==task)return;
      playback=null;
      signal?.removeEventListener('abort',abort);
      controller.abort();
      notify();
      release?.();
      analyser?.disconnect();
      gain?.disconnect();
    },
  };
  playback=task;
  signal?.addEventListener('abort',abort,{once:true});
  // Start decode on arrival so the next buffer is ready during playback.
  void streamLocalPiper(line,companion,controller.signal,chunk=>{
    if(playback!==task)return;
    const buffer=ctx.decodeAudioData(chunk.wave.slice(0)).catch(()=>null);
    queue.push({source:chunk.source,text:chunk.text,index:chunk.index,style:chunk.style,gap:chunk.gap,buffer,wave:prepareVisual?chunk.wave:null});notify();
  },{voiceStyle}).then(()=>{done=true;notify()},()=>{failed=true;done=true;notify()});

  void (async()=>{
    try{
      // The worker is already synthesizing. Hold only the output so the
      // optional recorded backchannel and the reply cannot overlap.
      if(waitFor)await waitFor;
      if(playback!==task)return;
      if(ctx.state!=='running'){
        let deadline;
        try{
          await Promise.race([ctx.resume(),new Promise((_,reject)=>{
            deadline=setTimeout(()=>reject(Error('Audio gesture unavailable')),500);
          })]);
        }finally{clearTimeout(deadline)}
      }
      if(playback!==task)return;
      analyser=ctx.createAnalyser();
      analyser.fftSize=samples.length;
      gain=ctx.createGain();gain.gain.value=volume;
      analyser.connect(gain);gain.connect(ctx.destination);
      while(playback===task){
        if(!queue.length){
          if(done)break;
          await new Promise(resolve=>{wake=resolve});
          continue;
        }
        const {buffer:decoded,source:kind,text,index,style,gap,wave}=queue.shift();
        const buffer=await decoded;
        if(playback!==task)return;
        if(!buffer||buffer.duration<=0||buffer.duration>25||ctx.state!=='running')
          throw Error('Unsupported reply audio');
        const profile=piperStyle(style),playRate=rateScale*profile.pitch;
        let visual;
        const preparation=wave&&prepareVisual?.(wave,{rate:playRate,signal:controller.signal});
        if(preparation){try{visual=await preparation}catch{}if(playback!==task){visual?.finish();return;}}
        await new Promise(resolve=>{
          const node=ctx.createBufferSource();
          source=node;
          node.buffer=buffer;node.playbackRate.value=playRate;
          node.connect(analyser);
          let startTimer;
          release=()=>{
            clearTimeout(timer);clearTimeout(startTimer);
            release=null;source=null;node.onended=null;
            visual?.finish();
            try{node.stop()}catch{}
            node.disconnect();resolve();
          };
          try{
            node.onended=release;
            const offset=visual?.elapsed?.()??0;
            if(visual&&(offset>.12||offset>=buffer.duration-.035)){visual.finish();visual=null;}
            const initial=visual?offset:0;
            const lead=!visual&&!started&&kind==='piper'?Math.max(0,prepareSpeech?.()||0):0;
            const audioStart=Math.max(ctx.currentTime+lead/1000,earliest);
            const clock=()=>Math.max(0,ctx.currentTime-audioStart)*playRate+initial;
            gain.gain.setValueAtTime(volume*profile.gain,audioStart);
            node.start(audioStart,initial);
            visual?.align?.(clock);
            earliest=audioStart+(buffer.duration-initial)/playRate+(gap??0)/1000;
            timer=setTimeout(release,(audioStart-ctx.currentTime+(buffer.duration-initial)/playRate)*1000+1250);
            const audioAt=performance.now()+Math.max(0,audioStart-ctx.currentTime)*1000;
            const begin=()=>{
              if(playback!==task)return;
              if(!started){
                started=true;
                performance.mark('tykho:local-voice-start',{detail:{source:kind,cast:companion==='male'?'male':'female',audioAt}});
                onStart?.();
              }
              if(playback!==task)return;
              performance.mark('tykho:local-voice-chunk',{detail:{index,durationMs:buffer.duration*1000,style}});
              // Keep the clock, duration and decoded PCM used by the face.
              // The fourth arg is the text for this clip's own timing.
              onAudioClock?.(clock,buffer.duration*1000,buffer,text,style,Math.max(0,audioStart-ctx.currentTime)*1000);
            };
            if(lead)startTimer=setTimeout(begin,lead);else begin();
          }catch(error){release?.();throw error}
        });
      }
      if(playback!==task)return;
      if(failed||!started)throw Error('Local speech unavailable');
      task.cancel();onEnd?.();
    }catch{
      if(playback!==task)return;
      task.cancel();
      // Never restart a half-spoken reply in a different voice.
      if(started||!fallback()){onError?.('voice-audio');onEnd?.()}
    }
  })();
  return true;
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
