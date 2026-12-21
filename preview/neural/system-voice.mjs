function localVoice(engine,language='uk'){
  try{return engine?.getVoices()?.find(v=>v.localService===true&&v.lang?.toLowerCase().split(/[-_]/)[0]===language);}
  catch{return null;}
}
export const hasLocalUkrainianVoice=(host=globalThis.window)=>Boolean(localVoice(host?.speechSynthesis));
const primed=new WeakSet();
// WebKit on iOS grants this document speech playback during the first
// trusted gesture. The game and its Video iframe are different documents.
export function primeSystemVoice(event,host=globalThis.window,language='uk'){
  const engine=host?.speechSynthesis,Voice=host?.SpeechSynthesisUtterance;
  if(!event?.isTrusted||!engine||!Voice||primed.has(engine)||engine.speaking||engine.pending)return false;
  const voice=localVoice(engine,language);if(!voice)return false;
  try{
    const utterance=new Voice(language==='uk'?'А':'A');
    utterance.voice=voice;utterance.lang=voice.lang;utterance.volume=0;
    engine.speak(utterance);
    primed.add(engine);
    return true;
  }catch{return false;}
}
// No WASM and no opaque remote browser voice. Audio is confirmed only at
// onstart; invoking the API is just a dispatch, not evidence of sound.
export function playSystemVoice({host=globalThis.window,text,signal,volume=1,rateScale=1,gender,language='uk',onStart,onLevel}){
  if(!text||signal?.aborted)return Promise.resolve(false);
  if(volume<=0)return Promise.resolve(true);
  const engine=host?.speechSynthesis,Voice=host?.SpeechSynthesisUtterance;
  if(!engine||!Voice)return Promise.resolve(false);
  return new Promise(resolve=>{
    let utterance,started=false,finished=false,startTimer,endTimer,listenTimer;
    const finish=(ok,cancel=false)=>{
      if(finished)return;
      finished=true;clearTimeout(startTimer);clearTimeout(endTimer);clearTimeout(listenTimer);
      signal?.removeEventListener('abort',abort);engine.removeEventListener?.('voiceschanged',dispatch);
      if(utterance){utterance.onstart=utterance.onerror=utterance.onend=null;
        if(cancel)try{engine.cancel();}catch{}}
      onLevel?.(null);resolve(ok);
    };
    const abort=()=>finish(started,true);
    function dispatch(){
      if(utterance||finished||signal?.aborted)return;
      const voice=localVoice(engine,language);if(!voice)return;
      clearTimeout(listenTimer);engine.removeEventListener?.('voiceschanged',dispatch);
      try{
        utterance=new Voice(text);
        utterance.voice=voice;utterance.lang=voice.lang;
        utterance.volume=Math.max(0,Math.min(1,volume));utterance.rate=.95*rateScale;
        if(gender)utterance.pitch=gender==='male'?.9:1.04;
        utterance.onstart=()=>{
          started=true;clearTimeout(startTimer);
          onStart?.();
          onLevel?.(value=>{if(value<=0)finish(true,true);});
          if(!finished)endTimer=setTimeout(()=>finish(true,true),Math.min(30_000,Math.max(5000,text.length*120)));
        };
        utterance.onend=()=>finish(started);
        utterance.onerror=()=>finish(started);
        startTimer=setTimeout(()=>finish(false,true),1250);
        engine.speak(utterance);
      }catch{finish(false,true);}
    }
    signal?.addEventListener('abort',abort,{once:true});
    engine.addEventListener?.('voiceschanged',dispatch);
    listenTimer=setTimeout(()=>finish(false),180);
    dispatch();
  });
}
