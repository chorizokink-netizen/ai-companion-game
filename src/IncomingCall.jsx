import React,{useEffect,useRef} from 'react';
import {Phone,PhoneOff,Video} from 'lucide-react';
import {fallbackPortrait,posterBackdrop,savedWardrobePortrait} from './call-poster.js';
import {incomingDelayMs,startIncomingRing} from './incoming-call.js';
import {loadBestNeuralManifest,neuralCacheRequested,neuralPortraitFor,prefetchNeuralPack} from './ai/neural-pack-v1.js';
import {isNightCall} from './night-call.js';
import {callOptions,isCallMuted,readCallOutput} from './call-experience.js';
import {prefetchLocalGreeting,warmLocalPiper} from './ai/local-piper.js';
import {fastPiperWarmup} from './ai/piper-warmup.mjs';
import {warmCallBrain} from './ai/call-brain-local.js';
import './incoming-call.css';

const labels={
 uk:['Вхідний відеодзвінок','Відповісти','Відхилити','З’єднуємо…'],
 pl:['Przychodzące połączenie wideo','Odbierz','Odrzuć','Łączenie…'],
 en:['Incoming video call','Answer','Decline','Connecting…']
};

export function IncomingCall({avatar,language,onAnswer,onReject}){
 const answered=useRef(false),cleanup=useRef(null);
 const [title,connect,decline,connecting]=labels[language]??labels.uk;
 const src=savedWardrobePortrait(avatar);
 function settle(action){
   if(answered.current)return;
   answered.current=true;
   cleanup.current?.();
   action();
 }
 useEffect(()=>{
   // Share the parser started by the shell, never issue a second GLB transfer.
   let ringing=true;
   if(language==='uk'&&!document.hidden)void warmCallBrain({allowDownload:true,wifiOnly:true}).catch(()=>{});
   const {rocketbox}=callOptions(location.search);
   if(language==='uk'&&!document.hidden&&neuralCacheRequested()){
     const id=neuralPortraitFor(avatar.gender);
     void loadBestNeuralManifest(id).then(pack=>prefetchNeuralPack(id,{version:pack.version}),()=>{});
   }
   if(!isCallMuted(readCallOutput(window.localStorage))){
     // Let an observed fast link warm speech during the ring, without
     // starting a cold 20 MB transfer ahead of a slow or unmeasured face.
     if(!rocketbox||fastPiperWarmup(performance.getEntriesByType('resource'),location.origin,performance.now()))
       warmLocalPiper(avatar.gender,language);
     else prefetchLocalGreeting(avatar.gender,language,isNightCall(new Date().getHours()),{engine:false});
   }
   void import('./TalkingHeadScene.jsx').then(scene=>{
     if(ringing)scene.warmCallAvatar(avatar.gender,rocketbox);
   },()=>{});
   return ()=>{ringing=false};
 },[avatar.gender,language]);
 useEffect(()=>{
   let timer=0,ringTimer=0,ring=()=>{};
   function stop(){clearTimeout(timer);clearTimeout(ringTimer);ring()}
   function show(){
     stop();
     if(document.hidden||answered.current)return;
     timer=setTimeout(()=>{if(!document.hidden)settle(()=>onAnswer(false))},incomingDelayMs);
     ringTimer=setTimeout(()=>{if(!answered.current&&!document.hidden)ring=startIncomingRing()},0);
   }
   const restored=event=>{if(event.persisted)show()};
   cleanup.current=stop;
   show();
   document.addEventListener('visibilitychange',show);
   window.addEventListener('pagehide',stop);
   window.addEventListener('pageshow',restored);
   return ()=>{
     stop();
     document.removeEventListener('visibilitychange',show);
     window.removeEventListener('pagehide',stop);
     window.removeEventListener('pageshow',restored);
   };
 },[onAnswer]);
 return <main className="incoming-call" data-call-screen="incoming" data-call-light={isNightCall(new Date().getHours())?'night':'normal'} aria-labelledby="incoming-name">
   <img className="incoming-photo" src={src} {...posterBackdrop(src,avatar)}
    onError={({currentTarget})=>fallbackPortrait(currentTarget,avatar)} alt=""/>
   <header className="incoming-header">
     <p><Video size={16} aria-hidden="true"/>{title}</p>
     <h1 id="incoming-name">{avatar.name}</h1>
   </header>
   <div className="incoming-actions">
     <div className="incoming-buttons">
     <button type="button" onClick={()=>settle(()=>onAnswer(true))}>
       <span className="incoming-answer-icon"><Phone size={29} aria-hidden="true"/></span>
       <span>{connect}</span>
     </button>
     <button type="button" onClick={()=>settle(onReject)}>
       <span className="incoming-answer-icon incoming-decline-icon"><PhoneOff size={29} aria-hidden="true"/></span>
       <span>{decline}</span>
     </button>
     </div>
     <div aria-hidden="true" className="incoming-progress"><i/></div>
     <p>{connecting}</p>
   </div>
 </main>;
}
