import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,ChevronRight,Clapperboard,CookingPot,Dices,Heart,House,MessageCircle,Mic,Palette,CupSoda,Settings2,Sparkles,Volume2,VolumeX,X} from 'lucide-react';
import Room from './Room.jsx';
import {activities,initialAvatar,isCrisis,crisisReply,updateMemory,localReply} from './content.js';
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
const speech=()=>window.speechSynthesis;
function Mark(){return <span className="mark" aria-hidden="true"><span/><i/></span>}
function App(){
 const [accepted,setAccepted]=useState(()=>stored('age',false)),[avatar,setAvatar]=useState(()=>normalizeAvatar(stored('avatar',null))),[draft,setDraft]=useState(()=>normalizeAvatar(stored('avatar',null))||initialAvatar);
 const [view,setView]=useState(()=>stored('avatar',null)?'room':'create'),[activity,setActivity]=useState('room'),[acted,setActed]=useState(null),[panel,setPanel]=useState(null),[step,setStep]=useState(0);
 const [memory,setMemory]=useState(()=>stored('memory',{name:'',facts:[]})),[messages,setMessages]=useState(()=>stored('messages',[])),[draftText,setDraftText]=useState(''),[sending,setSending]=useState(false);
 const [config,setConfig]=useState(()=>({...stored('server',{url:'',voice:false}),token:''})),[serverMode,setServerMode]=useState('demo'),[modeNote,setModeNote]=useState('');
 const [speaking,setSpeaking]=useState(false),[listening,setListening]=useState(false),[voiceNote,setVoiceNote]=useState('');
 const chatBottom=useRef(null),rec=useRef(null),speakTimer=useRef(0),lastFocus=useRef(null);
 const a=activities.find(x=>x.id===activity), who=view==='create'?draft:(avatar||draft);
 useEffect(()=>{if(panel==='chat')chatBottom.current?.scrollIntoView({block:'end'})},[panel,messages,sending]);
 useEffect(()=>{function esc(e){if(e.key==='Escape')setPanel(null)} window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[]);
 useEffect(()=>{if(!config.url){setServerMode('demo');return}const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),3500);setServerMode('demo');try{
   fetch(endpoint(config.url,'/api/health'),{signal:abort.signal,headers:config.token?{Authorization:'Bearer '+config.token}:{}}).then(r=>{if(r.ok)setServerMode('live')}).catch(()=>{}).finally(()=>clearTimeout(timeout))
 }catch{clearTimeout(timeout)}return()=>{abort.abort();clearTimeout(timeout)}},[config.url,config.token]);
 function edit(k,v){setDraft(d=>({...d,[k]:v}))}
 function chooseGender(g){setDraft(d=>({...d,gender:g,name:!d.name||['Міра','Лев'].includes(d.name)?(g==='female'?'Міра':'Лев'):d.name}))}
 function saveAvatar(){const next={...draft,name:draft.name.trim()||'Мій компаньйон'};put('avatar',next);setAvatar(next);setView('room');setActivity('room')}
 function animate(line,force=false){clearTimeout(speakTimer.current);setSpeaking(true);speakTimer.current=setTimeout(()=>setSpeaking(false),Math.min(4500,Math.max(1000,line.length*35)));if(!(config.voice||force)||!speech()||!window.SpeechSynthesisUtterance)return;
  speech().cancel();const u=new SpeechSynthesisUtterance(line);u.lang='uk-UA';u.rate=.9;
  const voices=speech().getVoices();const ua=voices.find(x=>x.lang.toLowerCase().startsWith('uk'));if(ua)u.voice=ua;
  u.onstart=()=>{clearTimeout(speakTimer.current);setSpeaking(true);speakTimer.current=setTimeout(()=>setSpeaking(false),20000)};
  u.onend=u.onerror=()=>{clearTimeout(speakTimer.current);setSpeaking(false)};speech().speak(u);
 }
 function chooseActivity(item){setActed(null);setActivity(item.id);setPanel(null);animate(item.say)}
 function openPanel(id,e){lastFocus.current=e?.currentTarget||null;setPanel(id)}
 function closePanel(){setPanel(null);setTimeout(()=>lastFocus.current?.focus(),20)}
 function endpoint(raw,path){
   const u=new URL(String(raw).trim());
   if(u.username||u.password||u.search||u.hash)throw Error('Введи тільки базову адресу сервера.');
   if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&location.protocol!=='https:'))throw Error('Для телефона потрібна HTTPS-адреса тунелю.');
   return u.origin+u.pathname.replace(/\/+$/,'')+path;
 }
 function saveSettings(e){e.preventDefault();const fd=new FormData(e.currentTarget);const url=String(fd.get('url')||'').trim();try{if(url)endpoint(url,'/api/health')}catch(err){setModeNote(err.message);return}
 const next={url,token:String(fd.get('token')||'').trim(),voice:fd.get('voice')==='on'};setConfig(next);put('server',{url:next.url,voice:next.voice});setModeNote('Налаштування збережено.');}
 async function send(e){e.preventDefault();const t=draftText.trim().slice(0,800);if(!t||sending)return;
   setDraftText('');setVoiceNote('');setSending(true);const user={role:'user',text:t};const history=messages.filter(x=>!x.crisis&&!isCrisis(x.text)).slice(-10);const first=[...messages,user].slice(-36);setMessages(first);
   const privateSafety=isCrisis(t);let safety=privateSafety;const next=privateSafety?memory:updateMemory(memory,t);if(!privateSafety){setMemory(next);put('memory',next)}
   let reply=privateSafety?crisisReply:null;
   if(!reply&&config.url){
     const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),12000);
     try{const r=await fetch(endpoint(config.url,'/api/chat'),{signal:abort.signal,method:'POST',headers:{'Content-Type':'application/json',...(config.token?{Authorization:'Bearer '+config.token}:{})},body:JSON.stringify({message:t,companion:{name:who.name,gender:who.gender},memory:next,activity,history:history.map(x=>({role:x.role,content:x.text}))})});if(!r.ok)throw Error('no reply');const data=await r.json();if(typeof data.reply!=='string'||!data.reply.trim())throw Error('empty reply');safety=!!data.crisis;reply=safety?crisisReply:data.reply.slice(0,1600);setServerMode('live')}catch{setServerMode('demo')}finally{clearTimeout(timeout)}
   }
   reply ||= localReply(t,memory,next,activity,Math.floor(history.length/2));
   const all=[...first,{role:'assistant',text:reply,crisis:safety}].slice(-36);setMessages(all);put('messages',all.filter((m,i)=>!m.crisis&&!(m.role==='user'&&all[i+1]?.crisis)));setSending(false);animate(reply);
 }
 function listen(){if(listening){rec.current?.stop();setListening(false);return}
 const L=window.SpeechRecognition||window.webkitSpeechRecognition;if(!L){setVoiceNote('На цьому браузері голосове введення недоступне. Можна надрукувати повідомлення.');return}
 try{const r=new L();rec.current=r;r.lang='uk-UA';r.interimResults=false;r.maxAlternatives=1;r.onresult=e=>setDraftText(d=>[d,e.results[0][0].transcript].filter(Boolean).join(' ').slice(0,800));r.onend=()=>setListening(false);r.onerror=()=>{setListening(false);setVoiceNote('Не вдалося записати голос. Перевір дозвіл на мікрофон або введи текст.')};r.start();setListening(true);setVoiceNote('Слухаю… Голос не надсилається автоматично.')}catch{setVoiceNote('Не вдалося запустити мікрофон.')}
 }
 function resetMemory(){setMemory({name:'',facts:[]});setMessages([]);put('memory',{name:'',facts:[]});put('messages',[]);setModeNote('Історію і пам’ять очищено.')}
 if(!accepted)return <main className="app gate"><header className="top"><div className="brand"><Mark/><span>тихо вдома<small>ІНТЕРАКТИВНА 3D-КІМНАТА</small></span></div></header><div className="gate-art" aria-hidden="true"><i/><b/><span>☾</span></div><div className="gate-body"><div className="eyebrow"><span className="tag">18+</span> ПЕРЕД ТИМ ЯК УВІЙТИ</div><h1>Тихий вечір<br/>починається тут.</h1><p>Затишна кімната і віртуальний компаньйон. Демо для повнолітніх, без сексуальних сцен. Не замінює живого спілкування чи професійної допомоги.</p><button className="primary" onClick={()=>{put('age',true);setAccepted(true)}}>Мені є 18 <ArrowRight size={19}/></button><button className="plain" onClick={()=>setModeNote('Гру можна відкрити, лише якщо тобі є 18 років.')}>Мені немає 18</button>{modeNote&&<p role="status">{modeNote}</p>}</div></main>;
 const make=view==='create';
 return <main className={'app '+(make?'creator':'home')+(panel?' has-panel':'')}>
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
     <div className="room-title"><div><div className="eyebrow"><span className="dot"/> {a?'РАЗОМ · '+a.n+'/05':'ХВИЛИНА ДЛЯ СЕБЕ'}</div><h1>{a?a.title:who.name+' вдома'}</h1></div><button className="ic ghost" aria-label={config.voice?'Вимкнути озвучку':'Увімкнути озвучку'} onClick={()=>{const next={...config,voice:!config.voice};setConfig(next);put('server',{url:next.url,voice:next.voice});if(!next.voice)speech()?.cancel();else animate(a?.say||'Привіт! Добре, що ти тут.',true)}}>{config.voice?<Volume2 size={20}/>:<VolumeX size={20}/>}</button></div>
     <p className="room-copy">{a?<><span className="quote">“</span>{acted===a.id?a.answer:a.say}</>:'Тут можна поговорити, провести вечір разом або просто відпочити.'}</p>
     {a&&acted!==a.id?<button className="primary" onClick={()=>{setActed(a.id);animate(a.answer)}}><span><Sparkles size={18}/> {a.cta}</span><ArrowRight size={19}/></button>:<button className="primary" onClick={e=>openPanel('chat',e)}><span><MessageCircle size={18}/> Поговорити</span><ArrowUp size={19}/></button>}
   </section>
   <nav className="dock" aria-label="Навігація гри"><button className={!panel&&!a?'on':''} onClick={()=>{setActivity('room');setPanel(null)}}><House/><span>Дім</span></button><button className={panel==='activities'||a?'on':''} onClick={e=>openPanel('activities',e)}><Sparkles/><span>Разом</span></button><button className={panel==='chat'?'on':''} onClick={e=>openPanel('chat',e)}><MessageCircle/><span>Чат</span></button></nav>
  </>}
  {panel&&!make&&<div className="veil" onClick={closePanel}/>}
  {panel&&!make&&<section className={'sheet '+panel} role="dialog" aria-modal="true" aria-label={{chat:'Чат',activities:'Заняття',settings:'Налаштування'}[panel]}>
    <div className="sheet-handle" aria-hidden="true"/><div className="sheet-head"><div className="sheet-heading"><span className="eyebrow"><span className="dot"/> {panel==='activities'?'П’ЯТЬ СПІЛЬНИХ ЗАНЯТЬ':panel==='settings'?'ТВІЙ ПРОСТІР':serverMode==='live'?'СЕРВЕР ПІДКЛЮЧЕНО':'ДЕМО · ВІДПОВІДІ БЕЗ СЕРВЕРА'}</span><h2>{panel==='chat'?who.name:panel==='activities'?'Що зробимо разом?':'Налаштування'}</h2></div><button className="ic ghost" aria-label="Закрити" onClick={closePanel}><X size={20}/></button></div>
    {panel==='activities'&&<div className="activity-list">{activities.map((x,i)=>{const Icon=icons[i];return <button key={x.id} onClick={()=>chooseActivity(x)}><span className={'act-icon act-'+x.id}><Icon size={20}/></span><span className="act-text"><strong>{x.title}</strong><small>{x.desc}</small></span><ChevronRight size={16}/></button>})}</div>}
    {panel==='chat'&&<><div className="chat-log" role="log" aria-live="polite">
       <div className="chat-meta">СЬОГОДНІ · ТИХО ВДОМА</div>
       {(!messages.length? [{role:'assistant',text:a?.say||'Привіт! Добре, що ти тут. Як минув твій день?'}]:messages).map((m,i)=><div key={i} className={'message-row '+m.role}><div className={'bubble '+(m.crisis?'alert':'')}><div>{m.text}</div>{m.crisis&&<div className="help-links"><a href="tel:112"><strong>112</strong> Негайна небезпека</a><a href="tel:116123"><strong>116 123</strong> Підтримка в Польщі</a><a className="help-source" href="https://116sos.pl/" target="_blank" rel="noreferrer">Онлайн-чат 116sos.pl ↗</a></div>}{m.role==='assistant'&&!m.crisis&&<button className="speak" aria-label="Озвучити відповідь" onClick={()=>animate(m.text,true)}><Volume2 size={14}/></button>}</div></div>)}
       {sending&&<div className="message-row assistant"><div className="bubble">Думаю…</div></div>}<div ref={chatBottom}/></div>
       {voiceNote&&<div className="voice-note" role="status">{voiceNote}</div>}
       <form className="composer" onSubmit={send}><button type="button" className={'ic ghost '+(listening?'recording':'')} aria-label={listening?'Зупинити запис':'Голосове введення'} onClick={listen}><Mic size={19}/></button><input aria-label="Повідомлення" placeholder="Напиши щось…" maxLength={800} value={draftText} onChange={e=>setDraftText(e.target.value)}/><button type="submit" className="ic send" aria-label="Надіслати" disabled={!draftText.trim()||sending}><ArrowUp size={20}/></button></form></>}
    {panel==='settings'&&<form className="settings-form" onSubmit={saveSettings}>
      <label>Адреса сервера<input name="url" type="url" inputMode="url" autoCapitalize="none" placeholder="https://…trycloudflare.com" defaultValue={config.url}/></label>
      <label>Токен доступу<input type="password" name="token" autoComplete="off" placeholder="Із .env твого сервера" defaultValue={config.token}/></label>
      <label className="checkbox"><input type="checkbox" name="voice" defaultChecked={config.voice}/> Автоматично озвучувати відповіді</label>
      <p className="settings-note">Якщо сервер недоступний, гра відповідає локально. Якщо підключити сервер, він отримуватиме твої повідомлення та нотатки пам’яті. Голосове введення залежить від браузера.</p>
      <button type="submit" className="primary">Зберегти <Check size={18}/></button>
      <div className="settings-actions"><button type="button" className="plain" onClick={()=>{setDraft(who);setStep(0);setView('create');closePanel()}}>Змінити персонажа</button><button type="button" className="plain" onClick={resetMemory}>Очистити пам’ять</button></div>
      {modeNote&&<div role="status" className="settings-note">{modeNote}</div>}
    </form>}
  </section>}
 </main>;
}
function Swatches({label,values,names,active,choose}){return <div className="field swatch-field"><span className="small-label">{label}</span><div className="swatches">{values.map((v,i)=><button type="button" key={v} title={names[i]} aria-label={label+': '+names[i]} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''} style={{'--swatch':v}}>{active===v?<Check size={14}/>:null}</button>)}</div></div>}
function Choices({label,values,names,active,choose}){return <div className="field choice-field"><span className="small-label">{label}</span><div className="chips">{values.map((v,i)=><button type="button" key={v} aria-pressed={active===v} onClick={()=>choose(v)} className={active===v?'on':''}>{names[i]}</button>)}</div></div>}
class SceneGuard extends React.Component{state={failed:false};static getDerivedStateFromError(){return {failed:true}};render(){return this.state.failed?<main className="app"><p>Не вдалося відкрити 3D. Онови сторінку або спробуй Safari з підтримкою WebGL.</p></main>:this.props.children}}
createRoot(document.getElementById('root')).render(<SceneGuard><App/></SceneGuard>);
if(import.meta.env.PROD&&'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
