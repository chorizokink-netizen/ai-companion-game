import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,ChevronRight,Clapperboard,CookingPot,Dices,Heart,House,MessageCircle,Mic,Palette,CupSoda,Settings2,Sparkles,Volume2,VolumeX,X} from 'lucide-react';
import Room from './Room.jsx';
import { createAmbience } from './ambience.js';
import { registerPwa } from './pwa.js';
import {activities,initialAvatar} from './content.js';
import {crisisMessage,defaultMemory,demoReply,helpLabels,language,safetyFor} from './ai/companion.js';
import {endpoint,serverRequest} from './ai/server.js';
import {speakLine,startRecognition,stopSpeech,unlockSpeech} from './ai/voice.js';
import {backDestination,isAndroidApp,isTextEditor,listenForAndroidBack,nativePlugin,trackAndroidViewport} from './ai/platform.js';
import MemorySettings from './ai/MemorySettings.jsx';
import './style.css';

const icons=[Clapperboard,CookingPot,Palette,Dices,CupSoda];
const stored=(k,f)=>{try{return JSON.parse(localStorage.getItem('tykho:'+k))??f}catch{return f}};
const put=(k,v)=>{try{localStorage.setItem('tykho:'+k,JSON.stringify(v))}catch{}};
const colors={skin:['#edbe9f','#bd8366','#9a614a','#663c32'],hairColor:['#422921','#211d21','#ad6c4a','#d2a775'],clothes:['#b16d53','#8d9474','#596786','#cfad7a']};
const hairOptions=['crop','sweep','bob','tied'], outfitOptions=['home','sweater','formal','sport'];
const hairLabels=['Коротка','Набік','Каре','Зібрана'], outfitLabels=['Домашнє','Светр','Класичне','Спортивне'];
function normalizeAvatar(raw){
 if(!raw||typeof raw!=='object')return null;
 const next={...initialAvatar,...raw};
 const hair={wave:'sweep',bun:'tied',long:'bob'}[next.hair]??next.hair;
 const outfit={knit:'sweater',shirt:'formal',hoodie:'sport',overalls:'home'}[next.outfit]??next.outfit;
 return {...next,gender:next.gender==='male'?'male':'female',hair:hairOptions.includes(hair)?hair:initialAvatar.hair,outfit:outfitOptions.includes(outfit)?outfit:initialAvatar.outfit};
}
const skinNames=['Світла','Тепла','Мідна','Темна'],hairNames=['Каштанове','Темне','Мідне','Золотисте'],clothesNames=['Теракота','Шавлія','Синій','Медовий'];
function Mark(){return <span className="mark" aria-hidden="true"><span/><i/></span>}
function UpdateNotice() {
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
   if(window.Capacitor?.isNativePlatform?.())return;
   let timer;
   const remove=registerPwa(()=>{
     setVisible(true);
     clearTimeout(timer);
     timer=setTimeout(()=>setVisible(false),3500);
   });
   return ()=>{clearTimeout(timer);remove();};
 },[]);
 return <div aria-live="polite" aria-atomic="true">{visible&&<div className="pwa-toast" data-update-notice><Check size={16} aria-hidden="true"/> Оновлено</div>}</div>;
}
function App(){
 const [ageDenied,setAgeDenied]=useState(()=>stored('ageDenied',false)===true),[accepted,setAccepted]=useState(()=>stored('age',false)===true&&stored('ageDenied',false)!==true),[avatar,setAvatar]=useState(()=>normalizeAvatar(stored('avatar',null))),[draft,setDraft]=useState(()=>normalizeAvatar(stored('avatar',null))||initialAvatar);
 const [view,setView]=useState(()=>stored('avatar',null)?'room':'create'),[activity,setActivity]=useState('room'),[acted,setActed]=useState(null),[panel,setPanel]=useState(null),[step,setStep]=useState(0);
 const [memory,setMemory]=useState(()=>stored('memory',defaultMemory())),[messages,setMessages]=useState(()=>stored('messages',[]).filter(m=>typeof m?.text==='string'&&!m.private&&!m.crisis&&!safetyFor(m.text,m.lang||language(m.text)))),[draftText,setDraftText]=useState(''),[sending,setSending]=useState(false);
 const [config,setConfig]=useState(()=>({...stored('server',{url:'',voice:false}),token:''})),[serverMode,setServerMode]=useState('demo'),[modeNote,setModeNote]=useState('');
 const [remoteFacts,setRemoteFacts]=useState([]),[remoteStatus,setRemoteStatus]=useState(''),[memoryBusy,setMemoryBusy]=useState(false),[memoryRevision,setMemoryRevision]=useState(0);
 const [voiceLanguage,setVoiceLanguage]=useState(()=>stored('voiceLanguage','auto')),[lastLanguage,setLastLanguage]=useState(()=>stored('lastLanguage','uk'));
 const [speaking,setSpeaking]=useState(false),[listening,setListening]=useState(false),[voiceNote,setVoiceNote]=useState('');
 const ambience=useRef(null);
 const chatLog=useRef(null),backState=useRef(null),rec=useRef(null),recognitionVersion=useRef(0),speakTimer=useRef(0),speechVersion=useRef(0),lastFocus=useRef(null),liveHistory=useRef([]),requesting=useRef(false);
 const a=activities.find(x=>x.id===activity), who=view==='create'?draft:(avatar||draft);
 const nativeSound=window.Capacitor?.isNativePlatform?.();
 backState.current={panel,view,step,avatar,activity};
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
 useEffect(()=>trackAndroidViewport(),[]);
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
   window.addEventListener('keydown',esc);
   return()=>window.removeEventListener('keydown',esc);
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
     if(e.key!=='tykho:memoryRevision')return;
     liveHistory.current=[];setMessages([]);setMemory(stored('memory',defaultMemory()));setMemoryRevision(x=>x+1);
   }
   window.addEventListener('storage',changed);
   return()=>window.removeEventListener('storage',changed);
 },[]);
 useEffect(()=>{if(panel!=='chat'&&rec.current)abortRecording()},[panel]);
 useEffect(()=>()=>{clearTimeout(speakTimer.current);recognitionVersion.current++;rec.current?.abort();stopSpeech()},[]);
 function edit(k,v){setDraft(d=>({...d,[k]:v}))}
 function chooseGender(g){setDraft(d=>({...d,gender:g,name:!d.name||['Міра','Лев'].includes(d.name)?(g==='female'?'Міра':'Лев'):d.name}))}
 function saveAvatar(){const next={...draft,name:draft.name.trim()||'Мій компаньйон'};put('avatar',next);setAvatar(next);setView('room');setActivity('room')}
 function animate(line,force=false,lang=language(line,lastLanguage)){
   const version=++speechVersion.current;
   const finish=()=>{if(version!==speechVersion.current)return;clearTimeout(speakTimer.current);setSpeaking(false)};
   clearTimeout(speakTimer.current);setSpeaking(true);
   speakTimer.current=setTimeout(finish,Math.min(4500,Math.max(1000,line.length*35)));
   if(!(config.voice||force))return;
   const supported=speakLine(line,lang,{onStart:()=>{if(version!==speechVersion.current)return;clearTimeout(speakTimer.current);setSpeaking(true);speakTimer.current=setTimeout(finish,20000)},onEnd:finish,onError:()=>{if(version===speechVersion.current&&backState.current.panel==='chat')setVoiceNote('Не вдалося озвучити відповідь. Перевір голоси й гучність на пристрої.')}});
   if(!supported&&force)setVoiceNote('Озвучення недоступне на цьому пристрої.');
 }
 function chooseActivity(item){setActed(null);setActivity(item.id);setPanel(null);animate(item.say)}
 function openPanel(id,e){lastFocus.current=e?.currentTarget||null;setPanel(id)}
 function closePanel(){
   if(isTextEditor(document.activeElement))document.activeElement.blur();
   setPanel(null);
   setTimeout(()=>lastFocus.current?.focus({preventScroll:true}),20);
 }
 function saveSettings(e){
   e.preventDefault();const fd=new FormData(e.currentTarget);const url=String(fd.get('url')||'').trim();
   try{if(url)endpoint(url,'/api/health')}catch(err){setModeNote(err.message);return}
   const next={url,token:String(fd.get('token')||'').trim(),voice:fd.get('voice')==='on'};
   if(next.voice&&!config.voice){unlockSpeech();roomAudio(true);}else if(!next.voice)roomAudio(false);
   const lang=String(fd.get('voiceLanguage')||'auto');
   setVoiceLanguage(lang);put('voiceLanguage',lang);
   setConfig(next);put('server',{url:next.url,voice:next.voice});setModeNote('Налаштування збережено.');
 }
 async function send(e){
   e.preventDefault();const text=draftText.trim().slice(0,800);
   if(!text||requesting.current||memoryBusy)return;
   if(rec.current)abortRecording();
   requesting.current=true;setSending(true);setDraftText('');setVoiceNote('');
   if(config.voice)unlockSpeech();
   const lang=language(text,lastLanguage),phase=acted===activity?'engaged':'intro';
   setLastLanguage(lang);put('lastLanguage',lang);
   const user={role:'user',text,lang};
   const first=[...messages,user].slice(-36);setMessages(first);
   const localSafety=safetyFor(text,lang);
   let reply=localSafety?.reply, resultLanguage=lang, blocked=localSafety?.type, received=false;
   try{
     if(!reply&&config.url){
       try{
         const data=await serverRequest(config,'/api/chat',{method:'POST',timeout:45000,body:{
           message:text,companion:{name:who.name,gender:who.gender},activity,phase,language:lang,
           history:liveHistory.current.slice(-8),adultConfirmed:accepted===true
         }});
         if(typeof data?.reply!=='string'||!data.reply.trim())throw new Error('Empty reply');
         received=true;
         resultLanguage=['uk','pl','en'].includes(data.language)?data.language:lang;
         blocked=data.crisis?'crisis':data.blocked;
         reply=blocked==='crisis'?crisisMessage(resultLanguage):data.reply.slice(0,1600);
         setServerMode(data.mode==='demo'?'demo':'live');
       }catch{setServerMode('demo')}
     }
     if(!reply){
       const demo=demoReply(text,memory,activity,phase,Math.floor(messages.length/2),lang);
       reply=demo.reply;setMemory(demo.memory);put('memory',demo.memory);
     }
     const assistant={role:'assistant',text:reply,lang:resultLanguage,crisis:blocked==='crisis',private:!!blocked};
     const transcript=[...first.slice(0,-1),{...user,private:!!blocked},assistant].slice(-36);
     setMessages(transcript);
     put('messages',transcript.filter(m=>!m.private&&!m.crisis));
     if(received&&!blocked)liveHistory.current=[...liveHistory.current,{role:'user',content:text},{role:'assistant',content:reply}].slice(-8);
     if(blocked==='underage'){put('age',false);put('ageDenied',true);setAgeDenied(true);setAccepted(false);setModeNote(reply);return}
     animate(reply,false,resultLanguage);
   }finally{requesting.current=false;setSending(false)}
 }
 function abortRecording(){
   recognitionVersion.current++;
   try{rec.current?.abort()}catch{}
   rec.current=null;setListening(false);
   setVoiceNote(old=>/^(Готую|Слухаю)/.test(old)?'':old);
 }
 function listen(){
   if(rec.current){try{rec.current.stop()}catch{abortRecording()}return}
   const version=++recognitionVersion.current;
   const current=()=>version===recognitionVersion.current;
   const native=isAndroidApp();
   if(native&&isTextEditor(document.activeElement))document.activeElement.blur();
   stopSpeech();
   setVoiceNote('Готую мікрофон…');
   let ended=false;
   try{
     const r=startRecognition(voiceLanguage==='auto'?lastLanguage:voiceLanguage,{
       onStart:()=>{if(current())setVoiceNote('Слухаю… Голос не надсилається автоматично.')},
       onText:text=>{if(current())setDraftText(d=>[d,text].filter(Boolean).join(' ').slice(0,800))},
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
 async function removeFact(scope,id){
   if(requesting.current||memoryBusy)return;
   if(scope==='local'){
     const next=id==='name'?{...memory,name:''}:{...memory,facts:memory.facts.filter((_,index)=>String(index)!==String(id))};
     setMemory(next);put('memory',next);forgetHistory();setModeNote('Локальний факт видалено.');return;
   }
   setMemoryBusy(true);
   try{await serverRequest(config,'/api/memory/'+encodeURIComponent(id),{method:'DELETE'});setRemoteFacts(old=>old.filter(f=>String(f.id)!==String(id)));forgetHistory();setModeNote('Факт видалено із сервера.')}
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
 if(!accepted)return <main className="app gate"><header className="top"><div className="brand"><Mark/><span>тихо вдома<small>ІНТЕРАКТИВНА 3D-КІМНАТА</small></span></div></header><div className="gate-art" aria-hidden="true"><i/><b/><span>☾</span></div><div className="gate-body"><div className="eyebrow"><span className="tag">18+</span> ПЕРЕД ТИМ ЯК УВІЙТИ</div><h1>Тихий вечір<br/>починається тут.</h1><p>Затишна кімната і віртуальний компаньйон. Демо для повнолітніх, без сексуальних сцен. Не замінює живого спілкування чи професійної допомоги.</p><button className="primary" disabled={ageDenied} onClick={()=>{put('age',true);setAccepted(true)}}>Мені є 18 <ArrowRight size={19}/></button><button className="plain" onClick={()=>setModeNote('Гру можна відкрити, лише якщо тобі є 18 років.')}>Мені немає 18</button>{(modeNote||ageDenied)&&<p role="status">{modeNote||'Гру можна відкрити, лише якщо тобі є 18 років.'}</p>}</div></main>;
 const make=view==='create';
 return <main className={'app '+(make?'creator':'home')+(panel?' has-panel':'')} onClickCapture={primeRoomAudio}>
  <header className="top"><div className="brand"><Mark/><span>тихо вдома<small>{make?'НАЛАШТУВАННЯ ПЕРСОНАЖА':'КОМПАНЬЙОН · 3D-ДЕМО'}</small></span></div>
    {!make?<button className="ic ghost" aria-label="Налаштування" onClick={e=>openPanel('settings',e)}><Settings2 size={20}/></button>:avatar?<button className="ic ghost" aria-label="Назад до кімнати" onClick={()=>setView('room')}><X size={20}/></button>:<span className="tag dim">18+</span>}
  </header>
  {make&&<section className="create-heading"><span className="eyebrow"><span className="dot"/> ПЕРШЕ ЗНАЙОМСТВО</span><h1>Твій компаньйон</h1></section>}
  <section className={'stage '+(make?'stage-preview':'stage-room')} aria-label={make?'3D-перегляд персонажа':'3D-кімната'}><Room avatar={who} activity={make?'room':activity} speaking={speaking} preview={make}/>
    {make?<div className="stage-label"><span className="live-dot"/> ПЕРЕГЛЯД У 3D</div>:<><div className="stage-label"><span className="live-dot"/>{a?a.sub.toUpperCase():'КІМНАТА · ВЕЧІР'}</div>{a?<button className="stage-home ic" onClick={()=>setActivity('room')} aria-label="Повернутися до кімнати"><ArrowLeft size={17}/></button>:null}</>}
  </section>
  {make?<section className="create-controls" aria-label="Зовнішність персонажа">
    <div className="tabs"><button className={step===0?'on':''} onClick={()=>setStep(0)}>01 · Персонаж</button><button className={step===1?'on':''} onClick={()=>setStep(1)}>02 · Стиль</button></div>
    {step===0?<><div className="duo"><label>Ім’я<input value={draft.name} onChange={e=>edit('name',e.target.value.slice(0,24))} placeholder="Ім’я персонажа"/></label><div><span className="small-label">Персонаж</span><div className="seg"><button className={draft.gender==='female'?'on':''} aria-pressed={draft.gender==='female'} onClick={()=>chooseGender('female')}>Жінка</button><button className={draft.gender==='male'?'on':''} aria-pressed={draft.gender==='male'} onClick={()=>chooseGender('male')}>Чоловік</button></div></div></div>
      <Swatches label="Колір шкіри" values={colors.skin} names={skinNames} active={draft.skin} choose={v=>edit('skin',v)}/><button className="primary" onClick={()=>setStep(1)}>Обрати стиль <ArrowRight size={18}/></button></>:<>
      <div className="style-rows"><Choices label="Зачіска" values={hairOptions} names={hairLabels} active={draft.hair} choose={v=>edit('hair',v)}/><Swatches label="Волосся" values={colors.hairColor} names={hairNames} active={draft.hairColor} choose={v=>edit('hairColor',v)}/><Choices label="Вбрання" values={outfitOptions} names={outfitLabels} active={draft.outfit} choose={v=>edit('outfit',v)}/><Swatches label="Колір одягу" values={colors.clothes} names={clothesNames} active={draft.clothes} choose={v=>edit('clothes',v)}/></div>
      <button className="primary" onClick={saveAvatar}>Увійти до кімнати <ArrowRight size={18}/></button></>}
  </section>:<>
   <section className="home-body">
     <div className="room-title"><div><div className="eyebrow"><span className="dot"/> {a?'РАЗОМ · '+a.n+'/05':'ХВИЛИНА ДЛЯ СЕБЕ'}</div><h1>{a?a.title:who.name+' вдома'}</h1></div><button className="ic ghost" data-sound-toggle aria-label={(config.voice?'Вимкнути ':'Увімкнути ')+(nativeSound?'озвучку':'звук')} aria-pressed={config.voice} onClick={()=>{const next={...config,voice:!config.voice};roomAudio(next.voice);setConfig(next);put('server',{url:next.url,voice:next.voice});if(!next.voice)stopSpeech();else animate(a?.say||'Привіт! Добре, що ти тут.',true)}}>{config.voice?<Volume2 size={20}/>:<VolumeX size={20}/>}</button></div>
     <p className="room-copy">{a?<><span className="quote">“</span>{acted===a.id?a.answer:a.say}</>:'Тут можна поговорити, провести вечір разом або просто відпочити.'}</p>
     {a&&acted!==a.id?<button className="primary" onClick={()=>{setActed(a.id);animate(a.answer)}}><span><Sparkles size={18}/> {a.cta}</span><ArrowRight size={19}/></button>:<button className="primary" onClick={e=>openPanel('chat',e)}><span><MessageCircle size={18}/> Поговорити</span><ArrowUp size={19}/></button>}
   </section>
   <nav className="dock" aria-label="Навігація гри"><button className={!panel&&!a?'on':''} onClick={()=>{setActivity('room');setPanel(null)}}><House/><span>Дім</span></button><button className={panel==='activities'||a?'on':''} onClick={e=>openPanel('activities',e)}><Sparkles/><span>Разом</span></button><button className={panel==='chat'?'on':''} onClick={e=>openPanel('chat',e)}><MessageCircle/><span>Чат</span></button></nav>
  </>}
  {panel&&!make&&<div className="veil" onClick={closePanel}/>}
  {panel&&!make&&<section className={'sheet '+panel} role="dialog" aria-modal="true" aria-label={{chat:'Чат',activities:'Заняття',settings:'Налаштування'}[panel]}>
    <div className="sheet-handle" aria-hidden="true"/><div className="sheet-head"><div className="sheet-heading"><span className="eyebrow"><span className="dot"/> {panel==='activities'?'П’ЯТЬ СПІЛЬНИХ ЗАНЯТЬ':panel==='settings'?'ТВІЙ ПРОСТІР':serverMode==='live'?'СЕРВЕР ПІДКЛЮЧЕНО':'ДЕМО · ГОТОВІ ВІДПОВІДІ'}</span><h2>{panel==='chat'?who.name:panel==='activities'?'Що зробимо разом?':'Налаштування'}</h2></div><button className="ic ghost" aria-label="Закрити" onClick={closePanel}><X size={20}/></button></div>
    {panel==='activities'&&<div className="activity-list">{activities.map((x,i)=>{const Icon=icons[i];return <button key={x.id} onClick={()=>chooseActivity(x)}><span className={'act-icon act-'+x.id}><Icon size={20}/></span><span className="act-text"><strong>{x.title}</strong><small>{x.desc}</small></span><ChevronRight size={16}/></button>})}</div>}
    {panel==='chat'&&<><div ref={chatLog} className="chat-log" role="log" aria-live="polite">
       <div className="chat-meta">СЬОГОДНІ · ТИХО ВДОМА</div>
       {(!messages.length? [{role:'assistant',text:a?.say||'Привіт! Добре, що ти тут. Як минув твій день?'}]:messages).map((m,i)=><div key={i} className={'message-row '+m.role}><div className={'bubble '+(m.crisis?'alert':'')}><div lang={m.lang}>{m.text}</div>{m.crisis&&<div className="help-links" lang={m.lang}><a href="tel:112"><strong>112</strong> {(helpLabels[m.lang]||helpLabels.uk)[0]}</a><a href="tel:116123"><strong>116 123</strong> {(helpLabels[m.lang]||helpLabels.uk)[1]}</a><a className="help-source" href="https://116sos.pl/" target="_blank" rel="noreferrer">{(helpLabels[m.lang]||helpLabels.uk)[2]}</a></div>}{m.role==='assistant'&&!m.crisis&&<button className="speak" aria-label="Озвучити відповідь" onClick={()=>animate(m.text,true,m.lang)}><Volume2 size={14}/></button>}</div></div>)}
       {sending&&<div className="message-row assistant"><div className="bubble">Думаю…</div></div>}</div>
       {voiceNote&&<div className="voice-note" role="status">{voiceNote}</div>}
       <form className="composer" onSubmit={send}><button type="button" className={'ic ghost '+(listening?'recording':'')} aria-label={listening?'Зупинити запис':'Голосове введення'} aria-pressed={listening} onClick={listen}><Mic size={19}/></button><input aria-label="Повідомлення" placeholder="Напиши щось…" enterKeyHint="send" maxLength={800} value={draftText} onChange={e=>setDraftText(e.target.value)}/><button type="submit" className="ic send" aria-label="Надіслати" disabled={!draftText.trim()||sending||memoryBusy}><ArrowUp size={20}/></button></form></>}
    {panel==='settings'&&<form className="settings-form" onSubmit={saveSettings}>
      <label>Адреса сервера<input name="url" type="url" inputMode="url" autoCapitalize="none" placeholder="https://…trycloudflare.com" defaultValue={config.url}/></label>
      <label>Токен доступу<input type="password" name="token" autoComplete="off" placeholder="Із .env твого сервера" defaultValue={config.token}/></label>
      <label className="checkbox"><input type="checkbox" name="voice" defaultChecked={config.voice}/> {nativeSound?'Автоматично озвучувати відповіді':'Озвучувати відповіді та звуки оточення'}</label>
      <label>Мова мікрофона<select name="voiceLanguage" defaultValue={voiceLanguage}><option value="auto">Авто · мова розмови</option><option value="uk">Українська</option><option value="pl">Polski</option><option value="en">English</option></select></label>
      <p className="settings-note">Якщо сервер недоступний, гра відповідає локально. Підключений сервер отримує повідомлення і зберігає короткі факти; локальні демо-нотатки на сервер не надсилаються. {isAndroidApp()?'Для голосового введення застосунок користується службою розпізнавання Android, якщо вона доступна.':'Голосове введення залежить від браузера й може використовувати його сервіс розпізнавання.'}</p>
      <button type="submit" className="primary" disabled={sending||memoryBusy}>Зберегти <Check size={18}/></button>
      <div className="settings-actions"><button type="button" className="plain" onClick={()=>{setDraft(who);setStep(0);setView('create');closePanel()}}>Змінити персонажа</button></div>
      <MemorySettings memory={memory} remoteFacts={remoteFacts} remoteStatus={remoteStatus} onRemove={removeFact} onClear={resetMemory} busy={memoryBusy||sending}/>
      {modeNote&&<div role="status" className="settings-note">{modeNote}</div>}
    </form>}
  </section>}
 </main>;
}
function Swatches({label,values,names,active,choose}){return <div className="field swatch-field"><span className="small-label">{label}</span><div className="swatches">{values.map((v,i)=><button type="button" key={v} title={names[i]} aria-label={label+': '+names[i]} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''} style={{'--swatch':v}}>{active===v?<Check size={14}/>:null}</button>)}</div></div>}
function Choices({label,values,names,active,choose}){return <div className="field choice-field"><span className="small-label">{label}</span><div className="chips">{values.map((v,i)=><button type="button" key={v} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''}>{names[i]}</button>)}</div></div>}
class SceneGuard extends React.Component{state={failed:false};static getDerivedStateFromError(){return {failed:true}};render(){return this.state.failed?<main className="app"><p>Не вдалося відкрити 3D. Онови сторінку або спробуй Safari з підтримкою WebGL.</p></main>:this.props.children}}
createRoot(document.getElementById('root')).render(<><SceneGuard><App/></SceneGuard><UpdateNotice/></>);
