import {mobileWebKit,qualityVoiceEnabled,setQualityVoice} from './ai/web-voice-preference.mjs';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {videoFaces,callVideoMessage,callVideoStorage,releaseEmbeddedVideo,syncVideoPause} from './call-video-mode.js';
import {readCallOutput,saveCallOutput} from './call-experience.js';
import {readVideoHandheld,saveVideoHandheld} from './call-video-handheld.js';
import './call-video-mode.css';

const copy={
  uk:{mode:'Вигляд співрозмовника',companion:'Співрозмовник',video:'Відео',settings:'Налаштування',close:'Закрити',mira:'Міра',marko:'Марко',female:'Обличчя Міри',male:'Обличчя Марка',choose:'Не вибрано',missing:'Вибери обличчя поточного співрозмовника, щоб увімкнути відео.',loading:'Завантажуємо відеодзвінок…',failed:'Відео недоступне. Дзвінок продовжується у 3D.',retry:'Спробувати відео знову',title:'Відеодзвінок'},
  en:{mode:'Companion display',companion:'Companion',video:'Video',settings:'Settings',close:'Close',mira:'Mira',marko:'Marko',female:'Mira’s face',male:'Marko’s face',choose:'Not selected',missing:'Choose a face for your current companion to use video.',loading:'Loading the video call…',failed:'Video is unavailable. The call continues in 3D.',retry:'Retry video',title:'Video call'},
};
const words=lang=>copy[lang]??copy.uk;

export function CallVideoOptions({lang,prefs,enabled,gender,blocked,onMode,onFace}){
  const l=words(lang);
  const storage=callVideoStorage();
  const [handheld,setHandheld]=useState(()=>readVideoHandheld(storage));
  const [qualityVoice,updateQualityVoice]=useState(()=>qualityVoiceEnabled());
  const missing=enabled&&!prefs.faces[gender];
  return <fieldset className="call-video-options" data-call-video-options>
    <legend>{l.mode}</legend>
    <div className="call-video-toggle">
      <button type="button" aria-pressed={!enabled} data-call-video-option="3d" onClick={()=>onMode(false)}>3D</button>
      <button type="button" aria-pressed={enabled} data-call-video-option="video" onClick={()=>onMode(true)}>{l.video}</button>
    </div>
    <div className="call-video-faces">
      {['female','male'].map(sex=><label key={sex}>{l[sex]}<select data-call-video-face={sex} value={prefs.faces[sex]} onChange={event=>onFace(sex,event.target.value)}>
        <option value="">{l.choose}</option>
        {videoFaces[sex].map((face,index)=><option value={face} key={face}>{l[sex==='female'?'mira':'marko']} {index+1}</option>)}
      </select></label>)}
    </div>
    <label className="call-video-handheld-option">
      <input type="checkbox" data-call-video-handheld checked={handheld} onChange={event=>{
        const next=event.target.checked;saveVideoHandheld(storage,next);setHandheld(next);
      }}/>
      {lang==='en'?'Handheld motion (video only)':'Рух камери з руки (лише відео)'}
    </label>
    {mobileWebKit()&&<label className="call-video-handheld-option">
      <input type="checkbox" data-call-quality-voice checked={qualityVoice} onChange={event=>{
        const next=event.target.checked;setQualityVoice(window,next);updateQualityVoice(next);
      }}/>
      {lang==='en'?'High-quality voice (uses more memory)':lang==='pl'?'Głos wysokiej jakości (więcej pamięci)':'Якісний голос (більше пам’яті)'}
    </label>}
    {mobileWebKit()&&qualityVoice&&<small>{lang==='en'?'Uses a connected PC when available.':lang==='pl'?'Używa podłączonego komputera, gdy jest dostępny.':'Використовує під’єднаний ПК, коли він доступний.'}</small>}
    {missing&&<p role="status">{l.missing}</p>}
    {enabled&&blocked&&<><p role="status">{l.failed}</p><button className="call-video-retry" type="button" data-call-video-retry onClick={()=>onMode(true)}>{l.retry}</button></>}
  </fieldset>;
}

export function CallVideoSettings({open,lang,gender,onCompanion,onClose,children}){
  const l=words(lang),dialog=useRef(null);
  const [output,setOutput]=useState(()=>readCallOutput(window.localStorage));
  function updateOutput(next){const value={...output,...next};saveCallOutput(window.localStorage,value);setOutput(value);}
  useEffect(()=>{
    const node=dialog.current;
    if(open&&!node.open)node.showModal();
    else if(!open&&node.open)node.close();
  },[open]);
  return <dialog ref={dialog} className="video-call-dialog call-video-settings" data-call-video-settings
      aria-labelledby="call-video-settings-title" onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <h2 id="call-video-settings-title">{l.settings}</h2>
      <button type="button" aria-label={l.close} onClick={onClose}><X size={20} aria-hidden="true"/></button>
    </header>
    <label className="call-video-current">{l.companion}
      <select value={gender} data-call-video-companion onChange={event=>onCompanion(event.target.value)}>
        <option value="female">{l.mira}</option>
        <option value="male">{l.marko}</option>
      </select>
    </label>
    {children}
    <fieldset className="call-video-options"><legend>{lang==='en'?'Sound and captions':'Звук і субтитри'}</legend>
      <label>{lang==='en'?'Volume':'Гучність'} <input type="range" min="0" max="100" step="1" value={output.volume}
        onChange={event=>updateOutput({volume:Number(event.target.value)})}/></label>
      <label><input type="checkbox" checked={output.subtitles} onChange={event=>updateOutput({subtitles:event.target.checked})}/>
        {lang==='en'?'Captions':'Субтитри'}</label>
    </fieldset>
  </dialog>;
}

export const callVideoInitTimeoutMs=12000;
export function EmbeddedVideoCall({url,poster,lang,onFallback,onSettings,onFirstFrame,onAnswered,onLocked,onCompanions,minimal=false,paused=false}){
  const [ready,setReady]=useState(false),frame=useRef(null),finished=useRef(false),timer=useRef(null);
  const l=words(lang),pausedChild=useRef(false),shown=useRef(false);
  const fallback=()=>{
    if(finished.current)return;
    finished.current=true;clearTimeout(timer.current);
    releaseEmbeddedVideo(frame.current,url.origin);
    onFallback();
  };
  useLayoutEffect(()=>{
    const receive=event=>{
      if(finished.current)return;
      const type=callVideoMessage(event,frame.current?.contentWindow,url.origin);
      if(type==='ready'){
        clearTimeout(timer.current);setReady(true);
        // Keep a QR code out of requests, persistent storage, and the iframe
        // URL. The child stages it and connects only after menu confirmation.
        const token=!minimal&&location.hash.match(/^#neural=([A-Za-z0-9_-]{24,1536})$/)?.[1];
        if(token){
          history.replaceState(history.state,'',location.pathname+location.search);
          frame.current?.contentWindow?.postMessage({type:'tykho:video-pair-code',code:token},url.origin);
        }
      }
      else if(type==='first-frame'&&!shown.current){shown.current=true;onFirstFrame?.();}
      else if(type==='settings'&&!minimal)onSettings();
      else if(type==='answered'&&minimal)onAnswered?.();
      else if(type==='locked'&&minimal)onLocked?.();
      else if(type==='companions'&&minimal)onCompanions?.();
      else if(type==='fallback')fallback();
    };
    const iframe=frame.current;
    window.addEventListener('message',receive);
    timer.current=setTimeout(fallback,callVideoInitTimeoutMs);
    return ()=>{
      clearTimeout(timer.current);window.removeEventListener('message',receive);
      if(!finished.current)releaseEmbeddedVideo(iframe,url.origin);
    };
  },[url.href,onFallback,onSettings,onFirstFrame,onAnswered,onLocked,onCompanions,minimal]);
  useEffect(()=>{
    // This typed control message stays on the exact same-origin nested page;
    // audio/transcripts are never posted by the React parent.
    if(!ready||finished.current)return;
    const previous=pausedChild.current;
    pausedChild.current=syncVideoPause(frame.current?.contentWindow,url.origin,paused,previous);
    if(previous&&!pausedChild.current)frame.current?.focus({preventScroll:true});
  },[ready,paused,url.origin]);
  return <main className="embedded-video-call" data-call-screen="video" data-call-video-ready={ready?'true':'false'} aria-label={l.title} aria-busy={!ready}>
    <iframe ref={frame} data-call-video-frame title={l.title} src={url.href} referrerPolicy="no-referrer" tabIndex={ready?0:-1}
      allow="microphone 'self'; autoplay 'self'; camera 'none'; geolocation 'none'" onError={fallback}/>
    {!ready&&<div className="embedded-video-loading" role="status">
      <img src={poster} alt=""/>{!minimal&&<span>{l.loading}</span>}
    </div>}
  </main>;
}
