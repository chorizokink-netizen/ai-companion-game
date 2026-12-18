const UK='uk-UA';
export const PIPER_BROWSER_DEADLINE_MS=1500;
const denied={started:false,finished:false};

function ukrainianVoice(engine){
  try{
    // Do not hand a personal reply to a remotely hosted voice or let the
    // platform's non-Ukrainian default read out Ukrainian text.
    const voices=engine.getVoices().filter(v=>v.localService===true&&
      /^uk(?:[-_]|$)/i.test(v.lang));
    return voices.find(v=>v.lang.replaceAll('_','-').toLowerCase()==='uk-ua')??voices[0];
  }catch{return undefined;}
}

export function previewBrowserVoiceAvailable(host=globalThis){
  try{
    const engine=host.speechSynthesis;
    return !!(engine&&host.SpeechSynthesisUtterance&&!engine.speaking&&!engine.pending&&ukrainianVoice(engine));
  }catch{return false;}
}
const primedEngines=new WeakSet();
export function primePreviewBrowserVoice(host=globalThis){
  // iOS WebKit clears its speech-start gesture restriction inside speak(),
  // not in getVoices() or resume(). This must remain in the trusted handler.
  try{
    const engine=host.speechSynthesis,Utterance=host.SpeechSynthesisUtterance;
    if(!engine||!Utterance||primedEngines.has(engine)||engine.speaking||engine.pending)return;
    const voice=ukrainianVoice(engine);
    if(!voice)return;
    const utterance=new Utterance('а');
    utterance.lang=UK;utterance.voice=voice;utterance.volume=0;
    let timer,finished=false;
    const settle=()=>{
      finished=true;clearTimeout(timer);
      utterance.onend=utterance.onerror=null;
    };
    utterance.onend=utterance.onerror=settle;
    engine.speak(utterance);
    primedEngines.add(engine);
    if(!finished)timer=setTimeout(()=>{
      if(!engine.pending&&engine.speaking)try{engine.cancel();}catch{}
      settle();
    },750);
  }catch{}
}

export function playPreviewBrowserVoice(text,{host=globalThis,signal,level,onStart,onLevel}={}){
  const engine=host.speechSynthesis,Utterance=host.SpeechSynthesisUtterance;
  let volume,rateScale;
  try{({volume,rateScale}=level());}catch{return Promise.resolve(denied);}
  if(signal?.aborted||!text?.trim()||!engine||!Utterance||!(volume>0))return Promise.resolve(denied);
  const voice=ukrainianVoice(engine);
  if(!voice||engine.speaking||engine.pending)return Promise.resolve(denied);

  return new Promise(resolve=>{
    let utterance,heard=false,settled=false,startTimer,finishTimer,submitted=false;
    const finish=(finished=false,stop=false)=>{
      if(settled)return;
      settled=true;
      clearTimeout(startTimer);clearTimeout(finishTimer);
      signal?.removeEventListener('abort',cancel);
      if(utterance)utterance.onstart=utterance.onend=utterance.onerror=null;
      // This engine is reserved exclusively for this call while we own the
      // fallback. Do not cancel a pre-existing, unrelated utterance.
      if(stop&&submitted)try{engine.cancel();}catch{}
      onLevel?.(null);
      resolve({started:heard,finished:heard&&finished});
    };
    const cancel=()=>finish(false,true);
    try{
      utterance=new Utterance(text);
      utterance.lang=UK;utterance.voice=voice;
      utterance.volume=Math.min(1,volume);
      utterance.rate=Math.min(2,Math.max(.5,.9*(rateScale||1)));
      utterance.onstart=()=>{
        if(settled||signal?.aborted)return;
        if(!(level().volume>0)){cancel();return;}
        heard=true;clearTimeout(startTimer);
        finishTimer=setTimeout(cancel,Math.min(75000,Math.max(8000,text.length*150+3000)));
        onStart?.();
      };
      utterance.onend=()=>finish(true);
      utterance.onerror=()=>finish();
      signal?.addEventListener('abort',cancel,{once:true});
      startTimer=setTimeout(cancel,2500);
      engine.resume();submitted=true;engine.speak(utterance);
      if(!settled)onLevel?.(value=>{
        if(!(value>0)){cancel();return;}
        try{utterance.volume=Math.min(1,value);}catch{}
      });
    }catch{cancel();}
  });
}

// Treat "Piper ready" as the beginning of playable audio, not merely a model
// fetch or a queued/decode-pending chunk. Both paths must claim the same gate.
export function previewVoiceStartGate({signal,playBrowser,stopPiper,deadline=PIPER_BROWSER_DEADLINE_MS,
  grace=0,canWaitForPiper=()=>false,onGrace,
  now=()=>performance.now(),schedule=setTimeout,unschedule=clearTimeout}={}){
  let due=now()+deadline,extended=false;
  let owner='waiting',timer,done;
  const outcome=new Promise(resolve=>{done=resolve;});
  function cleanup(){unschedule(timer);signal?.removeEventListener('abort',close);}
  function close(){
    cleanup();
    if(owner==='waiting'){owner='closed';done(denied);}
  }
  function browser(){
    if(owner!=='waiting')return;
    if(signal?.aborted){close();return;}
    if(!extended&&grace>0&&canWaitForPiper()){
      extended=true;due=now()+grace;unschedule(timer);
      timer=schedule(browser,grace);onGrace?.();return;
    }
    owner='browser';cleanup();
    try{stopPiper?.();Promise.resolve(playBrowser()).then(done,()=>done(denied));}
    catch{done(denied);}
  }
  if(signal?.aborted){close();}
  else{timer=schedule(browser,deadline);signal?.addEventListener('abort',close,{once:true});}
  return {
    outcome, close,
    startPiper(start){
      if(owner!=='waiting'||signal?.aborted)return null;
      if(now()>=due){browser();if(owner!=='waiting')return null;}
      const audible=start();
      if(audible){owner='piper';cleanup();done(denied);}
      return audible;
    },
  };
}

export function whileVoiceActive(task,signal){
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(fn,v)=>{
      if(settled)return;
      settled=true;signal.removeEventListener('abort',stop);fn(v);
    };
    const stop=()=>finish(resolve,undefined);
    Promise.resolve(task).then(v=>finish(resolve,v),e=>finish(reject,e));
    if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
  });
}
