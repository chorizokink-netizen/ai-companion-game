import {createCallTurnQueue} from '../../src/ai/call-turn-queue.js';

export function previewMic({onState,onWords,shouldIgnore,lang='uk-UA',host=window}){
  let current, retry, wanted=false, interruptions=0;
  const clock={now:()=>performance.now(),setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)};
  const queue=createCallTurnQueue(clock,text=>{if(wanted&&!shouldIgnore(text))onWords(text);});
  function detach(){
    clearTimeout(retry);queue.clear();
    const r=current;current=null;
    if(r){clearTimeout(r.startLimit);r.onstart=r.onaudiostart=r.onspeechstart=r.onspeechend=r.onresult=r.onerror=r.onend=null;try{r.abort()}catch{}}
  }
  function stop(state='off'){wanted=false;detach();onState(state);}
  function restart(run){
    if(current!==run)return;
    const speech=run.inSpeech;
    clearTimeout(run.startLimit);current=null;
    run.onstart=run.onaudiostart=run.onspeechstart=run.onspeechend=run.onresult=run.onerror=run.onend=null;
    try{run.abort()}catch{}
    if(speech)queue.ended();
    if(speech)interruptions=0;
    if(++interruptions>3){stop('unavailable');return;}
    retry=setTimeout(()=>{if(wanted)open();},250*interruptions);
  }
  function open(){
    const Recognizer=host.SpeechRecognition||host.webkitSpeechRecognition;
    if(!Recognizer){stop('unsupported');return false;}
    try{
      const r=new Recognizer();current=r;
      r.lang=lang;r.continuous=true;r.interimResults=true;r.maxAlternatives=1;
      r.onstart=r.onaudiostart=()=>{if(current===r){clearTimeout(r.startLimit);onState('listening');}};
      r.onspeechstart=()=>{if(current===r&&!shouldIgnore('')){r.inSpeech=true;queue.began();}};
      r.onspeechend=()=>{if(current===r&&r.inSpeech){r.inSpeech=false;queue.ended();}};
      const seen=new Set();
      r.onresult=event=>{
        if(current!==r||!wanted)return;
        const finals=[];
        for(let i=event.resultIndex??0;i<event.results.length;i++){
          const result=event.results[i];
          if(!result.isFinal||seen.has(i))continue;
          seen.add(i);
          const text=result[0]?.transcript?.trim();
          if(text&&!shouldIgnore(text))finals.push(text);
        }
        if(finals.length){interruptions=0;r.inSpeech=false;queue.finals(finals.join(' '),{withoutEnd:true});}
      };
      r.onerror=event=>{
        if(current!==r)return;
        if(event.error==='no-speech'){interruptions=0;restart(r);return;}
        stop(['not-allowed','service-not-allowed'].includes(event.error)?'denied':'unavailable');
      };
      r.onend=()=>restart(r);
      r.startLimit=setTimeout(()=>{if(current===r)stop('unavailable');},15000);
      onState('starting');
      r.start(); // Call directly from the Answer or microphone gesture.
      return true;
    }catch(error){stop(error?.name==='NotAllowedError'?'denied':'unavailable');return false;}
  }
  return {start(){if(wanted)return true;wanted=true;interruptions=0;return open();},stop,enabled:()=>wanted};
}
