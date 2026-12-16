import React,{Suspense,memo,useEffect,useMemo,useRef,useState} from 'react';
import {Mic,MicOff,Phone,PhoneOff,Send,Video,VideoOff,X} from 'lucide-react';
import {createVoiceCall} from './ai/voice-call.js';
import {unlockSpeech} from './ai/voice.js';
import {crisisResources,defaultMemory,demoReply,language,safetyFor} from './ai/companion.js';
import {newCallId,runCallTurn} from './ai/call-brain.js';
import {socketCallFetch} from './ai/live-call.js';
import {portraitSource} from './startup-portrait.js';
import './video-call.css';

const initialState={active:false,microphone:false,listening:false,speaking:false,recognition:'idle',error:null};
const timerText=seconds=>[Math.floor(seconds/60),seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
// Clock ticks, typing and local camera controls should not update the 3D scene.
const CallScene=memo(({Room,...props})=><Room {...props}/>);
function responseEmotion({text,crisis}){
 if(crisis||/сумн|боляч|шкода|нелегко|важко|тривог|sad|sorry|przykro|smutn/iu.test(text))return 'concerned';
 if(/раді|радий|чудов|вітаю|здорово|супер|congrat|great|świetn|gratul/iu.test(text))return 'happy';
 return 'warm';
}

export function VideoCall({incoming=false,avatar,Room,t,locale='uk',micLanguage='uk',region='other',pairing,connection,onConnectionLost,onRestricted,onClose}){
 const [screen,setScreen]=useState(incoming?'incoming':'active');
 const [started,setStarted]=useState(()=>incoming?0:Date.now());
 const [seconds,setSeconds]=useState(0),[voice,setVoice]=useState(initialState);
 const [camera,setCamera]=useState('off'),[cameraError,setCameraError]=useState(false);
 const [input,setInput]=useState(''),[caption,setCaption]=useState(null),[waiting,setWaiting]=useState(false);
 const [fallbackVoice,setFallbackVoice]=useState(false),[fallbackAnswer,setFallbackAnswer]=useState(false);
 const video=useRef(null),stream=useRef(null),version=useRef(0),generation=useRef(0),mounted=useRef(false);
 const current=useRef(null),controller=useRef(null),title=useRef(null),request=useRef(null),queued=useRef('');
 const prior=useRef([]),demo=useRef(defaultMemory()),previousDemo=useRef(''),demoCount=useRef(0),callId=useRef(null),visemeTimeline=useRef(null);
 current.current={onClose,pairing,connection,onConnectionLost,onRestricted};
 const send=text=>{
   const phrase=String(text||'').trim().slice(0,800);
   if(!phrase||!controller.current?.getState().active)return;
   if(request.current){
     queued.current=phrase;
     request.current.abort();
     return;
   }
   controller.current.interrupt();
   const lang=language(phrase,locale),safety=safetyFor(phrase,lang,region);
   if(safety){
     const result={text:safety.reply,lang,crisis:safety.type==='crisis',crisisRegion:region};
     setCaption({...result,emotion:responseEmotion(result)});
     if(safety.type==='underage')current.current.onRestricted?.();
     return;
   }
   const pair=current.current.pairing;
   if(!pair){
     const reply=demoReply(phrase,demo.current,'room','intro',demoCount.current++,lang,previousDemo.current,region,avatar.gender);
     demo.current=reply.memory;previousDemo.current=reply.reply;
     setCaption({text:reply.reply,lang,emotion:responseEmotion({text:reply.reply})});
     controller.current.speak(reply.reply,{lang});
     return;
   }
   if(current.current.connection!=='online')return;
   const attempt=new AbortController(),id=++generation.current;
   request.current=attempt;setWaiting(true);setCaption(null);setFallbackVoice(false);setFallbackAnswer(false);
   const usable=()=>generation.current===id&&!attempt.signal.aborted&&controller.current?.getState().active;
   let start,reply='',blocked=false;
   callId.current??=newCallId();
   void runCallTurn(pair,{
     message:phrase,companion:{name:avatar.name,gender:avatar.gender},language:lang,
     history:prior.current,crisisRegion:region,adultConfirmed:true,callId:callId.current,
   },{
     signal:attempt.signal,fetchImpl:socketCallFetch(pair),
     speak:(line,language,hooks)=>controller.current?.speak(line,{...hooks,lang:language}),
     stop:()=>controller.current?.interrupt(),
     onAudioTimeline:read=>{if(generation.current===id)visemeTimeline.current=read},
     onPlaybackFallback:()=>{if(usable())setFallbackVoice(true)},
     onEvent:event=>{
       if(!usable())return;
       if(event.type==='start'){start=event;blocked=!!(event.crisis||event.blocked)}
       if(event.type==='sentence'){
         reply=[reply,event.text].filter(Boolean).join(' ');
         const next={text:reply,lang:start?.language||lang,crisis:!!start?.crisis,crisisRegion:region};
         setCaption({...next,emotion:responseEmotion(next)});setWaiting(false);
       }
       if(event.type==='audio'&&event.engine==='browser')setFallbackVoice(true);
       if(event.type==='done'&&event.mode==='demo'&&event.fallback)setFallbackAnswer(true);
     },
   }).then(()=>{
     if(usable()&&!blocked&&reply)prior.current=[...prior.current,{role:'user',content:phrase},{role:'assistant',content:reply}].slice(-8);
   }).catch(()=>{
     if(usable())current.current.onConnectionLost?.();
   }).finally(()=>{
     if(generation.current!==id)return;
     request.current=null;setWaiting(false);
     if(queued.current){const next=queued.current;queued.current='';sendRef.current(next);}
   });
 };
 const sendRef=useRef(send);sendRef.current=send;
 function stopCamera(){
   ++version.current;const currentStream=stream.current;stream.current=null;
   currentStream?.getTracks().forEach(track=>track.stop());
   if(video.current)video.current.srcObject=null;
 }
 function stopCall(){
   ++generation.current;queued.current='';request.current?.abort();request.current=null;prior.current=[];demo.current=defaultMemory();previousDemo.current='';callId.current=null;visemeTimeline.current=null;controller.current?.end();stopCamera();
 }
 useEffect(()=>{
   mounted.current=true;
   controller.current=createVoiceCall({lang:micLanguage,onState:state=>{if(mounted.current)setVoice(state)},onUtterance:text=>sendRef.current(text),onBargeIn:()=>request.current?.abort()});
   if(!incoming)controller.current.accept({microphone:false});
   const stopOnPageHide=()=>{stopCall();setCamera('off');setWaiting(false);setScreen('ended')};
   const hideCamera=()=>{if(document.visibilityState==='hidden'){stopCamera();setCamera('off');controller.current?.setMicrophone(false);}};
   window.addEventListener('pagehide',stopOnPageHide);document.addEventListener('visibilitychange',hideCamera);
   return ()=>{mounted.current=false;window.removeEventListener('pagehide',stopOnPageHide);document.removeEventListener('visibilitychange',hideCamera);stopCall();controller.current=null};
 },[incoming]);
 useEffect(()=>{
   title.current?.focus({preventScroll:true});
   const escape=e=>{if(e.key==='Escape'){e.preventDefault();finish()}};
   window.addEventListener('keydown',escape);return ()=>window.removeEventListener('keydown',escape);
 },[screen]);
 useEffect(()=>{
   if(!started||screen!=='active')return;
   const update=()=>setSeconds(Math.max(0,Math.floor((Date.now()-started)/1000)));
   update();const tick=setInterval(update,500);return ()=>clearInterval(tick);
 },[screen,started]);
 useEffect(()=>{
   if(camera==='on'&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play().catch(()=>{});}
 },[camera]);
 function accept(){
   unlockSpeech();
   controller.current?.accept({microphone:false});
   setStarted(Date.now());setScreen('active');
 }
 function finish(){
   if(screen==='ended'){current.current.onClose();return}
   stopCall();setCamera('off');setWaiting(false);
   if(screen==='incoming'){current.current.onClose();return}
   setScreen('ended');
 }
 async function toggleCamera(){
   if(camera!=='off'){stopCamera();setCamera('off');return}
   setCameraError(false);
   if(!navigator.mediaDevices?.getUserMedia){setCameraError(true);return}
   const id=++version.current;setCamera('pending');
   try{
     const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:480},height:{ideal:640}},audio:false});
     if(!mounted.current||id!==version.current){media.getTracks().forEach(track=>track.stop());return}
     stream.current=media;setCamera('on');
     for(const track of media.getVideoTracks())track.addEventListener('ended',()=>{if(version.current===id){stopCamera();setCamera('off')}},{once:true});
   }catch{if(id===version.current){setCamera('off');setCameraError(true)}}
 }
 function typed(e){e.preventDefault();if(!input.trim()||waiting||!canSend)return;unlockSpeech();send(input);setInput('')}
 const name=avatar.name;
 const phase=voice.speaking?'speaking':(voice.listening||voice.microphone)?'listening':'idle';
 const canSend=!pairing||connection==='online';
 const status=!canSend?connection==='invalid'?t('Відкрий нове посилання з ПК.'):t('Відновлюємо з’єднання з ПК…'):waiting?t('Готує відповідь…'):phase==='speaking'?t('Говорить'):phase==='listening'?t('Слухає'):t('На зв’язку');
 const portrait=portraitSource(avatar);
 const emotion=caption?.emotion||'neutral';
 const pose=useMemo(()=>({phase,emotion,readViseme:()=>visemeTimeline.current?.()}),[phase,emotion]);
 return <main className={`video-call video-call--${screen}`} data-call-server={pairing?connection:'demo'} data-call-screen={screen} data-call-phase={phase} aria-label={t('Відеодзвінок')}>
   <div className="video-call-picture">
    {screen==='active'?<Suspense fallback={<img src={portrait} alt=""/>}><CallScene Room={Room} avatar={avatar} call={pose} t={t}/></Suspense>:<img src={portrait} alt=""/>}
   </div>
   {screen==='active'?<>
    <header className="video-call-header"><div className="video-call-kicker"><span/> {t('ВІДЕОДЗВІНОК')}</div><h1 ref={title} tabIndex={-1}>{name}</h1><p><time aria-label={t('Тривалість дзвінка')}>{timerText(seconds)}</time><span aria-hidden="true"> · </span><span role="status">{status}</span></p></header>
    {camera==='on'&&<div className="video-call-self"><video ref={video} muted autoPlay playsInline aria-label={t('Локальне зображення твоєї камери')}/><span>{t('ТИ')}</span></div>}
    <div className="video-call-bottom">
      {caption&&<div className="video-call-caption" aria-live="polite" lang={caption.lang}><p>{caption.text}</p>{caption.crisis&&crisisResources(caption.lang,caption.crisisRegion).map(link=><a key={link.href} href={link.href}>{link.number} {link.label}</a>)}</div>}
      {(cameraError||voice.error||voice.recognition==='text-only')&&<p className="video-call-note" role="status">{cameraError?t('Камера недоступна. Дзвінок продовжується без відео з твого боку.'):voice.recognition==='text-only'?t('Мікрофон недоступний. Можна написати повідомлення.'):t('Не вдалося озвучити відповідь. Її можна прочитати на екрані.')}</p>}
      <p className="video-call-note" role="status">{!pairing?t('Демодзвінок · без сервера'):fallbackVoice?t('Озвучує браузер'):fallbackAnswer?t('Сервер дав запасну відповідь'):t('Приватний дзвінок · без збереження')}</p>
      <form className="video-call-form" onSubmit={typed}>
       <input aria-label={t('Повідомлення під час дзвінка')} placeholder={t('Або напиши повідомлення…')} maxLength={800} value={input} onChange={e=>setInput(e.target.value)}/>
       <button type="submit" disabled={!input.trim()||waiting||!canSend} aria-label={t('Надіслати повідомлення')}><Send size={18}/></button>
      </form>
      <div className="video-call-controls">
       <CallButton label={t(voice.microphone?'Вимкнути мікрофон':'Увімкнути мікрофон')} pressed={voice.microphone} action={()=>{if(!voice.microphone)unlockSpeech();controller.current?.setMicrophone(!voice.microphone)}} icon={voice.microphone?Mic:MicOff}/>
       <CallButton label={t(camera==='off'?'Увімкнути камеру':'Вимкнути камеру')} pressed={camera==='on'} action={toggleCamera} icon={camera==='on'?Video:VideoOff}/>
       <CallButton label={t('Завершити дзвінок')} action={finish} icon={PhoneOff} tone="red"/>
      </div>
    </div>
   </>:<>
     <header className="video-call-header"><div className="video-call-kicker">{t(screen==='incoming'?'ВХІДНИЙ ВІДЕОДЗВІНОК':'ВІДЕОДЗВІНОК')}</div><h1 tabIndex={-1} ref={title}>{screen==='incoming'?t('{name} дзвонить…',{name}):t('Дзвінок завершено')}</h1><p>{screen==='incoming'?t('Камера за замовчуванням вимкнена'):timerText(seconds)}</p></header>
     <div className="video-call-identity" aria-hidden="true"><img src={portrait} alt=""/>{screen==='ended'&&<span><PhoneOff size={17}/></span>}</div>
     <div className="video-call-bottom video-call-controls">
     {screen==='incoming'?<><CallButton label={t('Відхилити')} action={finish} icon={PhoneOff} tone="red"/><CallButton label={t('Прийняти')} action={accept} icon={Phone} tone="green"/></>:<CallButton label={t('Повернутися додому')} action={finish} icon={X}/>}
     </div>
   </>}
 </main>;
}

function CallButton({icon:Icon,label,action,tone='',pressed}){
 return <button type="button" className={`video-call-control ${tone}`} aria-pressed={pressed} onClick={action}><span className="video-call-control-icon"><Icon size={24} aria-hidden="true"/></span><span>{label}</span></button>;
}
