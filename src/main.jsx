import React,{lazy,useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowRight} from 'lucide-react';
import {enabledCompanionSexes,shellAvatar as selected,storedCompanionSex} from './shell-companion.js';
import {getEnabledCompanionSex,MARKO_ENABLED,SINGLE_MIRA_PORTRAIT} from '../shared/companions.mjs';
import {ACTIVE_HEROINE} from '../shared/heroine-config.mjs';
import {portraitSource} from './call-poster.js';
import {preloadSelection} from './startup-preloads.js';
import {registerPwa,saveOfflineAvatar} from './pwa.js';
import {speakLine} from './ai/voice.js';
import {warmLocalPiper} from './ai/local-piper.js';
import {unlockCallVoice} from './ai/call-brain.js';
import {trackAppViewport} from './ai/platform.js';
import {preferences} from './ui/preferences.js';
import {callOptions,isCallMuted,readCallOutput} from './call-experience.js';
import {translate} from './ui/copy.js';
import {VideoCall} from './VideoCall.jsx';
import {CallVideoOptions,CallVideoSettings,EmbeddedVideoCall} from './CallVideoMode.jsx';
import {callVideoPortrait,callVideoStorage,callVideoUrl,noWebGLVideoPortrait,readCallVideoOverride,readCallVideoPrefs,saveCallVideoPrefs,validVideoFace,wantsCallVideo,webCallVideoAvailable} from './call-video-mode.js';
import {IncomingCall} from './IncomingCall.jsx';
import {hasCallWebGL} from './call-webgl.js';
import {declineLine,isIPhoneHomeScreen} from './incoming-call.js';
import miraDecline from './media/mira-decline-uk.mp3?url&no-inline';
import markoDecline from './media/marko-decline-uk.mp3?inline';
import './style.css';
import './ui/a11y.css';
const Room=lazy(()=>import('./TalkingHeadScene.jsx'));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('tykho:'+key))??fallback}catch{return fallback}};
const save=(key,value)=>{try{localStorage.setItem('tykho:'+key,JSON.stringify(value))}catch{}};
const lex={pl:{'Обери співрозмовника':'Wybierz rozmówcę','Лише один раз. Відеорозмова почнеться відразу.':'Tylko raz. Rozmowa zacznie się od razu.','Гру можна відкрити, лише якщо тобі є 18 років.':'Gra jest dostępna tylko dla osób pełnoletnich.'},
 en:{'Обери співрозмовника':'Choose your companion','Лише один раз. Відеорозмова почнеться відразу.':'Just once. The video call starts immediately.','Гру можна відкрити, лише якщо тобі є 18 років.':'You must be 18 or older to play.'}};
function App(){
 const prefs=preferences(read('preferences',{}));
 const {language:lang,rocketbox:defaultRocketbox}=callOptions(location.search);
 const videoAvailable=lang==='uk'&&webCallVideoAvailable();
 const saved=read('avatar',null);
 const [videoPrefs,setVideoPrefs]=useState(()=>videoAvailable?readCallVideoPrefs(callVideoStorage(),saved?.gender):null);
 const [videoOverride,setVideoOverride]=useState(()=>readCallVideoOverride(location.search));
 const [videoBlocked,setVideoBlocked]=useState(false);
 const [disableAutoVideo,setDisableAutoVideo]=useState(false);
 const [videoSettings,setVideoSettings]=useState(false);
 const videoOn=videoAvailable&&wantsCallVideo(videoPrefs,videoOverride);
 const rocketbox=defaultRocketbox||videoOn;
 const [gender,setGender]=useState(()=>storedCompanionSex(saved));
 const [denied,setDenied]=useState(()=>read('ageDenied',false));
 const [notice,setNotice]=useState(false);
 const [openingAudio,setOpeningAudio]=useState(false);
 const [incoming,setIncoming]=useState(isIPhoneHomeScreen);
 const [declined,setDeclined]=useState(null);
 const declineAudio=useRef(null);
 const selectedFace=videoOn?callVideoPortrait(videoPrefs,videoOverride,gender,videoBlocked):'';
 // Don't probe/create any WebGL context when a playable Video face was chosen.
 const noWebGL=Boolean(gender&&!selectedFace&&!hasCallWebGL());
 const autoFace=videoAvailable&&noWebGL&&!disableAutoVideo?noWebGLVideoPortrait(videoPrefs,videoOverride,gender,videoBlocked):'';
 const face=selectedFace||autoFace;
 const lockedPoster=videoOn&&SINGLE_MIRA_PORTRAIT?import.meta.env.BASE_URL+'video-mode/portraits/'+SINGLE_MIRA_PORTRAIT+'.webp':null;
 const showVideoSettings=useCallback(()=>setVideoSettings(true),[]);
 const closeVideoSettings=useCallback(()=>setVideoSettings(false),[]);
 const warmVideoFallback=useCallback(()=>{
   // A validated 540p candidate must not compete with fallback asset fetching.
   if(ACTIVE_HEROINE.mode==='validated-master')return;
   // Cache only the compressed fallback on disk, after Video has won the
   // first frame. Do not retain a parent ArrayBuffer or start Basis yet.
   if(gender&&!noWebGL)saveOfflineAvatar(selected(gender,lang,rocketbox),{warm:true,rocketbox});
 },[gender,lang,rocketbox,noWebGL]);
 const fallbackToRocketbox=useCallback(()=>{
   setVideoBlocked(true);setIncoming(false);setVideoSettings(false);
 },[]);
 const frameUrl=face?callVideoUrl(face,import.meta.env.BASE_URL,document.baseURI,location.origin,{fallback3D:Boolean(autoFace)}):null;
 useEffect(()=>{
   // A bad or unsupported URL must never strand a chosen face or sync it to
   // another origin. The capability fallback uses the same validated URLs.
   if(face&&!frameUrl)fallbackToRocketbox();
 },[face,frameUrl?.href,fallbackToRocketbox]);
 useEffect(()=>{
   if(noWebGL)console.warn('Rocketbox: WebGL 2 unavailable; using call media fallback.');
 },[noWebGL]);
 function changeVideoMode(enabled){
   setDisableAutoVideo(!enabled);
   setVideoPrefs(previous=>saveCallVideoPrefs(callVideoStorage(),{...previous,enabled}));
   if(videoOverride!==null){
     // Apply this explicit UI action over an old launch override without
     // navigation or clearing unrelated query parameters and fragments.
     const url=new URL(location.href);
     url.searchParams.delete('video');
     try{history.replaceState(history.state,'',url);}catch{}
     setVideoOverride(null);
   }
   setVideoBlocked(false);
   if(!enabled){setIncoming(false);setVideoSettings(false);}
 }
 function chooseVideoFace(sex,value){
   if(!enabledCompanionSexes.includes(sex))return;
   if(sex===gender&&face&&!validVideoFace(sex,value))setIncoming(false);
   setVideoPrefs(previous=>saveCallVideoPrefs(callVideoStorage(),
     {...previous,faces:{...previous.faces,[sex]:validVideoFace(sex,value)}}));
 }
 const videoOptions=videoAvailable?<CallVideoOptions lang={lang} prefs={videoPrefs} enabled={Boolean(face)||videoOn} gender={gender} blocked={videoBlocked&&!noWebGL}
   onMode={changeVideoMode} onFace={chooseVideoFace}/>:null;

 const stopDecline=useCallback(()=>{
   const audio=declineAudio.current;declineAudio.current=null;
   audio?.pause();
 },[]);
 const reject=useCallback(()=>{
   const line=declineLine[lang]??declineLine.uk;
   const output=readCallOutput(window.localStorage);
   if(isCallMuted(output)){setDeclined(line);setIncoming(false);return;}
   const volume=output.volume/100;
   if(lang==='uk'&&typeof Audio==='function'){
     const audio=new Audio(MARKO_ENABLED&&gender==='male'?markoDecline:miraDecline);
     declineAudio.current=audio;audio.volume=volume;
     const fallback=()=>{if(declineAudio.current===audio){declineAudio.current=null;speakLine(line,lang,{companion:gender,volume})}};
     try{Promise.resolve(audio.play()).catch(fallback)}catch{fallback()}
   }else speakLine(line,lang,{companion:gender,volume});
   setDeclined(line);setIncoming(false);
 },[gender,lang]);
 const answer=useCallback(tap=>{
   performance.mark('tykho:incoming-answer',{detail:{manual:tap}});
   if(tap){unlockCallVoice();setOpeningAudio(true)}
   setIncoming(false);
 },[]);
 const t=(key,data)=>lex[lang]?.[key]??translate(lang,key,data);
 useEffect(()=>{
   document.documentElement.lang=lang;
   return trackAppViewport();
 },[lang]);
 useEffect(()=>{
   let timer;
   const remove=registerPwa(()=>{setNotice(true);clearTimeout(timer);timer=setTimeout(()=>setNotice(false),3000)});
   return ()=>{clearTimeout(timer);remove()};
 },[]);
 function choose(requested){
   const value=getEnabledCompanionSex(requested);
   // Warm the voice engine, but keep the greeting silent until the call surface is tapped.
   unlockCallVoice();
   const avatar=selected(value,lang,rocketbox);
   if(!rocketbox&&isIPhoneHomeScreen()&&!isCallMuted(readCallOutput(window.localStorage)))warmLocalPiper(value,lang);
   save('avatar',avatar);
   // Keep the 3D model buffer and renderer modules out of an active
   // Video call. The service worker may still save the compressed asset on disk.
   const chosenFace=videoOn&&callVideoPortrait(videoPrefs,videoOverride,value);
   const entersVideo=chosenFace&&callVideoUrl(chosenFace,import.meta.env.BASE_URL,document.baseURI,location.origin);
   if(!entersVideo&&hasCallWebGL())preloadSelection(avatar);
   saveOfflineAvatar(avatar);
   setGender(value);
 }
 function deny(){
   save('age',false);save('ageDenied',true);setDenied(true);
 }
 if(denied)return <main className="app gate"><div className="gate-body"><span className="tag">18+</span><h1>{t('Гру можна відкрити, лише якщо тобі є 18 років.')}</h1></div></main>;
 return <>
   {!gender?<main className="call-choose" data-call-screen="character">
     <header><span>тихо вдома · 18+</span><h1>{t('Обери співрозмовника')}</h1><p>{t('Лише один раз. Відеорозмова почнеться відразу.')}</p></header>
     <div className="call-choices">
       {enabledCompanionSexes.map(value=>{const avatar=selected(value,lang,rocketbox);return <button key={value} type="button" onClick={()=>choose(value)} data-persona={value}>
         <img src={lockedPoster||portraitSource(avatar)} alt=""/><span>{avatar.name}<ArrowRight size={17} aria-hidden="true"/></span>
       </button>})}
     </div>
   </main>:frameUrl?<EmbeddedVideoCall key={frameUrl.href} url={frameUrl} poster={lockedPoster||portraitSource(selected(gender,lang,rocketbox))} lang={lang}
     onFallback={fallbackToRocketbox} onSettings={showVideoSettings} onFirstFrame={warmVideoFallback} paused={videoSettings}/>:incoming?<IncomingCall avatar={selected(gender,lang,rocketbox)} language={lang} onAnswer={answer} onReject={reject}/>:<VideoCall avatar={selected(gender,lang,rocketbox)} Room={noWebGL?null:Room} rocketbox={rocketbox} language={lang} region={prefs.region} t={t} onUnderage={deny} onSwitchAvatar={MARKO_ENABLED?choose:undefined} openingAudio={openingAudio} initialDecline={declined} stopDecline={stopDecline}
     fallbackBudget={videoBlocked} videoOptions={videoOptions}/>}
   {videoSettings&&<CallVideoSettings open={videoSettings} lang={lang} gender={gender} onClose={closeVideoSettings}
     onCompanion={value=>{if(value!==gender&&enabledCompanionSexes.includes(value)){setIncoming(false);choose(value);}}}>
     {videoOptions}
   </CallVideoSettings>}
   {notice&&<p className="entry-toast call-release" role="status" data-update-notice>{t('Оновлено')}</p>}
 </>;
}
export function mountGame(){createRoot(document.getElementById('root')).render(<App/>);}
