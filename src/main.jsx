import {pauseBeat,restingBeats} from './callPresence.js';
import {conversationEmotion} from './lifeConversation.js';
import {normalizeMemory,updateProfile,forgetLocal} from './ai/memory.js';
import {isNameQuestion,isProfileKind} from '../shared/profile-facts.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,ChevronRight,Clapperboard,CookingPot,Dices,Heart,House,Armchair,PawPrint,MessageCircle,Mic,Palette,CupSoda,Settings2,Sparkles,Volume2,VolumeX,X} from 'lucide-react';
import Room from './Room.jsx';
import CallStage,{CallLightPicker,safeCallLight} from './CallStage.jsx';
import {createAmbience} from './ambience.js';
import {registerPwa,saveOfflineAvatar,saveOfflineRoomDesign,saveOfflinePet} from './pwa.js';
import {normalizeRoomDesign,toggleRoomDecor} from './roomDesign.js';
import RoomDesign from './ui/RoomDesign.jsx';
import PetPanel from './ui/PetPanel.jsx';
import {normalizePet,petActions} from './pet.js';
import {initialAvatar} from './content.js';
import {heightLimits,normalizeAppearance,physiques,skinTones} from './avatarCustomization.js';
import FaceEditor from './ui/FaceEditor.jsx';
import {crisisMessage,defaultMemory,demoReply,crisisResources,language,safetyFor,safetyRegion} from './ai/companion.js';
import {endpoint,serverRequest} from './ai/server.js';
import {speakLine,startRecognition,stopSpeech,unlockSpeech} from './ai/voice.js';
import {replyWave} from './ai/speech-level.js';
import {backDestination,isAndroidApp,isTextEditor,listenForAndroidBack,nativePlugin,trackAppViewport} from './ai/platform.js';
import MemorySettings from './ai/MemorySettings.jsx';
import ActivityJournal from './ui/ActivityJournal.jsx';
import {journalEntries,recordActivity} from './ui/journal.js';
import {personaFor} from '../shared/persona.mjs';
import ReminderSettings from './ai/ReminderSettings.jsx';
import './style.css';
import './ui/a11y.css';
import {localizedActivities} from './ui/activity-copy.js';
import {translate} from './ui/copy.js';
import {defaultPreferences, fontSizes, languages, preferences, uiLanguage} from './ui/preferences.js';

const icons=[Clapperboard,CookingPot,Palette,Dices,CupSoda];
const stored=(k,f)=>{try{return JSON.parse(localStorage.getItem('tykho:'+k))??f}catch{return f}};
const put=(k,v)=>{try{localStorage.setItem('tykho:'+k,JSON.stringify(v))}catch{}};
const colors={skin:skinTones,hairColor:['#422921','#211d21','#ad6c4a','#d2a775'],clothes:['#b16d53','#8d9474','#596786','#cfad7a']};
const hairOptions=['crop','sweep','bob','tied'], outfitOptions=['home','sweater','hoodie','formal','sport'];
const hairLabels=['Коротка','Набік','Каре','Зібрана'], maleHairLabels=['Кроп','Проділ','Текстурна','Зачіс назад'], outfitLabels=['Футболка з лонгслівом','Светр','Худі','Класичне','Спортивне'];
const outfitCompactLabels=['Шари','Светр','Худі','Класика','Спорт'];
function normalizeAvatar(raw){
 if(!raw||typeof raw!=='object')return null;
 const next={...initialAvatar,...raw};
 const hair={wave:'sweep',bun:'tied',long:'bob'}[next.hair]??next.hair;
 const outfit={knit:'sweater',shirt:'formal',overalls:'home'}[next.outfit]??next.outfit;
 return {...next,...normalizeAppearance(next),gender:next.gender==='male'?'male':'female',hair:hairOptions.includes(hair)?hair:initialAvatar.hair,outfit:outfitOptions.includes(outfit)?outfit:initialAvatar.outfit};
}
const skinNames=['Дуже світла','Світла','Золотиста','Тепла','Мідна','Темна'],physiqueNames=['Худа','Середня','Повніша'],hairNames=['Каштанове','Темне','Мідне','Золотисте'],clothesNames=['Теракота','Шавлія','Синій','Медовий'];
function Mark(){return <span className="mark" aria-hidden="true"><span/><i/></span>}
const deviceLocales=()=>navigator.languages?.length?navigator.languages:[navigator.language];
const autoNames=Object.fromEntries(['uk','pl','en'].map(lang=>[lang,['female','male'].map(gender=>personaFor(gender,lang).name)]));
const suggestedName=(gender,lang)=>autoNames[lang][gender==='male'?1:0];
const tutorial=[
 [MessageCircle,'Поговори з компаньйоном','Натисни «Поговорити», щоб почати відеодзвінок. Можеш написати повідомлення або продиктувати його через мікрофон.'],
 [Volume2,'Увімкни голос','У налаштуваннях можна ввімкнути озвучення відповідей або залишити розмову в тексті.'],
 [Settings2,'Керуй пам’яттю','У налаштуваннях відкрий розділ «Що пам’ятає компаньйон». Можна видалити окремий факт або очистити всю пам’ять та історію.']
];
function LanguagePicker({value,change,t}){
 return <label className="locale-picker">{t('Мова інтерфейсу')}<select value={value} onChange={e=>change(e.target.value)}>
   <option value="auto">{t('Як на пристрої')}</option>{Object.entries(languages).map(([id,name])=><option key={id} lang={id} value={id}>{name}</option>)}
 </select></label>;
}
function useReleaseNotice(){
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
   let timer;
   const remove=registerPwa(()=>{
     setVisible(true);
     clearTimeout(timer);
     timer=setTimeout(()=>setVisible(false),3500);
   });
   return ()=>{clearTimeout(timer);remove();};
 },[]);
 return visible;
}
function App(){
 const [prefs,setPrefs]=useState(()=>preferences(stored('preferences',defaultPreferences)));
 const [systemLocales,setSystemLocales]=useState(deviceLocales);
 const ui=uiLanguage(prefs.language,systemLocales), t=(key,values)=>translate(ui,key,values);
 const updated=useReleaseNotice();
 const notice=<div className="pwa-notice" style={{position:"fixed",zIndex:99}} aria-live="polite" aria-atomic="true">{updated&&<div className="pwa-toast" data-update-notice><Check size={16} aria-hidden="true"/> {t('Оновлено')}</div>}</div>;
 const region=safetyRegion(prefs.region,systemLocales);
 const activities=localizedActivities(ui);
 const [tutorialStep,setTutorialStep]=useState(0);
 const dialog=useRef(null), tutorialReturn=useRef(null);
 function updatePrefs(key,value){setPrefs(prev=>{const next=preferences({...prev,[key]:value});put('preferences',next);return next})}
 useEffect(()=>{
   function refresh(){setSystemLocales(deviceLocales())}
   window.addEventListener('languagechange',refresh);
   return()=>window.removeEventListener('languagechange',refresh);
 },[]);
 useEffect(()=>{
   document.documentElement.lang=ui;
   document.documentElement.dataset.textSize=prefs.fontSize;
   document.documentElement.dataset.contrast=String(prefs.contrast);
   document.title=translate(ui,'тихо вдома');
 },[ui,prefs.fontSize,prefs.contrast]);
 const [ageDenied,setAgeDenied]=useState(()=>stored('ageDenied',false)===true),[accepted,setAccepted]=useState(()=>stored('age',false)===true&&stored('ageDenied',false)!==true),[avatar,setAvatar]=useState(()=>normalizeAvatar(stored('avatar',null))),[draft,setDraft]=useState(()=>normalizeAvatar(stored('avatar',null))||normalizeAvatar({...initialAvatar,name:suggestedName('female',ui)}));
 useEffect(()=>{if(accepted)saveOfflineAvatar(avatar)},[accepted,avatar]);
 const [roomDesign,setRoomDesign]=useState(()=>normalizeRoomDesign(stored('roomDesign',null)));
 const [roomAngle,setRoomAngle]=useState('living');
 const [roomAssetStatus,setRoomAssetStatus]=useState({pending:false,error:false}),[roomRetry,setRoomRetry]=useState(0);
 useEffect(()=>{if(accepted){put('roomDesign',roomDesign);saveOfflineRoomDesign(roomDesign)}},[accepted,roomDesign]);
 const [pet,setPet]=useState(()=>normalizePet(stored('pet',null)));
 const [petMode,setPetMode]=useState('ambient'),[petStatus,setPetStatus]=useState('idle'),[petRetry,setPetRetry]=useState(0),[petReplay,setPetReplay]=useState(0);
 useEffect(()=>{if(accepted){put('pet',pet);saveOfflinePet(pet)}},[accepted,pet]);
 const [view,setView]=useState(()=>stored('avatar',null)?'room':'create'),[activity,setActivity]=useState('room'),[acted,setActed]=useState(null),[panel,setPanel]=useState(null),[step,setStep]=useState(0);
 const [journal,setJournal]=useState(()=>journalEntries(stored('journal',[])));
 const [memory,setMemory]=useState(()=>normalizeMemory(stored('memory',defaultMemory()))),[messages,setMessages]=useState(()=>stored('messages',[]).filter(m=>typeof m?.text==='string'&&!m.private&&!m.crisis&&!safetyFor(m.text,m.lang||language(m.text)))),[draftText,setDraftText]=useState(''),[sending,setSending]=useState(false);
 const [config,setConfig]=useState(()=>({...stored('server',{url:'',voice:false}),token:''})),[serverMode,setServerMode]=useState('demo'),[modeNote,setModeNote]=useState('');
 const [remoteFacts,setRemoteFacts]=useState([]),[remoteStatus,setRemoteStatus]=useState(''),[memoryBusy,setMemoryBusy]=useState(false),[memoryRevision,setMemoryRevision]=useState(0);
 const [voiceLanguage,setVoiceLanguage]=useState(()=>stored('voiceLanguage','auto')),[lastLanguage,setLastLanguage]=useState(()=>stored('lastLanguage',null));
 const [speaking,setSpeaking]=useState(false),[listening,setListening]=useState(false),[voiceNote,setVoiceNote]=useState('');
 const [speechCue,setSpeechCue]=useState(null);
 const [callBeat,setCallBeat]=useState(null), [endingCall,setEndingCall]=useState(false);
 const beatId=useRef(0), pauseCount=useRef(0), idleCount=useRef(0);
 const pauseTimer=useRef(0), hangTimer=useRef(0), hangPending=useRef(false);
 function cueCall(name,override=false){
   const next={name,id:++beatId.current};
   setCallBeat(old=>override||!old?next:old);
 }
 function markPause(text){
   if(hangPending.current||backState.current.panel!=='chat')return;
   cueCall(pauseBeat(pauseCount.current++,text));
 }
 function typeDuringCall(text){
   setDraftText(text);
   clearTimeout(pauseTimer.current);
   if(text.trim())pauseTimer.current=setTimeout(()=>markPause(text),950);
 }
 useEffect(()=>{
   if(panel!=='chat'||speaking||listening||sending||callBeat||endingCall)return;
   const timeout=setTimeout(()=>cueCall(restingBeats[idleCount.current++%restingBeats.length]),13500);
   return()=>clearTimeout(timeout);
 },[panel,speaking,listening,sending,callBeat,endingCall,draftText]);
 useEffect(()=>()=>{clearTimeout(pauseTimer.current);clearTimeout(hangTimer.current)},[]);
 const [callLight,setCallLight]=useState(()=>safeCallLight(stored('callLight',null)));
 const changeCallLight=light=>{setCallLight(light);put('callLight',light)};
 useEffect(()=>{
   if(view!=='create'||avatar)return;
   setDraft(d=>Object.values(autoNames).flat().includes(d.name)?{...d,name:suggestedName(d.gender,ui)}:d);
 },[ui,view,avatar]);
 useEffect(()=>{
   if(!panel||!dialog.current)return;
   dialog.current.querySelector('[data-dialog-focus]')?.focus({preventScroll:true});
 },[panel,tutorialStep]);
 const ambience=useRef(null);
 const chatLog=useRef(null),backState=useRef(null),rec=useRef(null),recognitionVersion=useRef(0),speakTimer=useRef(0),speechVersion=useRef(0),lastFocus=useRef(null),liveHistory=useRef([]),requesting=useRef(false);
 const a=activities.find(x=>x.id===activity), who=view==='create'?draft:(avatar||draft);
 const nativeSound=window.Capacitor?.isNativePlatform?.();
 backState.current={panel,view,step,avatar,activity,finishTutorial};
 useEffect(()=>{
   ambience.current?.setActivity(activity);
   if(!accepted||view!=='room'||!config.voice)void ambience.current?.setEnabled(false);
 },[accepted,activity,view,config.voice]);
 useEffect(()=>()=>ambience.current?.dispose(),[]);
 function roomAudio(enabled){
   if(nativeSound)return;
   if(!enabled){void ambience.current?.setEnabled(false);return}
   ambience.current??=createAmbience();
   ambience.current.setActivity(activity);
   void ambience.current.setEnabled(true);
 }
 function primeRoomAudio(event){
   // A saved preference may resume after the first real touch, not autoplay.
   if(view==='room'&&config.voice&&!event.target.closest?.('[data-sound-toggle]'))roomAudio(true);
 }
 useEffect(()=>trackAppViewport(),[]);
 useEffect(()=>listenForAndroidBack(app=>{
   const editor=document.activeElement;
   const target=backDestination({...backState.current,editing:isTextEditor(editor),keyboard:document.documentElement.dataset.nativeKeyboard==='true'});
   if(target==='keyboard'){
     if(isTextEditor(editor))editor.blur();
     Promise.resolve(nativePlugin('Keyboard')?.hide?.()).catch(()=>{});
   }else if(target==='panel')closePanel();
   else if(target==='previous-step')setStep(n=>Math.max(0,n-1));
   else if(target==='room'){setView('room');setActivity('room');setActed(null);}
   else Promise.resolve(app.exitApp?.()).catch(()=>{});
 }),[]);
 useEffect(()=>{
   function esc(e){if(e.key==='Escape'&&backState.current.panel){e.preventDefault();closePanel()}}
   function tab(e){
     if(e.key!=='Tab'||!dialog.current)return;
     const controls=[...dialog.current.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),summary')];
     if(!controls.length)return;
     const at=controls.indexOf(document.activeElement);
     if((e.shiftKey&&at<=0)||(!e.shiftKey&&at===controls.length-1)){
       e.preventDefault();controls[e.shiftKey?controls.length-1:0].focus();
     }
   }
   window.addEventListener('keydown',tab);
   window.addEventListener('keydown',esc);
   return()=>{window.removeEventListener('keydown',esc);window.removeEventListener('keydown',tab)};
 },[]);
 useEffect(()=>{
   const log=chatLog.current;
   if(panel!=='chat'||!log)return;
   log.scrollTop=log.scrollHeight;
 },[panel,messages,sending]);
 useEffect(()=>{
   const log=chatLog.current;
   if(panel!=='chat'||!log||!window.ResizeObserver)return;
   let oldHeight=log.clientHeight;
   const observer=new ResizeObserver(()=>{
     const nearBottom=log.scrollHeight-log.scrollTop-oldHeight<80;
     oldHeight=log.clientHeight;
     if(nearBottom)log.scrollTop=log.scrollHeight;
   });
   observer.observe(log);
   return()=>observer.disconnect();
 },[panel]);
 useEffect(()=>{
   setServerMode('demo');liveHistory.current=[];setRemoteFacts([]);
   if(!config.url)return;
   const abort=new AbortController();
   serverRequest(config,'/api/health',{signal:abort.signal,timeout:3500})
     .then(data=>{if(!abort.signal.aborted)setServerMode(data?.mode==='demo'?'demo':'live')}).catch(()=>{});
   return()=>abort.abort();
 },[config.url,config.token]);
 useEffect(()=>{
   if(panel!=='settings'||!config.url){setRemoteStatus('');return}
   const abort=new AbortController();
   setRemoteStatus('Завантажую факти із сервера…');
   serverRequest(config,'/api/memory',{signal:abort.signal})
     .then(data=>{if(!abort.signal.aborted){setRemoteFacts(Array.isArray(data?.facts)?data.facts:[]);setRemoteStatus('')}})
     .catch(()=>{if(!abort.signal.aborted){setRemoteFacts([]);setRemoteStatus('Серверні факти зараз недоступні.')}});
   return()=>abort.abort();
 },[panel,config.url,config.token,memoryRevision]);
 useEffect(()=>{
   function changed(e){
     if(e.key==='tykho:journal'||e.key===null)setJournal(journalEntries(stored('journal',[])));
     if(e.key!=='tykho:memoryRevision')return;
     liveHistory.current=[];setMessages([]);setMemory(stored('memory',defaultMemory()));setMemoryRevision(x=>x+1);
   }
   window.addEventListener('storage',changed);
   return()=>window.removeEventListener('storage',changed);
 },[]);
 useEffect(()=>{if(panel!=='chat'&&rec.current)abortRecording()},[panel]);
 useEffect(()=>()=>{clearTimeout(speakTimer.current);recognitionVersion.current++;rec.current?.abort();stopSpeech()},[]);
 function edit(k,v){setDraft(d=>({...d,[k]:v}))}
 function chooseGender(g){setDraft(d=>({...d,gender:g,face:d.gender===g?d.face:normalizeAppearance().face,name:!d.name||Object.values(autoNames).flat().includes(d.name)?suggestedName(g,ui):d.name}))}
 function completeActivity(item){
   const entries=recordActivity(stored('journal',[]),item.id);
   put('journal',entries);setJournal(entries);setActed(item.id);animate(item.answer,false,ui);
 }
 function clearJournal(){put('journal',[]);setJournal([])}
 function saveAvatar(){
   const next=normalizeAvatar({...draft,name:draft.name.trim()||t('Мій компаньйон')});
   put('avatar',next);setAvatar(next);setView('room');setActivity('room');
   if(!stored('tutorialSeen',false)){tutorialReturn.current=null;setTutorialStep(0);setPanel('tutorial');}
 }
 function finishTutorial(){
   put('tutorialSeen',true);
   if(tutorialReturn.current){setPanel('settings');tutorialReturn.current=null}
   else{setPanel(null);requestAnimationFrame(()=>document.querySelector('.home-body h1')?.focus({preventScroll:true}))}
 }
 function animate(line,force=false,lang=language(line,lastLanguage||ui),wave,prompt,blocked,vised){
   const version=++speechVersion.current;
   setSpeechCue({id:version,text:line,lang,emotion:conversationEmotion(line,prompt,blocked)});
   const finish=()=>{if(version!==speechVersion.current)return;clearTimeout(speakTimer.current);setSpeaking(false)};
   clearTimeout(speakTimer.current);
   const mimeSilently=()=>{
     setSpeaking(true);
     speakTimer.current=setTimeout(finish,Math.min(6500,Math.max(1000,line.length*55)));
   };
   if(!(config.voice||force)){mimeSilently();return}
   setSpeaking(false);
   const supported=speakLine(line,lang,{wave,visemes:vised,onStart:()=>{if(version!==speechVersion.current)return;clearTimeout(speakTimer.current);setSpeaking(true);speakTimer.current=setTimeout(finish,26000)},onEnd:finish,onError:()=>{if(version===speechVersion.current&&backState.current.panel==='chat')setVoiceNote('Не вдалося озвучити відповідь. Перевір голоси й гучність на пристрої.')}});
   if(!supported){
     mimeSilently();
     if(force)setVoiceNote('Озвучення недоступне на цьому пристрої.');
   }
 }
 function chooseActivity(item){setPetMode('ambient');setActed(null);setActivity(item.id);setPanel(null);animate(item.say,false,ui);requestAnimationFrame(()=>document.querySelector('.home-body h1')?.focus({preventScroll:true}))}
 function choosePetCoat(coat){
   const next=normalizePet(coat);setPet(next);setPetReplay(n=>n+1)
   setPetMode(next?'walk':'ambient')
   if(next){setActivity('room');setActed(null);closePanel()}
 }
 function choosePetAction(mode){
   if(!pet||!petActions.some(a=>a.id===mode))return
   setActivity('room');setActed(null);setPetMode(mode);setPetReplay(n=>n+1);closePanel()
 }
 function openPanel(id,e){
   lastFocus.current=e?.currentTarget||null;
   if(id==='chat'&&backState.current.panel!=='chat'){
     pauseCount.current=0;idleCount.current=0;cueCall('hello',true);
   }
   setPanel(id);
 }
 function finishHangup(){
   clearTimeout(hangTimer.current);
   hangPending.current=false;
   setCallBeat(null);setEndingCall(false);setPanel(null);
   setTimeout(()=>lastFocus.current?.focus({preventScroll:true}),20);
 }
 function completeCallBeat(beat){
   if(beat.name==='bye'&&hangPending.current){finishHangup();return}
   setCallBeat(old=>old?.id===beat.id?null:old);
 }
 function closePanel(){
   if(backState.current.panel==='tutorial'){backState.current.finishTutorial();return}
   if(isTextEditor(document.activeElement))document.activeElement.blur();
   if(backState.current.panel==='chat'){
     if(hangPending.current)return;
     hangPending.current=true;setEndingCall(true);
     clearTimeout(pauseTimer.current);
     if(rec.current)abortRecording();
     speechVersion.current++;clearTimeout(speakTimer.current);stopSpeech();setSpeaking(false);
     cueCall('bye',true);
     hangTimer.current=setTimeout(finishHangup,5400);
     return;
   }
   setPanel(null);
   setTimeout(()=>lastFocus.current?.focus({preventScroll:true}),20);
 }
 function saveSettings(e){
   e.preventDefault();const fd=new FormData(e.currentTarget);const url=String(fd.get('url')||'').trim();
   try{if(url)endpoint(url,'/api/health')}catch(err){setModeNote('Введи дійсну адресу сервера.');return}
   const next={url,token:String(fd.get('token')||'').trim(),voice:fd.get('voice')==='on'};
   if(next.voice&&!config.voice){unlockSpeech();roomAudio(true);}else if(!next.voice)roomAudio(false);
   const lang=String(fd.get('voiceLanguage')||'auto');
   setVoiceLanguage(lang);put('voiceLanguage',lang);
   setConfig(next);put('server',{url:next.url,voice:next.voice});setModeNote('Налаштування збережено.');
 }
 async function send(e){
   e.preventDefault();const text=draftText.trim().slice(0,800);
   if(!text||requesting.current||memoryBusy||hangPending.current)return;
   clearTimeout(pauseTimer.current);
   markPause(text);
   if(rec.current)abortRecording();
   requesting.current=true;setSending(true);setDraftText('');setVoiceNote('');
   if(config.voice)unlockSpeech();
   const lang=language(text,lastLanguage||ui),phase=acted===activity?'engaged':'intro';
   setLastLanguage(lang);put('lastLanguage',lang);
   const user={role:'user',text,lang};
   const first=[...messages,user].slice(-36);setMessages(first);
   const previousReply=messages.findLast(m=>m.role==='assistant'&&!m.private)?.text||'';
   const localSafety=safetyFor(text,lang,region);
   let reply=localSafety?.reply, resultLanguage=lang, blocked=localSafety?.type, received=false, wave, vised;
   try{
     // A name corrected while offline outranks the server’s older copy until re-confirmed there.
     if(!reply&&memory.pending?.includes('name')&&isNameQuestion(text))reply=demoReply(text,memory,activity,phase,0,lang,previousReply,region,who.gender).reply;
     if(!reply&&config.url){
       try{
         const data=await serverRequest(config,'/api/chat',{method:'POST',timeout:45000,body:{
           message:text,companion:{name:who.name,gender:who.gender},activity,phase,language:lang,crisisRegion:region||'other',
           history:liveHistory.current.slice(-8),adultConfirmed:accepted===true
         }});
         if(typeof data?.reply!=='string'||!data.reply.trim())throw new Error('Empty reply');
         received=true;
         resultLanguage=['uk','pl','en'].includes(data.language)?data.language:lang;
         blocked=data.crisis?'crisis':data.blocked;
         if(!blocked){
           const next=updateProfile(memory,text);
           setMemory(next);put('memory',next);
         }
         reply=blocked==='crisis'?crisisMessage(resultLanguage,region):data.reply.slice(0,1600);
         if(!blocked&&config.voice){
            wave=replyWave(data.audio);
            vised=data.audio?.visemes??data.visemes;
         }
         setServerMode(data.mode==='demo'?'demo':'live');
       }catch{setServerMode('demo')}
     }
     if(!reply){
       const demo=demoReply(text,memory,activity,phase,Math.floor(messages.length/2),lang,previousReply,region,who.gender);
       reply=demo.reply;setMemory(demo.memory);put('memory',demo.memory);
     }
     const assistant={role:'assistant',text:reply,lang:resultLanguage,crisis:blocked==='crisis',crisisRegion:blocked==='crisis'?region:undefined,private:!!blocked};
     const transcript=[...first.slice(0,-1),{...user,private:!!blocked},assistant].slice(-36);
     setMessages(transcript);
     put('messages',transcript.filter(m=>!m.private&&!m.crisis));
     if(received&&!blocked)liveHistory.current=[...liveHistory.current,{role:'user',content:text},{role:'assistant',content:reply}].slice(-8);
     if(blocked==='underage'){put('age',false);put('ageDenied',true);setAgeDenied(true);setAccepted(false);setModeNote('Гру можна відкрити, лише якщо тобі є 18 років.');return}
     if(backState.current.panel==='chat'&&!hangPending.current)animate(reply,false,resultLanguage,wave,text,!!blocked,vised);
   }finally{requesting.current=false;setSending(false)}
 }
 function abortRecording(){
   recognitionVersion.current++;
   try{rec.current?.abort()}catch{}
   rec.current=null;setListening(false);
   setVoiceNote(old=>/^(Готую|Слухаю)/.test(old)?'':old);
 }
 function listen(){
   if(hangPending.current)return;
   if(rec.current){try{rec.current.stop()}catch{abortRecording()}return}
   const version=++recognitionVersion.current;
   const current=()=>version===recognitionVersion.current;
   const native=isAndroidApp();
   if(native&&isTextEditor(document.activeElement))document.activeElement.blur();
   speechVersion.current++;clearTimeout(speakTimer.current);stopSpeech();setSpeaking(false);
   setVoiceNote('Готую мікрофон…');
   let ended=false;
   try{
     const r=startRecognition(voiceLanguage==='auto'?(lastLanguage||ui):voiceLanguage,{
       onStart:()=>{if(current())setVoiceNote('Слухаю… Голос не надсилається автоматично.')},
       onText:text=>{if(current()){setDraftText(d=>[d,text].filter(Boolean).join(' ').slice(0,800));markPause(text)}},
       onEnd:()=>{
         ended=true;
         if(current()){rec.current=null;setListening(false);setVoiceNote(old=>/^(Готую|Слухаю)/.test(old)?'':old)}
       },
       onError:error=>{
         if(!current()||error==='aborted')return;
         setListening(false);
         if(error==='not-allowed'||error==='service-not-allowed')setVoiceNote(native?'Дозволь доступ до мікрофона в налаштуваннях Android або введи текст.':'Дозволь доступ до мікрофона в налаштуваннях браузера або введи текст.');
         else if(error==='service-unavailable')setVoiceNote('Служба розпізнавання мовлення на цьому пристрої недоступна. Можна надрукувати повідомлення.');
         else setVoiceNote('Не вдалося розпізнати голос. Можна надрукувати повідомлення.');
       }
     });
     if(!r){setVoiceNote('Голосове введення тут недоступне. Можна надрукувати повідомлення.');return}
     if(!ended){rec.current=r;setListening(true)}
   }catch{setVoiceNote('Не вдалося запустити мікрофон. Можна надрукувати повідомлення.')}
 }
 function forgetHistory(){liveHistory.current=[];setMessages([]);put('messages',[]);put('memoryRevision',Date.now()+':'+Math.random())}
 async function removeFact(scope,id,kind){
   if(requesting.current||memoryBusy)return;
   if(scope==='local'){
     const next=forgetLocal(memory,id);
     setMemory(next);put('memory',next);forgetHistory();setModeNote('Локальний факт видалено.');return;
   }
   setMemoryBusy(true);
   try{
     await serverRequest(config,'/api/memory/'+encodeURIComponent(id),{method:'DELETE'});
     setRemoteFacts(old=>old.filter(f=>String(f.id)!==String(id)));
     if(isProfileKind(kind)){const next=forgetLocal(memory,kind);setMemory(next);put('memory',next)}
     forgetHistory();setModeNote('Факт видалено із сервера.');
   }
   catch{setModeNote('Не вдалося видалити факт із сервера. Спробуй ще раз, коли він доступний.')}
   finally{setMemoryBusy(false)}
 }
 async function resetMemory(){
   if(requesting.current||memoryBusy)return;
   setMemoryBusy(true);
   const next=defaultMemory();setMemory(next);put('memory',next);forgetHistory();
   try{if(config.url)await serverRequest(config,'/api/memory',{method:'DELETE'});setRemoteFacts([]);setModeNote('Історію і пам’ять очищено.')}
   catch{setModeNote('Локальну пам’ять очищено. Серверні факти не видалено: сервер недоступний.')}
   finally{setMemoryBusy(false)}
 }
 if(!accepted)return <main className="app gate">{notice}<header className="top"><div className="brand"><Mark/><span>{t('тихо вдома')}<small>{t('ІНТЕРАКТИВНА 3D-КІМНАТА')}</small></span></div></header><div className="gate-art" aria-hidden="true"><i/><b/><span>☾</span></div><div className="gate-body"><LanguagePicker value={prefs.language} change={v=>updatePrefs('language',v)} t={t}/><div className="eyebrow"><span className="tag">18+</span> {t('ПЕРЕД ТИМ ЯК УВІЙТИ')}</div><h1>{t('Тихий вечір починається тут.')}</h1><p>{t('Затишна кімната і віртуальний компаньйон. Демо для повнолітніх, без сексуальних сцен. Не замінює живого спілкування чи професійної допомоги.')}</p><button className="primary" disabled={ageDenied} onClick={()=>{put('age',true);setAccepted(true)}}>{t('Мені є 18')} <ArrowRight size={19}/></button><button className="plain" onClick={()=>setModeNote('Гру можна відкрити, лише якщо тобі є 18 років.')}>{t('Мені немає 18')}</button>{(modeNote||ageDenied)&&<p role="status">{t(modeNote||'Гру можна відкрити, лише якщо тобі є 18 років.')}</p>}</div></main>;
 const make=view==='create';
 const inCall=!make;
 const persona=personaFor(who.gender,ui);
 return <main className={'app '+(make?'creator':'home')+(panel?' has-panel':'')+(panel==='chat'?' in-conversation':'')+(panel==='room-design'?' room-design-open':'')+(inCall?' call-active':'')} onClickCapture={primeRoomAudio}>
  {notice}
  <div className="app-content" inert={!!panel}>
  <header className="top"><div className="brand"><Mark/><span>{t('тихо вдома')}<small>{make?t('НАЛАШТУВАННЯ ПЕРСОНАЖА'):t('КОМПАНЬЙОН · 3D-ДЕМО')}</small></span></div>
    {!make?<button className="ic ghost" aria-label={t('Налаштування')} onClick={e=>openPanel('settings',e)}><Settings2 size={20}/></button>:avatar?<button className="ic ghost" aria-label={t('Назад до кімнати')} onClick={()=>setView('room')}><X size={20}/></button>:<span className="tag dim">18+</span>}
  </header>
  {make&&<section className="create-heading"><span className="eyebrow"><span className="dot"/> {t('ПЕРШЕ ЗНАЙОМСТВО')}</span><h1>{t('Твій компаньйон')}</h1></section>}
  <section className={'stage '+(make?'stage-preview':inCall?'stage-room stage-call':'stage-room')} aria-label={make?t('3D-перегляд персонажа'):t('3D-кімната')}>{inCall?<CallStage avatar={who} speaking={speaking} speechCue={speechCue} light={callLight} beat={callBeat} onBeatEnd={completeCallBeat} t={t}/>:<Room avatar={who} activity={make?'room':activity} speaking={speaking} speechCue={speechCue} conversation={panel==='chat'} preview={make} faceEditor={make&&step===1} t={t} activityLabel={a?.title} design={roomDesign} designAngle={roomAngle} designEditing={panel==='room-design'} onDesignStatus={setRoomAssetStatus} designRetry={roomRetry} pet={make?null:pet} petMode={petMode} petRetry={petRetry} petReplay={petReplay} onPetStatus={setPetStatus}/>}
    {make?<div className="stage-label"><span className="live-dot"/> {t('ПЕРЕГЛЯД У 3D')}</div>:<><div className="stage-label"><span className="live-dot"/>{inCall?(ui==='pl'?'ROZMOWA WIDEO':ui==='en'?'VIDEO CALL':'ВІДЕОДЗВІНОК'):a?a.sub.toLocaleUpperCase(ui):pet&&petMode!=='ambient'?t(petActions.find(x=>x.id===petMode)?.name??'Кіт').toLocaleUpperCase(ui):t('КІМНАТА · ВЕЧІР')}</div>{inCall?<div className="call-light-control"><CallLightPicker value={callLight} lang={ui} onChange={changeCallLight}/></div>:a?<button className="stage-home ic" onClick={()=>setActivity('room')} aria-label={t('Повернутися до кімнати')}><ArrowLeft size={17}/></button>:<button className="stage-home ic design-open" type="button" onClick={e=>openPanel('room-design',e)} aria-label={t('Оформити кімнату')} title={t('Оформити кімнату')}><Armchair size={18}/></button>}</>}
  </section>
  {make?<section className="create-controls" aria-label={t('Зовнішність персонажа')}>
    <div className="tabs avatar-tabs" role="group" aria-label={t('Зовнішність персонажа')}>
      {['01 · Персонаж','02 · Обличчя','03 · Стиль'].map((tab,i)=><button type="button" key={tab} className={step===i?'on':''} aria-pressed={step===i} onClick={()=>setStep(i)}>{t(tab)}</button>)}
    </div>
    {step===0?<><div className="duo"><label>{t('Ім’я')}<input value={draft.name} onChange={e=>edit('name',e.target.value.slice(0,24))} placeholder={t('Ім’я персонажа')}/></label><div><span className="small-label">{t('Персонаж')}</span><div className="seg"><button className={draft.gender==='female'?'on':''} aria-pressed={draft.gender==='female'} onClick={()=>chooseGender('female')}>{t('Жінка')}</button><button className={draft.gender==='male'?'on':''} aria-pressed={draft.gender==='male'} onClick={()=>chooseGender('male')}>{t('Чоловік')}</button></div></div></div>
      <Swatches label={t('Колір шкіри')} values={colors.skin} names={skinNames.map(t)} active={draft.skin} choose={v=>edit('skin',v)}/>
      <Choices label={t('Статура')} values={physiques} names={physiqueNames.map(t)} active={draft.physique} choose={v=>edit('physique',v)}/>
      <label className="avatar-slider height-slider"><span>{t('Зріст')}</span><output>{t('{height} см',{height:draft.height})}</output><input type="range" min={heightLimits.min} max={heightLimits.max} step={1} value={draft.height} aria-label={t('Зріст')} aria-valuetext={t('{height} см',{height:draft.height})} onChange={e=>edit('height',Number(e.target.value))}/></label>
      <div className="custom-first-actions"><button type="button" className="plain" onClick={()=>setStep(1)}>{t('Налаштувати обличчя')}</button><button className="primary" type="button" onClick={()=>setStep(2)}>{t('Обрати стиль')} <ArrowRight size={18}/></button></div>
    </>:step===1?<FaceEditor avatar={draft} t={t} onFace={v=>edit('face',v)} onBeard={v=>edit('beard',v)} next={()=>setStep(2)}/>:<>
      <div className="style-rows"><Choices label={t('Зачіска')} values={hairOptions} names={(draft.gender==='male'?maleHairLabels:hairLabels).map(t)} active={draft.hair} choose={v=>edit('hair',v)}/><Swatches label={t('Волосся')} values={colors.hairColor} names={hairNames.map(t)} active={draft.hairColor} choose={v=>edit('hairColor',v)}/><Choices garment label={t('Вбрання')} values={outfitOptions} names={outfitLabels.map(t)} compactNames={outfitCompactLabels.map(t)} active={draft.outfit} choose={v=>edit('outfit',v)}/><Swatches label={t('Колір одягу')} values={colors.clothes} names={clothesNames.map(t)} active={draft.clothes} choose={v=>edit('clothes',v)}/></div>
      <button className="primary" onClick={saveAvatar}>{t('Увійти до кімнати')} <ArrowRight size={18}/></button></>}
  </section>:<>
   <section className="home-body">
     <div className="room-title"><div><div className="eyebrow"><span className="dot"/> {a?t('РАЗОМ')+' · '+a.n+'/05':t('ХВИЛИНА ДЛЯ СЕБЕ')}</div><h1 tabIndex={-1}>{a?a.title:t('{name} вдома',{name:who.name})}</h1></div><button className="ic ghost" data-sound-toggle aria-pressed={config.voice} aria-label={nativeSound?t(config.voice?'Вимкнути озвучку':'Увімкнути озвучку'):t(config.voice?'Вимкнути звук':'Увімкнути звук')} onClick={()=>{const next={...config,voice:!config.voice};roomAudio(next.voice);setConfig(next);put('server',{url:next.url,voice:next.voice});if(!next.voice)stopSpeech();else animate(a?.say||t('Привіт! Добре, що ти тут.'),true,ui)}}>{config.voice?<Volume2 size={20}/>:<VolumeX size={20}/>}</button></div>
     <p className="room-copy">{a?<><span className="quote">“</span>{acted===a.id?a.answer:a.say}</>:t('Тут можна поговорити, провести вечір разом або просто відпочити.')}</p>
     {pet&&petMode!=='ambient'&&petStatus==='loading'&&<p className="pet-note" role="status">{t('Завантажуємо кота…')}</p>}
     {pet&&petStatus==='error'&&<button type="button" className="plain" onClick={e=>openPanel('pet',e)}>{t('Не вдалося завантажити кота.')}</button>}
     {a&&acted!==a.id?<button className="primary" onClick={()=>completeActivity(a)}><span><Sparkles size={18}/> {a.cta}</span><ArrowRight size={19}/></button>:<button className="primary" onClick={e=>openPanel('chat',e)}><span><MessageCircle size={18}/> {t('Поговорити')}</span><ArrowUp size={19}/></button>}
   </section>

  </>}
  </div>
  {panel&&!make&&<div className="veil" aria-hidden="true" onClick={closePanel}/>}
  {panel==='tutorial'&&!make&&<Tutorial index={tutorialStep} step={setTutorialStep} finish={finishTutorial} t={t} dialog={dialog}/>}
  {panel&&panel!=='tutorial'&&!make&&<section ref={dialog} className={'sheet '+panel} role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div className="sheet-handle" aria-hidden="true"/><div className="sheet-head"><div className="sheet-heading"><span className="eyebrow"><span className="dot"/> {panel==='activities'?t('П’ЯТЬ СПІЛЬНИХ ЗАНЯТЬ'):panel==='settings'?t('ТВІЙ ПРОСТІР'):panel==='room-design'||panel==='pet'?t('ТВІЙ ПРОСТІР'):serverMode==='live'?t('СЕРВЕР ПІДКЛЮЧЕНО'):t('ДЕМО · ГОТОВІ ВІДПОВІДІ')}</span><h2 tabIndex={-1} data-dialog-focus id="sheet-title">{panel==='chat'?who.name:panel==='activities'?t('Що зробимо разом?'):panel==='room-design'?t('Оформити кімнату'):panel==='pet'?t('Домашній улюбленець'):t('Налаштування')}</h2></div><button className="ic ghost" aria-label={panel==='chat'?({uk:'Завершити дзвінок',pl:'Zakończ rozmowę',en:'End call'}[ui]):t('Закрити')} disabled={panel==='chat'&&endingCall} onClick={closePanel}><X size={20}/></button></div>
    {panel==='room-design'&&<RoomDesign value={roomDesign} status={roomAssetStatus} angle={roomAngle} onAngle={setRoomAngle} onStyle={style=>setRoomDesign(d=>normalizeRoomDesign({...d,style}))}
      onDecor={id=>setRoomDesign(d=>toggleRoomDecor(d,id))} onRetry={()=>setRoomRetry(x=>x+1)} t={t}/>}
    {panel==='pet'&&<PetPanel coat={pet} mode={petMode} status={petStatus} onCoat={choosePetCoat}
      onAction={choosePetAction} onRetry={()=>setPetRetry(x=>x+1)} t={t}/>}
    {panel==='activities'&&<div className="activity-list">{activities.map((x,i)=>{const Icon=icons[i];return <button key={x.id} onClick={()=>chooseActivity(x)}><span className={'act-icon act-'+x.id}><Icon size={20}/></span><span className="act-text"><strong>{x.title}</strong><small>{x.desc}</small></span><ChevronRight size={16}/></button>})}</div>}
    {panel==='chat'&&<><div className="chat-call-tools"><CallLightPicker value={callLight} lang={ui} onChange={changeCallLight}/></div><div ref={chatLog} className="chat-log" role="log" aria-live="polite">
       <div className="chat-meta">{t('СЬОГОДНІ · ТИХО ВДОМА')}</div>
       {(!messages.length? [{role:'assistant',lang:ui,text:a?.say||t('Привіт! Добре, що ти тут. Як минув твій день?')}]:messages).map((m,i)=><div key={i} className={'message-row '+m.role}><div className={'bubble '+(m.crisis?'alert':'')}><div lang={m.lang}>{m.text}</div>{m.crisis&&<div className="help-links" lang={m.lang}>{crisisResources(m.lang,m.crisisRegion).map(link=><a key={link.href} href={link.href}><strong>{link.number}</strong> {link.label}</a>)}</div>}{m.role==='assistant'&&!m.crisis&&<button className="speak" aria-label={t('Озвучити відповідь')} onClick={()=>animate(m.text,true,m.lang)}><Volume2 size={14}/></button>}</div></div>)}
       {sending&&<div className="message-row assistant"><div className="bubble">{t('Думаю…')}</div></div>}</div>
       {voiceNote&&<div className="voice-note" role="status">{t(voiceNote)}</div>}
       <form className="composer" onSubmit={send}><button type="button" className={'ic ghost '+(listening?'recording':'')} aria-label={listening?t('Зупинити запис'):t('Голосове введення')} aria-pressed={listening} onClick={listen}><Mic size={19}/></button><input aria-label={t('Повідомлення')} placeholder={t('Напиши щось…')} enterKeyHint="send" maxLength={800} value={draftText} disabled={endingCall} onChange={e=>typeDuringCall(e.target.value)}/><button type="submit" className="ic send" aria-label={t('Надіслати')} disabled={endingCall||!draftText.trim()||sending||memoryBusy}><ArrowUp size={20}/></button></form></>}
    {panel==='settings'&&<form className="settings-form" onSubmit={saveSettings}>
      <fieldset className="appearance"><legend>{t('Вигляд і доступність')}</legend>
        <LanguagePicker value={prefs.language} change={v=>updatePrefs('language',v)} t={t}/>
        <label>{t('Розмір тексту')}<select value={prefs.fontSize} onChange={e=>updatePrefs('fontSize',e.target.value)}>
          {fontSizes.map((size,i)=><option key={size} value={size}>{t(['Звичайний','Великий','Найбільший'][i])}</option>)}
        </select></label>
        <label className="checkbox"><input type="checkbox" checked={prefs.contrast} onChange={e=>updatePrefs('contrast',e.target.checked)}/> {t('Високий контраст')}</label>
      </fieldset>
      <label>{t('Країна для кризової допомоги')}<select value={prefs.region} aria-describedby="region-note" onChange={e=>updatePrefs('region',e.target.value)}>
        <option value="auto">{t('Авто · регіон пристрою')}</option><option value="PL">{t('Польща')}</option><option value="UA">{t('Україна')}</option><option value="GB">{t('Велика Британія')}</option><option value="other">{t('Інша країна')}</option>
      </select></label>
      <p id="region-note" className="settings-note">{t('Вибери країну, у якій ти зараз перебуваєш. Мова інтерфейсу її не змінює.')}</p>
      <label>{t('Адреса сервера')}<input name="url" type="url" inputMode="url" autoCapitalize="none" placeholder="https://…trycloudflare.com" defaultValue={config.url}/></label>
      <label>{t('Токен доступу')}<input type="password" name="token" autoComplete="off" placeholder={t('Із .env твого сервера')} defaultValue={config.token}/></label>
      <label className="checkbox"><input type="checkbox" name="voice" defaultChecked={config.voice}/> {t(nativeSound?'Автоматично озвучувати відповіді':'Озвучувати відповіді та звуки оточення')}</label>
      <label>{t('Мова мікрофона')}<select name="voiceLanguage" defaultValue={voiceLanguage}><option value="auto">{t('Авто · мова розмови')}</option><option value="uk">{t('Українська')}</option><option value="pl">Polski</option><option value="en">English</option></select></label>
      <p className="settings-note">{t('Якщо сервер недоступний, гра відповідає локально. Підключений сервер отримує повідомлення і зберігає короткі факти; локальні демо-нотатки на сервер не надсилаються. Поточні дані профілю можуть лишатися на пристрої для демо-режиму.')} {isAndroidApp()?t('Для голосового введення застосунок користується службою розпізнавання Android, якщо вона доступна.'):t('Голосове введення залежить від браузера й може використовувати його сервіс розпізнавання.')}</p>
      <button type="submit" className="primary" disabled={sending||memoryBusy}>{t('Зберегти')} <Check size={18}/></button>
      <div className="settings-actions"><button type="button" className="plain" onClick={()=>{setDraft(who);setStep(0);setView('create');closePanel()}}>{t('Змінити персонажа')}</button></div>
      <button type="button" className="plain" onClick={()=>{tutorialReturn.current=true;setTutorialStep(0);setPanel('tutorial')}}>{t('Переглянути навчання')}</button>
      <details className="activity-journal persona-bio">
        <summary>{t('Про компаньйона')}</summary>
        <p className="settings-note">{persona.bio}</p>
        <dl className="persona-details">
          <dt>{t('Захоплення')}</dt><dd>{Array.isArray(persona.interests)?persona.interests.join(', '):persona.interests}</dd>
          <dt>{t('Улюблений фільм')}</dt><dd>{persona.film}</dd>
          <dt>{t('Улюблена страва')}</dt><dd>{persona.meal}</dd>
        </dl>
      </details>
      <ActivityJournal entries={journal} activities={activities} onClear={clearJournal} t={t} lang={ui}/>
      <ReminderSettings t={t}/>
      <MemorySettings t={t} memory={memory} remoteFacts={remoteFacts} remoteStatus={t(remoteStatus)} onRemove={removeFact} onClear={resetMemory} busy={memoryBusy||sending}/>
      <a className="settings-note" href="./privacy.html">{t('Політика конфіденційності')}</a>
      {modeNote&&<div role="status" className="settings-note">{t(modeNote)}</div>}
    </form>}
  </section>}
 </main>;
}
function Swatches({label,values,names,active,choose}){return <div className="field swatch-field"><span className="small-label">{label}</span><div className="swatches">{values.map((v,i)=><button type="button" key={v} title={names[i]} aria-label={label+': '+names[i]} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''} style={{'--swatch':v}}>{active===v?<Check size={14}/>:null}</button>)}</div></div>}
function Choices({label,values,names,compactNames,active,choose,garment}){return <div className={garment?"field choice-field garment-choices":"field choice-field"}><span className="small-label">{label}</span><div className="chips">{values.map((v,i)=><button type="button" key={v} aria-label={compactNames?names[i]:undefined} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''}>{compactNames?.[i]??names[i]}</button>)}</div></div>}
function Tutorial({index,step,finish,t,dialog}){
 const [Icon,title,body]=tutorial[index];
 return <section ref={dialog} className="sheet tutorial" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
   <div className="sheet-handle" aria-hidden="true"/>
   <div className="tutorial-content">
     <p className="eyebrow">{t('ШВИДКИЙ СТАРТ')} · {t('Крок {current} з {total}',{current:index+1,total:tutorial.length})}</p>
     <div className="tutorial-icon"><Icon size={28} aria-hidden="true"/></div>
     <h2 tabIndex={-1} data-dialog-focus id="tutorial-title">{t(title)}</h2>
     <p>{t(body)}</p>
     <button className="primary" type="button" onClick={()=>index===tutorial.length-1?finish():step(index+1)}>
       {t(index===tutorial.length-1?'Готово':'Далі')} <ArrowRight size={18} aria-hidden="true"/>
     </button>
     <div className="tutorial-actions">
       {index>0&&<button type="button" className="plain" onClick={()=>step(index-1)}>{t('Назад')}</button>}
       <button type="button" className="plain" onClick={finish}>{t('Пропустити')}</button>
     </div>
   </div>
 </section>;
}
class SceneGuard extends React.Component{state={failed:false};static getDerivedStateFromError(){return {failed:true}};render(){return this.state.failed?<main className="app"><p>{translate(uiLanguage(stored('preferences',defaultPreferences).language,deviceLocales()),'Не вдалося відкрити 3D. Онови сторінку або спробуй Safari з підтримкою WebGL.')}</p></main>:this.props.children}}
createRoot(document.getElementById('root')).render(<SceneGuard><App/></SceneGuard>);
