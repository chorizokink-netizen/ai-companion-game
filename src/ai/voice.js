import {speechTag} from './companion.js';

export function unlockSpeech(){
  const engine=window.speechSynthesis;
  if(!engine||!window.SpeechSynthesisUtterance)return;
  // iOS may only unlock its synthesizer during a real tap. Send a silent
  // utterance from the submit gesture, before a network reply arrives.
  try{
    engine.resume();
    const unlock=new window.SpeechSynthesisUtterance('Hi');
    unlock.volume=0;
    engine.speak(unlock);
  }catch{}
}
export function speakLine(line,lang,{onStart,onEnd}={}){
  const engine=window.speechSynthesis;
  if(!engine||!window.SpeechSynthesisUtterance)return false;
  try{
    engine.cancel();
    engine.resume();
    const utterance=new window.SpeechSynthesisUtterance(line);
    utterance.lang=speechTag(lang);
    utterance.rate=.9;
    const voice=engine.getVoices().find(v=>v.lang.toLowerCase().startsWith(lang));
    if(voice)utterance.voice=voice;
    utterance.onstart=onStart;
    utterance.onend=onEnd;
    utterance.onerror=onEnd;
    engine.speak(utterance);
    return true;
  }catch{return false}
}
export function startRecognition(lang,{onText,onEnd,onError}){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition)return null;
  const r=new Recognition();
  r.lang=speechTag(lang);
  r.interimResults=false;
  r.continuous=false;
  r.maxAlternatives=1;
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
