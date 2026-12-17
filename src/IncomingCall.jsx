import React,{useEffect,useRef} from 'react';
import {Phone,Video} from 'lucide-react';
import {fallbackPortrait,posterBackdrop,savedWardrobePortrait} from './call-poster.js';
import {incomingDelayMs,startIncomingRing} from './incoming-call.js';
import './incoming-call.css';

const labels={
 uk:['Вхідний відеодзвінок','Подзвонити','З’єднуємо…'],
 pl:['Przychodzące połączenie wideo','Połącz','Łączenie…'],
 en:['Incoming video call','Connect','Connecting…']
};

export function IncomingCall({avatar,language,onAnswer}){
 const answered=useRef(false),cleanup=useRef(null);
 const [title,connect,connecting]=labels[language]??labels.uk;
 const src=savedWardrobePortrait(avatar);
 function answer(tap){
   if(answered.current)return;
   answered.current=true;
   cleanup.current?.();
   onAnswer(tap);
 }
 useEffect(()=>{
   let timer=0,ringTimer=0,ring=()=>{};
   function stop(){clearTimeout(timer);clearTimeout(ringTimer);ring()}
   function show(){
     stop();
     if(document.hidden||answered.current)return;
     timer=setTimeout(()=>{if(!document.hidden)answer(false)},incomingDelayMs);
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
 return <main className="incoming-call" data-call-screen="incoming" aria-labelledby="incoming-name">
   <img className="incoming-photo" src={src} {...posterBackdrop(src,avatar)}
    onError={({currentTarget})=>fallbackPortrait(currentTarget,avatar)} alt=""/>
   <header className="incoming-header">
     <p><Video size={16} aria-hidden="true"/>{title}</p>
     <h1 id="incoming-name">{avatar.name}</h1>
   </header>
   <div className="incoming-actions">
     <button type="button" onClick={()=>answer(true)}>
       <span className="incoming-answer-icon"><Phone size={29} aria-hidden="true"/></span>
       <span>{connect}</span>
     </button>
     <div aria-hidden="true" className="incoming-progress"><i/></div>
     <p>{connecting}</p>
   </div>
 </main>;
}
