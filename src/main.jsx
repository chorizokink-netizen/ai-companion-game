import React,{lazy,useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowRight} from 'lucide-react';
import {initialAvatar} from './content.js';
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
import {personaFor} from '../shared/persona.mjs';
import {VideoCall} from './VideoCall.jsx';
import {CallVideoOptions,CallVideoSettings,EmbeddedVideoCall} from './CallVideoMode.jsx';
import {callVideoPortrait,callVideoStorage,callVideoUrl,noWebGLVideoPortrait,realCallLaunch,realCallPortrait,realCallPosterUrl,videoFaces,readCallVideoOverride,readCallVideoPrefs,saveCallVideoPrefs,validVideoFace,wantsCallVideo,webCallVideoAvailable} from './call-video-mode.js';
import {IncomingCall} from './IncomingCall.jsx';
import {hasCallWebGL} from './call-webgl.js';
import {declineLine,isIPhoneHomeScreen} from './incoming-call.js';
import miraDecline from './media/mira-decline-uk.mp3?url&no-inline';
import markoDecline from './media/marko-decline-uk.mp3?url&no-inline';
import './style.css';
import './ui/a11y.css';
const Room=lazy(()=>import('./TalkingHeadScene.jsx'));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('tykho:'+key))??fallback}catch{return fallback}};
const save=(key,value)=>{try{localStorage.setItem('tykho:'+key,JSON.stringify(value))}catch{}};
const lex={pl:{'Обери співрозмовника':'Wybierz rozmówcę','Лише один раз. Відеорозмова почнеться відразу.':'Tylko raz. Rozmowa zacznie się od razu.','Гру можна відкрити, лише якщо тобі є 18 років.':'Gra jest dostępna tylko dla osób pełnoletnich.'},
 en:{'Обери співрозмовника':'Choose your companion','Лише один раз. Відеорозмова почнеться відразу.':'Just once. The video call starts immediately.','Гру можна відкрити, лише якщо тобі є 18 років.':'You must be 18 or older to play.'}};
function selected(gender,language,rocketbox){
 const value=gender==='male'?'male':'female';
 return {...initialAvatar,gender:value,rocketbox,hair:value==='male'?'crop':'bob',outfit:'sport',name:personaFor(value,language).name};
}
function App(){
 const prefs=preferences(read('preferences',{}));
 const {language:lang,rocketbox:defaultRocketbox}=callOptions(location.search);
 const real=realCallLaunch(location.search)&&webCallVideoAvailable();
 const videoAvailable=(real||lang==='uk')&&webCallVideoAvailable();
 const [videoPrefs,setVideoPrefs]=useState(()=>videoAvailable?readCallVideoPrefs(callVideoStorage()):null);
 const [videoOverride,setVideoOverride]=useState(()=>readCallVideoOverride(location.search));
 const [videoBlocked,setVideoBlocked]=useState(false);
 const [disableAutoVideo,setDisableAutoVideo]=useState(false);
 const [videoSettings,setVideoSettings]=useState(false);
 const videoOn=videoAvailable&&wantsCallVideo(videoPrefs,videoOverride);
 const rocketbox=defaultRocketbox||videoOn||real;
 const saved=read('avatar',null);
 const [gender,setGender]=useState(()=>['female','male'].includes(saved?.gender)?saved.gender:null);
 const [denied,setDenied]=useState(()=>read('ageDenied',false));
 const [notice,setNotice]=useState(false);
 const [openingAudio,setOpeningAudio]=useState(false);
 const [incoming,setIncoming]=useState(()=>real||isIPhoneHomeScreen());
 const videoAnswered=useRef(false);
 const [declined,setDeclined]=useState(null);
 const declineAudio=useRef(null);
 const selectedFace=real?realCallPortrait(videoPrefs,gender,videoBlocked):videoOn?callVideoPortrait(videoPrefs,videoOverride,gender,videoBlocked):'';
 // Don't probe/create any WebGL context when a playable Video face was chosen.
 const noWebGL=Boolean(gender&&!real&&!selectedFace&&!hasCallWebGL());
 const autoFace=!real&&videoAvailable&&noWebGL&&!disableAutoVideo?noWebGLVideoPortrait(videoPrefs,videoOverride,gender,videoBlocked):'';
 const face=selectedFace||autoFace;
 const showVideoSettings=useCallback(()=>setVideoSettings(true),[]);
 const closeVideoSettings=useCallback(()=>setVideoSettings(false),[]);
 const warmVideoFallback=useCallback(()=>{
   // Cache only the compressed fallback on disk, after Video has won the
   // first frame. Do not retain a parent ArrayBuffer or start Basis yet.
   if(gender&&!real&&!noWebGL)saveOfflineAvatar(selected(gender,lang,rocketbox),{warm:true,rocketbox});
 },[gender,lang,rocketbox,noWebGL,real]);
 const fallbackToRocketbox=useCallback(()=>{
   setVideoBlocked(true);setIncoming(real?!videoAnswered.current:false);setOpeningAudio(real&&videoAnswered.current);setVideoSettings(false);
 },[real]);
 const markVideoAnswered=useCallback(()=>{videoAnswered.current=true;},[]);
 const lastVideoFace=real?realCallPortrait(videoPrefs,gender):'';
 const photo=lastVideoFace?realCallPosterUrl(lastVideoFace,import.meta.env.BASE_URL,document.baseURI):'';
 const frameUrl=face?callVideoUrl(face,import.meta.env.BASE_URL,document.baseURI,location.origin,{fallback3D:Boolean(autoFace),real,lang}):null;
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
   if(sex===gender&&face&&!validVideoFace(sex,value))setIncoming(false);
   setVideoPrefs(previous=>saveCallVideoPrefs(callVideoStorage(),
     {...previous,faces:{...previous.faces,[sex]:validVideoFace(sex,value)}}));
 }
 const videoOptions=!real&&videoAvailable?<CallVideoOptions lang={lang} prefs={videoPrefs} enabled={Boolean(face)||videoOn} gender={gender} blocked={videoBlocked&&!noWebGL}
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
     const audio=new Audio(gender==='male'?markoDecline:miraDecline);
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
   const remove=registerPwa(()=>{setNotice(true);clearTimeout(timer);timer=setTimeout(()=>setNotice(false),3000)},{warmAvatar:!real});
   return ()=>{clearTimeout(timer);remove()};
 },[real]);
 function choose(value,portrait){
   // Warm the voice engine, but keep the greeting silent until the call surface is tapped.
   unlockCallVoice();
   const avatar=selected(value,lang,rocketbox);
   if(!rocketbox&&isIPhoneHomeScreen()&&!isCallMuted(readCallOutput(window.localStorage)))warmLocalPiper(value,lang);
   save('avatar',avatar);
   // Keep the 3D model buffer and renderer modules out of an active
   // Video call. The service worker may still save the compressed asset on disk.
   if(real){
     videoAnswered.current=false;setIncoming(true);setVideoBlocked(false);setOpeningAudio(false);
     setVideoPrefs(previous=>saveCallVideoPrefs(callVideoStorage(),{...previous,faces:{...previous.faces,[value]:portrait||realCallPortrait(previous,value)}}));
   }
   const chosenFace=real?portrait||realCallPortrait(videoPrefs,value):videoOn&&callVideoPortrait(videoPrefs,videoOverride,value);
   const entersVideo=chosenFace&&callVideoUrl(chosenFace,import.meta.env.BASE_URL,document.baseURI,location.origin);
   if(!real&&!entersVideo&&hasCallWebGL())preloadSelection(avatar);
   if(!real)saveOfflineAvatar(avatar);
   setGender(value);
 }
 const goToCompanions=useCallback(()=>{videoAnswered.current=false;setGender(null);save('avatar',null);setIncoming(true);setDeclined(null);setOpeningAudio(false);setVideoBlocked(false);},[]);
 const deny=useCallback(()=>{
   save('age',false);save('ageDenied',true);setDenied(true);
 },[]);
 if(denied)return <main className="app gate"><div className="gate-body"><span className="tag">18+</span><h1>{t('Гру можна відкрити, лише якщо тобі є 18 років.')}</h1></div></main>;
 return <>
   {!gender?<main className="call-choose" data-call-screen="character">
     <header><span>тихо вдома · 18+</span><h1>{t('Обери співрозмовника')}</h1><p>{t('Лише один раз. Відеорозмова почнеться відразу.')}</p></header>
     <div className={real?"call-choices real-call-choices":"call-choices"}>
       {real?Object.entries(videoFaces).flatMap(([value,faces])=>faces.map((id,i)=><button key={id} type="button" onClick={()=>choose(value,id)} data-persona={value} data-video-portrait={id}>
         <img src={realCallPosterUrl(id,import.meta.env.BASE_URL,document.baseURI)} alt=""/><span>{selected(value,lang,rocketbox).name} {i+1}<ArrowRight size={17} aria-hidden="true"/></span>
       </button>)):['female','male'].map(value=>{const avatar=selected(value,lang,rocketbox);return <button key={value} type="button" onClick={()=>choose(value)} data-persona={value}>
         <img src={portraitSource(avatar)} alt=""/><span>{avatar.name}<ArrowRight size={17} aria-hidden="true"/></span>
       </button>})}
     </div>
   </main>:frameUrl?<EmbeddedVideoCall key={frameUrl.href} url={frameUrl} poster={photo||portraitSource(selected(gender,lang,rocketbox))} lang={lang} minimal={real}
     onFallback={fallbackToRocketbox} onAnswered={markVideoAnswered} onLocked={deny} onCompanions={goToCompanions} onSettings={showVideoSettings} onFirstFrame={warmVideoFallback} paused={videoSettings}/>:incoming?<IncomingCall avatar={selected(gender,lang,rocketbox)} language={lang} onAnswer={answer} onReject={real?goToCompanions:reject} portraitOverride={photo} minimal={real}/>:<VideoCall avatar={selected(gender,lang,rocketbox)} Room={real||noWebGL?null:Room} minimal={real} portraitOverride={photo} onReturn={goToCompanions} rocketbox={rocketbox} language={lang} region={prefs.region} t={t} onUnderage={deny} onSwitchAvatar={choose} openingAudio={openingAudio} initialDecline={declined} stopDecline={stopDecline}
     fallbackBudget={videoBlocked} videoOptions={videoOptions}/>}
   {videoSettings&&<CallVideoSettings open={videoSettings} lang={lang} gender={gender} onClose={closeVideoSettings}
     onCompanion={value=>{if(value!==gender&&['female','male'].includes(value)){setIncoming(false);choose(value);}}}>
     {videoOptions}
   </CallVideoSettings>}
   {notice&&!real&&<p className="entry-toast call-release" role="status" data-update-notice>{t('Оновлено')}</p>}
 </>;
}
export function mountGame(){createRoot(document.getElementById('root')).render(<App/>);}
