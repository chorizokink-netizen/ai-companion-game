import {speechTag} from './companion.js';
import {openCallMic} from './call-stt.js';
import {createCallTurnQueue} from './call-turn-queue.js';
import {speakLine,stopSpeech,unlockSpeech} from './voice.js';

const echoWindow=1600, startTimeout=15000, speechTimeout=30000, maxReconnects=4;
const initial=Object.freeze({active:false,microphone:false,listening:false,speaking:false,recognition:'idle',error:null});
const browserClock={
  now:()=>performance.now(),
  setTimeout:(callback,ms)=>setTimeout(callback,ms),
  clearTimeout:id=>clearTimeout(id),
};
const synthesis={speak:speakLine,stop:stopSpeech,unlock:unlockSpeech};
const normalizeWords=text=>String(text).toLocaleLowerCase().replace(/[’ʼ']/gu,'').match(/[\p{L}\p{N}]+/gu)??[];

/** Speaker output is often audible to browser dictation. Drop only unmistakable
 * copies from the recent utterance, not arbitrary nearby speech or all short
 * answers. Without an isolated audio path we cannot guarantee acoustic echo
 * cancellation or distinguish a user deliberately repeating a long phrase. */
export function resemblesCallEcho(transcript,spoken){
  const words=normalizeWords(transcript), heard=normalizeWords(spoken);
  if(!words.length||!heard.length)return false;
  if(words.length===heard.length&&words.every((word,i)=>word===heard[i]))return true;
  if(words.length<3||spoken.length<12)return false;
  if(heard.some((_,i)=>words.every((word,j)=>word===heard[i+j])))return true;
  if(words.length<5)return false;
  // Recognizers sometimes add/drop one word. Permit one edit only when a
  // longer, mostly exact portion aligns; don't discard merely topical speech.
  for(let i=0;i<heard.length;i++){
    let j=0,k=i,edits=0;
    while(j<words.length&&k<heard.length&&edits<=1){
      if(words[j]===heard[k]){j++;k++;continue}
      edits++;
      if(words[j+1]===heard[k])j++;
      else if(words[j]===heard[k+1])k++;
      else{j++;k++}
    }
    if(edits<=1&&j>=words.length-(edits===0?1:0))return true;
  }
  return false;
}

/** One call at a time for this view. The consumer owns message history and
 * sending, and should ignore awaited replies after end(). No recording begins
 * before accept({microphone:true}) or setMicrophone(true) from a user gesture. */
export function createVoiceCall({
  lang='uk',host=globalThis.window,onState=()=>{},onUtterance=()=>{},onTurnPreview=()=>{},onInterrupt=()=>{},onHumanActivity=()=>{},onHumanWords=()=>{},
  clock=browserClock,audio=synthesis,canTranscribe=()=>false,transcribe,openMic=openCallMic,
}={}){
  let state=initial, session=null, serverMic=null, retry=null, output=null, external=null, lastOutput=null;
  let disruptions=0;
  const turns=createCallTurnQueue(clock,(text,timing)=>{
    if(state.active&&state.microphone)onUtterance(text,timing);
  },(text,timing)=>{if(state.active&&state.microphone)onTurnPreview(text,timing)});

  function update(patch){
    const changed=Object.keys(patch).some(k=>state[k]!==patch[k]);
    if(changed){state=Object.freeze({...state,...patch});onState(state)}
  }
  function stopRetry(){
    if(retry!==null)clock.clearTimeout(retry);
    retry=null;
  }
  function detach(run,abort=false){
    if(session!==run)return;
    session=null;
    if(run.speech)onHumanActivity(false);
    clock.clearTimeout(run.timer);
    const r=run.recognizer;
    r.onstart=r.onaudiostart=r.onaudioend=r.onspeechstart=r.onspeechend=r.onresult=r.onerror=r.onend=null;
    if(abort)try{r.abort()}catch{}
  }
  function stopServerMic(){
    if(serverMic?.speech||serverMic?.turn)onHumanActivity(false);
    serverMic?.abort.abort();
    serverMic=null;
  }
  function textOnly(error){
    turns.clear();
    stopServerMic();
    stopRetry();
    if(session)detach(session,true);
    update({microphone:false,listening:false,recognition:'text-only',error});
  }
  function fallback(error){
    if(lang!=='uk'||!transcribe||!canTranscribe()||!state.active||!state.microphone
        ||['not-allowed','service-not-allowed','permission-denied','aborted'].includes(error)){
      textOnly(error);return;
    }
    if(serverMic)return;
    stopRetry();
    if(session)detach(session,true);
    turns.clear();
    const run={abort:new AbortController(),turn:null,echo:null};
    serverMic=run;
    update({listening:false,recognition:'starting',error:null});
    void openMic(host,{
      signal:run.abort.signal,
      isPlaying:()=>!!external||!!output?.started,
      onStart(){
        if(serverMic!==run)return;
        run.speech=true;onHumanActivity(true);
        run.echo=echoAtSpeechStart();
        run.turn?.abort();
        run.turn=null;
        interruptInternal();
        onInterrupt();
      },
      onQuiet(){if(serverMic===run){run.speech=false;onHumanActivity(false)}},
      onAudio(wave,timing){
        if(serverMic!==run)return;
        run.turn?.abort();
        const turn=new AbortController();
        const echo=run.echo;
        run.turn=turn;run.speech=false;
        const signal=AbortSignal.any([turn.signal,run.abort.signal]);
        void Promise.resolve().then(()=>transcribe(wave,{signal})).then(text=>{
          if(serverMic===run&&!signal.aborted&&text&&(!echo||!resemblesCallEcho(text,echo))){
            onHumanWords(text);
            onUtterance(text,{...timing,recognizedAt:clock.now(),source:'whisper'});
          }
        }).catch(()=>{if(serverMic===run&&!signal.aborted)textOnly('service-unavailable')})
          .finally(()=>{if(serverMic===run&&run.turn===turn){run.turn=null;onHumanActivity(false)}});
      },
    }).then(()=>{
      if(serverMic===run)update({listening:true,recognition:'server-listening',error:null});
    }).catch(cause=>{if(serverMic===run)textOnly(cause?.name==='NotAllowedError'?'not-allowed':error)});
  }
  function interruptInternal(publish=true){
    if(!output)return false;
    const token=output;
    output=null;
    clock.clearTimeout(token.timer);
    if(token.started)lastOutput={text:token.text,until:clock.now()+echoWindow};
    try{audio.stop()}catch{}
    if(publish)update({speaking:false});
    return true;
  }
  function echoAtSpeechStart(){
    return external|| (output?.started?output.text:lastOutput?.until>=clock.now()?lastOutput.text:null);
  }
  function resetListening(run,abort=false){
    if(session!==run)return;
    if(run.speech)turns.ended();
    detach(run,abort);
    if(!state.active||!state.microphone)return;
    disruptions++;
    if(disruptions>maxReconnects){fallback('service-unavailable');return}
    const wait=Math.min(250*2**(disruptions-1),2000);
    retry=clock.setTimeout(()=>{
      retry=null;
      if(state.active&&state.microphone)openRecognizer();
    },wait);
    update({listening:false,recognition:'starting'});
  }
  function began(run){
    if(session!==run)return;
    clock.clearTimeout(run.timer);
    update({listening:true,recognition:'listening',error:null});
  }
  function openRecognizer(){
    const Recognition=host?.webkitSpeechRecognition||host?.SpeechRecognition;
    if(!Recognition){fallback('unsupported');return !!serverMic}
    let r;
    try{r=new Recognition()}catch{fallback('audio-capture');return false}
    const run={recognizer:r,seen:new Set(),echo:null,timer:null};
    session=run;
    r.lang=speechTag(lang);
    r.continuous=true;
    r.interimResults=true;
    r.maxAlternatives=1;
    r.onstart=()=>began(run);
    r.onaudiostart=()=>began(run);
    r.onaudioend=()=>{
      if(session===run)update({listening:false,recognition:'starting'});
    };
    const speechBegan=()=>{
      if(session!==run||run.speech)return;
      run.speech=true;turns.began();onHumanActivity(true);
      run.echo=echoAtSpeechStart();
      // Browser VAD: silence the current audio immediately, before any text.
      interruptInternal();
      onInterrupt();
    };
    r.onspeechstart=speechBegan;
    r.onspeechend=()=>{if(session===run){turns.ended();run.speech=false;onHumanActivity(false)}};
    r.onresult=event=>{
      if(session!==run)return;
      const finals=[];
      let interim='';
      for(let i=event.resultIndex??0;i<event.results.length;i++){
        const entry=event.results[i],text=entry[0]?.transcript?.trim();
        if(!entry.isFinal){if(text)interim=text;continue}
        if(run.seen.has(i))continue;
        run.seen.add(i);
        if(text)finals.push(text);
      }
      const echo=run.echo??echoAtSpeechStart();
      if(interim&&(!echo||!resemblesCallEcho(interim,echo))){
        speechBegan(); // Engines can omit the speechstart event.
        turns.began();
        onHumanWords(interim);
        // Updated hypotheses keep a pause from committing the prior clause.
        // If the engine omits speechend, its final will restart the quiet window.
      }
      if(!finals.length)return;
      const text=finals.filter(line=>!echo||!resemblesCallEcho(line,echo)).join(' ');
      if(!text){
        if(!interim){run.speech=false;turns.ended();onHumanActivity(false)}
        return;
      }
      const stoppedLocal=interruptInternal();
      if(stoppedLocal||external)onInterrupt();
      disruptions=0;
      onHumanWords(text);
      if(!interim){run.speech=false;onHumanActivity(false)}
      turns.finals(text,{withoutEnd:!interim});
      if(!interim)run.echo=null;
    };
    r.onerror=event=>{
      if(session!==run)return;
      const error=event.error||'audio-capture';
      if(error==='no-speech')resetListening(run,true);
      else fallback(error);
    };
    r.onend=()=>resetListening(run);
    run.timer=clock.setTimeout(()=>{
      if(session===run)fallback('service-unavailable');
    },startTimeout);
    try{
      // Do not defer the first start out of the acceptance / microphone tap.
      r.start();
      return session===run;
    }catch(error){
      fallback(error?.name==='NotAllowedError'?'not-allowed':'audio-capture');
      return false;
    }
  }

  return {
    accept({microphone=false}={}){
      if(state.active)return;
      disruptions=0;
      lastOutput=null;
      try{audio.unlock?.()}catch{}
      update({active:true,microphone:false,listening:false,speaking:false,recognition:'idle',error:null});
      if(microphone)this.setMicrophone(true);
    },
    setMicrophone(enabled){
      if(!state.active)return false;
      if(enabled){
        if(state.microphone)return true;
        disruptions=0;
        update({microphone:true,listening:false,recognition:'starting',error:null});
        return openRecognizer();
      }
      turns.clear();
      stopRetry();
      if(session)detach(session,true);
      stopServerMic();
      update({microphone:false,listening:false,recognition:'idle',error:null});
      return true;
    },
    speak(line,{lang:replyLanguage=lang,wave,onBoundary,onAudioClock,rateScale,volume,companion,waitFor,voiceStyle,prepareSpeech,prepareVisual}={}){
      if(!state.active||typeof line!=='string'||!line.trim())return false;
      interruptInternal();
      const token={text:line,started:false,timer:null};
      output=token;
      const finish=(error)=>{
        if(output!==token)return;
        output=null;
        clock.clearTimeout(token.timer);
        if(token.started)lastOutput={text:line,until:clock.now()+echoWindow};
        update(error?{speaking:false,error}:{speaking:false});
      };
      token.timer=clock.setTimeout(()=>{
        if(output===token){interruptInternal();update({error:'speech-unavailable'})}
      },speechTimeout);
      try{
        const supported=audio.speak(line,replyLanguage,{
          wave,onBoundary,onAudioClock,rateScale,volume,companion,waitFor,voiceStyle,prepareSpeech,prepareVisual,
          onStart:()=>{
            if(output!==token)return;
            token.started=true;
            update({speaking:true});
          },
          onEnd:()=>finish(),
          onError:()=>finish('speech-unavailable'),
        });
        if(!supported)finish('speech-unavailable');
        return !!supported;
      }catch{finish('speech-unavailable');return false}
    },
    beginExternal(text){if(state.active&&text)external=String(text)},
    endExternal(){if(external){lastOutput={text:external,until:clock.now()+echoWindow};external=null}},
    interrupt(){return interruptInternal()},
    end(){
      turns.clear();
      stopRetry();
      if(session)detach(session,true);
      stopServerMic();
      interruptInternal(false);
      external=null;lastOutput=null;
      update(initial);
    },
    cancelPendingTurn(){turns.clear();if(session?.speech){session.speech=false;onHumanActivity(false)}},
    hasPendingTurn(){return turns.pending()},
    getState(){return state},
  };
}
