import {CallPhotos,PhotoArchiveButton} from './CallPhotos.jsx';
import {callPhotoIntent,fetchCommonsPhoto,fetchLifePhoto,wantsPhotoHistory,loadPhoto,photoEligible,photoLine,PHOTO_PEEK_MS} from './call-photos.js';
import {REPLY_INHALE_MS} from './call-alive-details.js';
import {CALL_CONTEXT_MESSAGES} from '../shared/call-history.mjs';
import React,{Component,Suspense,memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {MessageCircle,Mic,MicOff,Phone,PhoneOff,PanelsTopLeft,Scissors,Send,Settings2,Shirt,UserRoundCog,Video,VideoOff,X} from 'lucide-react';
import {dialogueIntent} from '../server/dialogue-copy.mjs';
import {localNameSlot} from './ai/local-dialog.js';
import {createRichLocalDialogue,richRequestsQuiet} from './ai/rich-local-dialog.mjs';
import {createVoiceCall} from './ai/voice-call.js';
import {callAcknowledgments,createCallAcknowledgmentPicker} from './ai/call-acknowledgment.mjs';
import {playCallAcknowledgment,primeCallAcknowledgments,readyCallAcknowledgments} from './ai/call-acknowledgment-audio.js';
import {choosePiperStyle} from './ai/piper-style.mjs';
import {callBrainBackend,callBrainEnabled,callBrainStatus,generateCallBrain,subscribeCallBrain,warmCallBrain,CALL_BRAIN_DOWNLOAD_MB} from './ai/call-brain-local.js';
import {brainTurnMessages,callBrainTurnBudget,nextBrainHistory,readGeneratedCallLine,shouldGenerateCallBrain} from './ai/call-brain-dialog.mjs';
import {brainFactPrompt,brainMemoryPreference,brainMemorySlot,readBrainFacts,recallBrainFact,rememberBrainFacts} from './ai/call-brain-memory.mjs';
import {prefetchLocalGreeting,warmLocalPiper} from './ai/local-piper.js';
import {normalizePiperUkrainian} from './ai/piper-uk-text.mjs';
import {transcribeCallWav} from './ai/call-stt.js';
import {newCallId,finishCall,runCallTurn,unlockCallVoice,warmCall} from './ai/call-brain.js';
import {speakLine,stopSpeech} from './ai/voice.js';
import {callDuration,callFarewell,captionWindow,captionsOn,farewellTopic,isCallMuted,readCallOutput,saveCallOutput,wordOffsets} from './call-experience.js';
import {isNightCall,nightOpening,nightVoice,normalVoice} from './night-call.js';
import {crisisResources,defaultMemory,demoReply,language as messageLanguage,safetyFor,safetyRegion} from './ai/companion.js';
import {checkCallServer,normaliseCallUrl} from './ai/call-settings.js';
import {callTops,savedTop,saveTop,topGender,topLabels,validTop} from './call-top-options.js';
import {rocketboxTopAt, rocketboxTopKeys, rocketboxTopLabel, validRocketboxTop, saveRocketboxTop} from './rocketbox-wardrobe.js';
import {fallbackPortrait,portraitSource,posterBackdrop,wardrobePortrait} from './call-poster.js';
import {createCallOrbit} from './call-orbit.js';
import {createNeuralPackPlayer} from './ai/neural-pack-player.js';
import {loadBestNeuralManifest,neuralCacheRequested,neuralPortraitFor,pickNeuralClip,prefetchNeuralPack,saveNeuralCacheMode} from './ai/neural-pack-v1.js';
import {connectNeural,getNeuralPairing,keepNeuralPairing,neuralCrop,parseNeuralPairing} from './ai/neural-stream.js';
import {handheldRoom,handheldRoomLine,wantsRoomTour} from './call-handheld.js';
import {personaFor} from '../shared/persona.mjs';
import {browserCallFact,callReaction,nextSilencePrompt,readReaction,recallCallFact} from '../shared/call-life.mjs';
import {serverRequest} from './ai/server.js';
import {CallHairPicker,hairPickerCopy} from './CallHairPicker.jsx';
import {callRooms,savedCallRoom,saveCallRoom} from './call-backdrop.js';
import {callHairstyle,savedHair,saveHair} from './call-hair-catalog.js';
import './video-call.css';

const initialState={active:false,microphone:false,listening:false,speaking:false,recognition:'idle',error:null};
const greeting={uk:'Привіт! Як пройшов твій день?',pl:'Cześć! Jak minął ci dzień?',en:'Hi! How has your day been?'};
const hello={uk:'Привіт!',pl:'Cześć!',en:'Hello!'};
const localCopy={
 uk:['Адреса сервера','Токен доступу (за потреби)','Перевірити й зберегти','Сервер доступний','Демо: сервер не налаштовано. Відповіді локальні.','Демо: сервер недоступний. Відповіді локальні.','Демо: сервер підключений, але зараз відповідає без моделі.','Перевіряємо з’єднання…','Введи базову адресу HTTPS без логіна, параметрів чи фрагмента.','Подзвонити знову','Увімкнути звук','Сервер підключений. Токен не зберігається після перезавантаження.','Текст розмови надсилається на цю адресу; камера залишається на пристрої.'],
 pl:['Adres serwera','Token dostępu (opcjonalny)','Sprawdź i zapisz','Serwer dostępny','Demo: nie ustawiono serwera. Odpowiedzi są lokalne.','Demo: serwer niedostępny. Odpowiedzi są lokalne.','Demo: serwer jest połączony, lecz odpowiada bez modelu.','Sprawdzanie połączenia…','Podaj podstawowy adres HTTPS bez danych logowania, parametrów lub fragmentu.','Zadzwoń ponownie','Włącz dźwięk','Serwer połączony. Token nie jest zapisywany po odświeżeniu.','Tekst rozmowy jest wysyłany na ten adres; kamera działa lokalnie.'],
 en:['Server address','Access token (if required)','Test and save','Server reachable','Demo: no server configured. Replies are local.','Demo: the server is unavailable. Replies are local.','Demo: the connected server is replying without a model.','Checking connection…','Enter a base HTTPS address without credentials, parameters or a fragment.','Call again','Turn on sound','Server connected. The access token is not saved across reloads.','Conversation text goes to this address; the camera stays on this device.']
};
const CallScene=memo(({Room,...props})=><Room {...props}/>);
class SceneGuard extends Component{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?this.props.fallback:this.props.children}
}
function saveUrl(url){try{localStorage.setItem('tykho:call-server',JSON.stringify(url))}catch{}}
function readUrl(){
 try{return normaliseCallUrl(JSON.parse(localStorage.getItem('tykho:call-server'))??JSON.parse(localStorage.getItem('tykho:server'))?.url??'')}
 catch{return ''}
}
const localFactSlot='tykho:call-memory-fact';
const localPreference='tykho:call-memory-browser';
function loadLocalFact(){try{return JSON.parse(localStorage.getItem(localFactSlot))}catch{return null}}
function useLocalMemory(){try{return localStorage.getItem(localPreference)!=='off'}catch{return true}}
function useBrainMemory(){try{return localStorage.getItem(brainMemoryPreference)==='on'}catch{return false}}
function serverMemorySlot(url){return 'tykho:call-memory-server:'+url}
function rememberOnServer(url){try{return !!url&&localStorage.getItem(serverMemorySlot(url))==='on'}catch{return false}}
const memoryLabels={
 uk:['Запам’ятовувати короткі згадки у браузері','Запам’ятовувати на підключеному сервері','Стерти пам’ять браузера','Стерти всі збережені факти на цьому сервері','Пам’ять стерто','Не вдалося стерти пам’ять','Зберігаються окремі згадки, а не стенограма дзвінка.'],
 pl:['Zapamiętuj krótkie wzmianki w przeglądarce','Zapamiętuj na połączonym serwerze','Wyczyść pamięć przeglądarki','Usuń wszystkie zapamiętane fakty z tego serwera','Pamięć wyczyszczona','Nie udało się wyczyścić pamięci','Zapisywane są pojedyncze wzmianki, a nie zapis rozmowy.'],
 en:['Remember short details in this browser','Remember on the connected server','Clear browser memory','Delete all remembered facts on this server','Memory cleared','Could not clear memory','Only short details are saved, not the call transcript.'],
};
const noop=()=>{};
const brainLabels={
 uk:{title:'ШІ на пристрої',download:'Завантажити модель',loading:'Модель завантажується. Поки відповідає локальний діалог.',ready:'Модель готова. Текст не залишає пристрій.',error:'Модель поки недоступна. Локальний діалог працює.',idle:'Експериментальний режим. Модель працює без мережі після завантаження.'},
 en:{title:'On-device AI',download:'Download model',loading:'Downloading the model. Local dialogue still works.',ready:'Model ready. Conversation text stays on this device.',error:'The model is unavailable. Local dialogue still works.',idle:'One download, then the model works offline.'},
};
const speechNotice={
 uk:['Якщо розпізнавання Safari недоступне, після ввімкнення мікрофона короткі уривки голосу йдуть на твій сервер для розпізнавання.','Розпізнавання голосу на твоєму сервері'],
 pl:['Gdy rozpoznawanie Safari jest niedostępne, po włączeniu mikrofonu krótkie fragmenty głosu trafiają na Twój serwer w celu rozpoznania.','Rozpoznawanie mowy na Twoim serwerze'],
 en:['If Safari speech recognition is unavailable, enabling your mic sends short speech clips to your server for transcription.','Speech recognition on your server'],
};

const micCopy={
 uk:['Мікрофон для розмови','Safari попросить доступ до мікрофона, щоб розпізнавати твої репліки. Гра не зберігає аудіо.','Доступ до мікрофона вимкнено.','Відкрий гру в Safari → меню сторінки біля адреси → Параметри вебсайту → Мікрофон → Дозволити. Потім повернись сюди й спробуй знову.','Голосове розпізнавання зараз недоступне. Можна продовжити текстом.','Дозволити мікрофон','Спробувати знову','Продовжити текстом'],
 pl:['Mikrofon do rozmowy','Safari poprosi o dostęp do mikrofonu, by rozpoznawać Twoje wypowiedzi. Gra nie zapisuje dźwięku.','Dostęp do mikrofonu jest wyłączony.','Otwórz grę w Safari → menu strony przy adresie → Ustawienia witryny → Mikrofon → Pozwól. Wróć i spróbuj ponownie.','Rozpoznawanie mowy jest teraz niedostępne. Możesz kontynuować tekstowo.','Zezwól na mikrofon','Spróbuj ponownie','Kontynuuj tekstowo'],
 en:['Microphone for calls','Safari will ask for microphone access to recognize what you say. The game does not save audio.','Microphone access is off.','Open the game in Safari → Page Menu by the address → Website Settings → Microphone → Allow, then come back and try again.','Speech recognition is currently unavailable. You can continue by typing.','Allow microphone','Try again','Continue typing'],
};
const micIntroSlot='tykho:mic-intro-v1';

const castCopy={
 uk:['На','Перемкнути співрозмовника','Завантажуємо одяг…'],
 pl:['Zmień na','Zmień rozmówcę','Ładowanie stroju…'],
 en:['Switch to','Switch companion','Loading outfit…'],
};
const roomCopy={
 uk:['Кімната','Завантажуємо кімнату…','Не вдалося завантажити кімнату. Залишився попередній фон.'],
 pl:['Pokój','Wczytujemy pokój…','Nie udało się wczytać pokoju. Pozostało poprzednie tło.'],
 en:['Room','Loading room…','Could not load the room. The previous background is still on.'],
};
const outputCopy={
 uk:['Субтитри','Гучність голосу','Без звуку','Тривалість'],
 en:['Captions','Voice volume','Mute','Duration'],
};
const neuralCopy={
 uk:['Реальне відео','Код із ПК','Підключити','Встав код або відкрий посилання з QR. На ПК іде лише текст реплік співрозмовника, який може містити деталі розмови. Мікрофон і камера не передаються через це з’єднання. Для інших мов поки що використовується 3D і локальний голос.','Не вдалося прочитати код. Скопіюй його ще раз із ПК.','Підключаємо реальне відео…','Реальне відео недоступне. Дзвінок продовжується у 3D.','Повернутися до 3D','Тестове відео','Відео з ПК','Повернути кадр до центру','Увімкнути звук відео','Повторити підключення'],
 en:['Real video','Code from the PC','Connect','Paste the code or open the QR link. Only the companion’s lines go to the PC, and they may contain details from the conversation. This connection does not send microphone or camera media. Other languages currently use 3D and local speech.','Invalid code. Copy it again from the PC.','Connecting real video…','Real video is unavailable. The call continues in 3D.','Return to 3D','Test video','Video from the PC','Reset video framing','Turn on video sound','Reconnect'],
 pl:['Prawdziwe wideo','Kod z komputera','Połącz','Wklej kod lub otwórz link z QR. Do komputera trafiają tylko wypowiedzi rozmówcy, które mogą zawierać szczegóły rozmowy. Mikrofon i kamera nie są udostępniane przez to połączenie. Inne języki korzystają na razie z 3D i lokalnej mowy.','Nieprawidłowy kod. Skopiuj go ponownie z komputera.','Łączenie…','Wideo jest niedostępne. Rozmowa trwa w 3D.','Wróć do 3D','Wideo testowe','Wideo z komputera','Wyśrodkuj obraz','Włącz dźwięk wideo','Połącz ponownie'],
};
const packCopy={
 uk:['Відео без ПК','Відео збережено на телефоні','Не вдалося завантажити відеопакет.'],
 pl:['Wideo bez komputera','Wideo zapisane na telefonie','Nie udało się wczytać pakietu wideo.'],
 en:['Video without the PC','Video saved on the phone','Could not load the video pack.'],
};
const wardrobePreview=(gender,key)=>`${import.meta.env.BASE_URL}avatars/wardrobe/${gender==='male'?'marko':'mira'}-${key}.webp`;

export function VideoCall({avatar,Room,t,rocketbox=false,language='uk',region='auto',onUnderage=noop,onSwitchAvatar,openingAudio=false,initialDecline=null,stopDecline=noop}){
 const [hairStyles,setHairStyles]=useState(()=>({female:savedHair('female'),male:savedHair('male')}));
 const [rooms,setRooms]=useState(()=>({female:savedCallRoom('female',rocketbox?handheldRoom('female'):'default'),male:savedCallRoom('male',rocketbox?handheldRoom('male'):'default')}));
 const appliedRooms=useRef({...rooms});
 const [roomHour,setRoomHour]=useState(()=>new Date().getHours());
 const [roomStatus,setRoomStatus]=useState('ready');
 const room=rooms[avatar.gender]??'default';
 const [roomLabel,roomLoading,roomError]=(roomCopy[language]??roomCopy.uk);
 const onRoomStatus=useCallback((id,success)=>{
   appliedRooms.current[avatar.gender]=id;
   if(success){saveCallRoom(avatar.gender,id);setRoomStatus('ready');}
   else{
     setRooms(previous=>({...previous,[avatar.gender]:id}));
     setRoomStatus('error');
   }
 },[avatar.gender]);
 const [hairStatus,setHairStatus]=useState({id:null,status:'ready'});
 const choice=callHairstyle(avatar.gender,hairStyles[avatar.gender]);
 const currentHairStatus=hairStatus.gender===avatar.gender?hairStatus:{id:null,status:'ready'};
 const hairLabel=hairPickerCopy(language)[0];
 const copy=localCopy[language]??localCopy.uk, safety=safetyRegion(region,navigator.languages);
 const memoryCopy=memoryLabels[language]??memoryLabels.uk;
 const brainCopy=brainLabels[language]??brainLabels.uk;
 const [brainStatus,setBrainStatus]=useState(callBrainStatus), [brainTerms,setBrainTerms]=useState(false);
 useEffect(()=>subscribeCallBrain(()=>setBrainStatus(callBrainStatus())),[]);
 const warmAfterFace=useRef(false);
 const [screen,setScreen]=useState(initialDecline?'ended':'active'),[started,setStarted]=useState(Date.now);
 const [output,setOutput]=useState(()=>readCallOutput(window.localStorage));
 const outputRef=useRef(output);outputRef.current=output;
 const outputLabels=outputCopy[language]??outputCopy.uk;
 const [humanCaption,setHumanCaption]=useState('');
 const humanTimer=useRef(null);
 const [spokenCaption,setSpokenCaption]=useState(null), [spokenCount,setSpokenCount]=useState(0);
 const captionTiming=useRef(null);
 const [endNote,setEndNote]=useState(null),[farewell,setFarewell]=useState(false);
 const farewellTimer=useRef(null);
 const [declineCaption,setDeclineCaption]=useState(initialDecline);
 const rejectedBeforeCall=useRef(Boolean(initialDecline));
 const [voice,setVoice]=useState(initialState);
 const [micHelp,setMicHelp]=useState(null),micDialog=useRef(null);
 const micLabels=micCopy[language]??micCopy.uk;
 const [controls,setControls]=useState(false),[typing,setTyping]=useState(false);
 const [wardrobe,setWardrobe]=useState(null);
 const cast=castCopy[language]??castCopy.uk;
 const onHairStatus=useCallback(result=>{
   setHairStatus({...result,gender:avatar.gender});
   if(result.status==='ready')saveHair(avatar.gender,result.id);
   else if(result.status==='error')setHairStyles(previous=>({...previous,[avatar.gender]:result.id}));
 },[avatar.gender]);
 const otherGender=avatar.gender==='male'?'female':'male';
 const otherName=personaFor(otherGender,language).name;
 const targetName=language==='uk'?(otherGender==='male'?'Марка':'Міру'):otherName;
 const activeCast=useRef(avatar.gender),surface=useRef(null);
 const menuTimer=useRef(null),audioAllowed=useRef(openingAudio);
 const [diagnostics,setDiagnostics]=useState(false),cornerTap=useRef({at:-Infinity,count:0});
 const orbit=useRef(null); if(!orbit.current)orbit.current=createCallOrbit();
 const [camera,setCamera]=useState('off'),[cameraError,setCameraError]=useState(false);
 const [input,setInput]=useState(''),[caption,setCaption]=useState(null),[waiting,setWaiting]=useState(false);
 const [settings,setSettings]=useState(false),[formStatus,setFormStatus]=useState(null);
 const pair=useRef(getNeuralPairing());
 const neuralSlot=useRef(null),neuralSpeech=useRef(null),neuralVideo=useRef(null),neuralDialog=useRef(null);
 const [neuralMedia,setNeuralMedia]=useState(null),[neuralState,setNeuralState]=useState('off');
 const [neuralFrame,setNeuralFrame]=useState(''),[neuralAudioBlocked,setNeuralAudioBlocked]=useState(false);
 const [packEnabled,setPackEnabled]=useState(()=>neuralCacheRequested());
 const [packFrame,setPackFrame]=useState(''),[packStatus,setPackStatus]=useState('off');
 const [packVersion,setPackVersion]=useState(null);
 const [pack3D,setPack3D]=useState(false),[livePackSpeech,setLivePackSpeech]=useState(false);
 const packA=useRef(null),packB=useRef(null),packedPlayer=useRef(null),packData=useRef(null);
 const packSpeech=useRef(null),packReaction=useRef(null),packVisual=useRef(''),packSession=useRef(null);
 const portraitId=neuralPortraitFor(avatar.gender);
 const packLabels=packCopy[language]??packCopy.uk;
 const [pairing,setPairing]=useState(false),[pairError,setPairError]=useState(false);
 const neuralLabels=neuralCopy[language]??neuralCopy.uk;
 const [config,setConfig]=useState(()=>{const url=readUrl();return {url,token:'',remember:rememberOnServer(url),browserMemory:useLocalMemory(),brainMemory:useLocalMemory()&&useBrainMemory()}});
 const [memoryStatus,setMemoryStatus]=useState(null);
 const lastSummary=useRef(null),reactionId=useRef(0);
 const [connection,setConnection]=useState(()=>config.url?'checking':'unset');
 const [speechFallback,setSpeechFallback]=useState(false);
 const speechReady=useRef(null);
 const [streamTalking,setStreamTalking]=useState(false),[wave,setWave]=useState(true);
 const topSex=topGender(avatar?.gender),outfitCopy=topLabels(language);
 const [tops,setTops]=useState(()=>({female:rocketbox?rocketboxTopAt('female',roomHour):savedTop('female'),male:rocketbox?rocketboxTopAt('male',roomHour):savedTop('male')}));
 const [topStatus,setTopStatus]=useState('ready'),top=tops[topSex];
 const onTopChange=key=>{if(rocketbox)saveRocketboxTop(topSex,key,roomHour);else saveTop(topSex,key);setTopStatus('ready');};
 const onTopError=key=>{setTops(previous=>({...previous,[topSex]:rocketbox?validRocketboxTop(topSex,key):validTop(topSex,key)}));setTopStatus('error');};
 const video=useRef(null),stream=useRef(null),version=useRef(0),generation=useRef(0),mounted=useRef(false);
 const current=useRef(null),controller=useRef(null),title=useRef(null),request=useRef(null),queued=useRef(null);
 const call=useRef(null),visemeRef=useRef(null),captionRef=useRef(null),picture=useRef(null),check=useRef(null),dialog=useRef(null),settingsButton=useRef(null);
 const head=useRef(null),browserSpeech=useRef(null),serverSpeechEnd=useRef(null),ack=useRef(null),previewRef=useRef(null);
 const callConfig=useRef(config);callConfig.current=config;
 current.current={t,language,safety,onUnderage,rocketbox};
 const portrait=portraitSource(avatar);
 const [photos,setPhotos]=useState([]),[photoPeek,setPhotoPeek]=useState(null),[photoViewer,setPhotoViewer]=useState(null);
 const photoUrls=useRef(new Set()),photoTimer=useRef(null),photoNumber=useRef(0);
 function revokePhoto(url){if(photoUrls.current.delete(url))URL.revokeObjectURL(url);}
 function clearPhotos(){
   clearTimeout(photoTimer.current);
   for(const url of photoUrls.current)URL.revokeObjectURL(url);
   photoUrls.current.clear();
   setPhotos([]);setPhotoPeek(null);setPhotoViewer(null);
 }
 function openPhoto(id){clearTimeout(photoTimer.current);setPhotoPeek(null);setPhotoViewer(id);closeControls();markActivity();}
 function closePhoto(){setPhotoViewer(null);markActivity();}
 function photoUnloaded(id){
   const bad=photos.find(item=>item.id===id);if(bad)revokePhoto(bad.src);
   setPhotos(items=>items.filter(item=>item.id!==id));
   setPhotoPeek(item=>item?.id===id?null:item);
   setPhotoViewer(viewer=>viewer===id?null:viewer);
 }
 async function sharePhoto(c,intent,signal,valid){
   if(!photoEligible(intent,c.lastPhoto??-Infinity,c.photoPending,performance.now()))return false;
   c.photoPending=true;
   let src;
   try{
     let credit,blob;
     if(intent.remote||intent.life){
       const remote=await (intent.life?fetchLifePhoto:fetchCommonsPhoto)(intent.key,signal);
       if(!remote||!valid())return false;
       ({credit,blob}=remote);
     }else{
       const deadline=performance.now()+1600;
       while(!head.current?.capturePhoto&&valid()&&performance.now()<deadline)
         await new Promise(resolve=>setTimeout(resolve,35));
       blob=valid()?await head.current?.capturePhoto?.(intent.key,signal):null;
     }
     if(!blob||!valid())return false;
     src=URL.createObjectURL(blob);photoUrls.current.add(src);
     await loadPhoto(src,AbortSignal.any([signal,AbortSignal.timeout(2500)]));
     if(!valid()){revokePhoto(src);return false;}
     const item={id:++photoNumber.current,key:intent.key,...credit,src};
     c.lastPhoto=performance.now();
     closeControls();setPhotos(items=>[...items,item]);setPhotoPeek(item);
     clearTimeout(photoTimer.current);
     // Keep the 4.5-second expiry even while the handheld scene is rendering.
     photoTimer.current=setTimeout(()=>flushSync(()=>setPhotoPeek(null)),PHOTO_PEEK_MS);
     return true;
   }catch{if(src)revokePhoto(src);return false}
   finally{c.photoPending=false}
 }
 useEffect(()=>()=>{clearTimeout(photoTimer.current);for(const url of photoUrls.current)URL.revokeObjectURL(url);photoUrls.current.clear();},[]);

 function captionFor(text,lang,{crisis=false,crisisRegion=safety,reaction,continued=false,visible=false,opening=false}={}){
   const appearance=continued?captionRef.current?.reaction:null;
   const hasQuestion=!crisis&&text.includes('?');
   const nextReaction=appearance?{...appearance,question:appearance.question||hasQuestion}
     :{...(reaction??callReaction('',text,{crisis})),question:hasQuestion,opening,id:++reactionId.current};
   const value={text,lang,crisis,crisisRegion,visible,reaction:nextReaction};
   captionRef.current=value;setCaption(value);
   if(!crisis&&(!audioAllowed.current||isCallMuted(outputRef.current)))captionBegin(text);
 }
 function markActivity(c=call.current){if(c)c.lastActivity=performance.now()}
 function rememberLocal(c,phrase){
   if(!callConfig.current.browserMemory)return;
   const fact=browserCallFact(phrase);
   if(!fact)return;
   // Never replace a recent conversational detail with a name on its own.
   const old=c.browserFact;
   if(fact.kind==='name'&&old&&old.kind!=='name'&&recallCallFact(old,c.lang))return;
   c.browserFact=fact;
   try{localStorage.setItem(localFactSlot,JSON.stringify(fact))}catch{}
 }
 function onHead(next){
   head.current=next;
   if(next&&!warmAfterFace.current&&language==='uk'&&!callConfig.current.url){
     warmAfterFace.current=true;
     void warmCallBrain({allowDownload:true,wifiOnly:true}).catch(()=>{});
   }
   const item=browserSpeech.current;
   if(item?.clock)next?.serverStart(item);
   else if(item?.at)next?.browserStart(item.text,item.lang,item.at,item.faceMood,!item.filler);
 }
 function onGreetingDraw(){
   const c=call.current;
   if(c&&!isCallMuted(outputRef.current)){
     warmLocalPiper(avatar.gender,language);
   }
   const next=head.current;
   if(next&&!audioAllowed.current){
     next.silentGreeting(captionRef.current?.text??greeting[language],captionRef.current?.lang??language);
   }
 }
 function stopPackedSpeech({restore=true}={}){
   const item=packSpeech.current;
   if(!item)return;
   item.abort.abort();item.end({restore});
 }
 function showPackState(id){
   const pack=packData.current,clip=pack?.assets[id];
   if(!clip||!packedPlayer.current||packSpeech.current)return false;
   return packedPlayer.current.show(clip,{loop:id==='listen',onEnd(){
     if(id!=='farewell'&&call.current)showPackState('listen');
   },onFail({started,blocked}){
     if(pack.version>1&&!blocked){
       const session=packSession.current;
       void session?.lower(pack.version).then(previous=>{
         if(previous&&packSession.current===session&&!packSpeech.current&&(call.current||id==='farewell'))showPackState(id);
       });
       return;
     }
     if(id==='listen'){if(!packVisual.current||started)setPackStatus('unavailable');}
     else if(call.current)showPackState('listen');
   }});
 }
 function routePackedSpeech(match,text,{signal,onStart,onEnd,onFallback}={}){
   if(!match||!packedPlayer.current||signal?.aborted)return false;
   stopPackedSpeech({restore:false});
   stopNeuralSpeech({remote:true});
   const abort=new AbortController();
   const item={abort,caption:null,started:false};
   const session=packSession.current,pack=packData.current,turn=generation.current;
   const cancelled=()=>{abort.abort();item.end();};
   item.end=({restore=true,replay=false,handoff=false}={})=>{
     if(packSpeech.current!==item)return;
     packSpeech.current=null;
     signal?.removeEventListener('abort',cancelled);
     if(match.exact)controller.current?.endExternal();
     if(item.started){
       markActivity();
       if(mounted.current){captionEnd(item.caption);setStreamTalking(false);}
     }
     if(restore&&call.current&&mounted.current)showPackState('listen');
     if(!handoff){if(replay)onFallback?.();else onEnd?.();}
   };
   packSpeech.current=item;
   setPack3D(false);
   signal?.addEventListener('abort',cancelled,{once:true});
   const voice=match.exact;
   // A related clip provides an expressive picture only. Never speak words
   // different from the generated answer; keep the exact original subtitles.
   if(voice)controller.current?.beginExternal(text);
   const started=packedPlayer.current.show(match.clip,{audible:voice,volume:speechProfile().volume,signal:abort.signal,
     onStart(video){
       if(packSpeech.current!==item)return;
       item.started=true;
       item.caption=captionBegin(text);
       item.caption.clock=()=>video.currentTime;
       item.caption.durationMs=video.duration*1000||match.clip.durationMs;
       setStreamTalking(true);
       onStart?.();
     },onEnd:()=>item.end(),onFail({started,blocked}){
       // A deferred phrase can be absent offline without invalidating the
       // verified startup videos. Use the existing live/3D speech fallback.
       if(match.clip.tier==='background'||!(pack?.version>1)||!session||blocked){item.end({replay:!started});return;}
       // Reuse the same phrase from a previous pack only if audio has not
       // started. During a spoken failure, lower for the next turn instead.
       const downgrade=session.lower(pack.version);
       item.end({restore:false,handoff:!started});
       void downgrade.then(previous=>{
         if(packSession.current!==session||generation.current!==turn||signal?.aborted)return;
         if(started){if(previous&&call.current&&!packSpeech.current)showPackState('listen');return;}
         if(!audioAllowed.current||isCallMuted(outputRef.current)){onEnd?.();return;}
         const alternative=previous?.phrases.find(phrase=>phrase.id===match.clip.id&&phrase.text===match.clip.text);
         if(!alternative||!routePackedSpeech({clip:alternative,exact:match.exact},text,{signal,onStart,onEnd,onFallback}))onFallback?.();
       });
     }
   });
   if(!started){
     if(voice)controller.current?.endExternal();
     signal?.removeEventListener('abort',cancelled);
     packSpeech.current=null;
   }
   return started;
 }
 function routeVideoSpeech(text,lang,opts={}){
   if(opts.signal?.aborted)return false;
   if(lang!=='uk')return routeNeuralSpeech(text,lang,opts);
   const fromPack=()=>packEnabled&&!captionRef.current?.crisis?packData.current:null;
   const closest=()=>{
     const match=pickNeuralClip(fromPack(),text,lang,{near:true});
     return !!match&&!match.exact&&routePackedSpeech(match,text,opts);
   };
   const remote=()=>routeNeuralSpeech(text,lang,{...opts,onFallback:()=>{
     if(!closest())opts.onFallback?.();
   }})||closest();
   const match=pickNeuralClip(fromPack(),text,lang);
   return routePackedSpeech(match,text,{...opts,onFallback:()=>{
     if(!remote())opts.onFallback?.();
   }})||remote();
 }
 function togglePack(){
   const on=!packEnabled;
   saveNeuralCacheMode(on);setPackEnabled(on);
   if(!on)stopPackedSpeech({restore:false});
 }
 function syncNeuralAudio(){
   const player=neuralVideo.current;
   const muted=!audioAllowed.current||isCallMuted(outputRef.current);
   packedPlayer.current?.level({muted,volume:speechProfile().volume});
   if(!player)return;
   player.muted=muted;player.volume=outputRef.current.volume/100;
   void player.play().then(()=>{if(player===neuralVideo.current)setNeuralAudioBlocked(false)},()=>{
     if(player!==neuralVideo.current)return;
     // Keep the picture on an iPhone even if WebKit requires a fresh tap for audio.
     player.muted=true;
     if(!muted)setNeuralAudioBlocked(true);
     void player.play().catch(()=>{});
   });
 }
 function stopNeuralSpeech({remote=false}={}){
   const item=neuralSpeech.current;
   if(!item)return;
   item.abort.abort();
   if(remote&&item.sent)void item.slot.peer?.cancel(item.id).catch(()=>{});
   item.end();
 }
 function closeNeural(status='off'){
   const slot=neuralSlot.current;
   neuralSlot.current=null;
   // If setup fails, let the pending phrase reach its local fallback.
   // If video already voiced the phrase, don't repeat it after a dropout.
   if(status!=='offline'||neuralSpeech.current?.started)stopNeuralSpeech();
   slot?.abort.abort();slot?.peer?.close();
   clearTimeout(slot?.frameTimer);
   if(mounted.current){setNeuralMedia(null);setNeuralState(status);setNeuralFrame('');setNeuralAudioBlocked(false);}
 }
 function startNeural(target){
   closeNeural();
   if(!target||!call.current)return;
   setNeuralState('connecting');
   const slot={abort:new AbortController(),peer:null,shown:false};
   neuralSlot.current=slot;
   slot.prepared=new Promise(resolve=>{
     slot.resolveFrame=resolve;
     slot.abort.signal.addEventListener('abort',()=>resolve(false),{once:true});
   });
   slot.frameTimer=setTimeout(()=>{if(neuralSlot.current===slot&&!slot.shown)closeNeural('offline')},10_000);
   void connectNeural(target,avatar.gender==='male'?'mark':'mira',{
     signal:slot.abort.signal,
     onLost(){if(neuralSlot.current===slot)closeNeural('offline')},
     onFirstFrame(frame){
       if(neuralSlot.current!==slot)return;
       setNeuralFrame(frame.id);
       const item=neuralSpeech.current;
       if(item?.slot===slot&&item.id===frame.id){item.first=frame.id;if(item.duration!==undefined)item.begin();}
     },
     onRenderError(id){
       if(neuralSlot.current!==slot)return;
       const item=neuralSpeech.current;
       if(item?.slot===slot&&item.id===id)item.fail();
     },
   }).then(peer=>{
     if(neuralSlot.current!==slot){peer.close();return;}
     slot.peer=peer;setNeuralMedia(peer);
   },()=>{if(neuralSlot.current===slot)closeNeural('offline')});
 }
 function neuralReady(){
   const slot=neuralSlot.current;
   if(!slot?.peer||slot.shown||neuralVideo.current?.srcObject!==slot.peer.stream||neuralVideo.current.readyState<2)return;
   slot.shown=true;clearTimeout(slot.frameTimer);slot.resolveFrame(true);setNeuralState('ready');
 }
 function routeNeuralSpeech(text,lang,{signal,onStart,onEnd,onFallback}={}){
   const slot=neuralSlot.current;
   if(!slot||signal?.aborted)return false;
   const spoken=lang==='uk'?normalizePiperUkrainian(text):'';
   if(!spoken||spoken.length>420){closeNeural('off');return false;}
   const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),value=>value.toString(16).padStart(2,'0')).join('');
   stopNeuralSpeech({remote:true});
   const abort=new AbortController();
   const item={slot,abort,first:null,id,caption:null,started:false,sent:false};
   function cancelled(){abort.abort();if(item.sent)void slot.peer?.cancel(id).catch(()=>{});item.end();}
   item.end=({handoff=false}={})=>{
     clearTimeout(item.timer);clearTimeout(item.waitFirst);
     signal?.removeEventListener('abort',cancelled);
     slot.abort.signal.removeEventListener('abort',item.fail);
     if(neuralSpeech.current===item){
       neuralSpeech.current=null;captionEnd(item.caption);
       controller.current?.endExternal();markActivity();
       if(mounted.current){setStreamTalking(false);setLivePackSpeech(false);}
     }
     if(!handoff)onEnd?.();
   };
   item.begin=()=>{
     if(item.started||abort.signal.aborted||neuralSpeech.current!==item)return;
     item.started=true;
     item.caption=captionBegin(text);
     controller.current?.beginExternal(text);setPack3D(false);setLivePackSpeech(true);setStreamTalking(true);onStart?.();
     item.timer=setTimeout(item.end,item.duration+250);
   };
   item.fail=()=>{
     if(abort.signal.aborted||neuralSpeech.current!==item)return;
     // Switch back to 3D without repeating a line already heard in the video.
     const replay=!item.started&&audioAllowed.current&&!isCallMuted(outputRef.current);
     abort.abort();item.end({handoff:replay});
     if(neuralSlot.current===slot)closeNeural('offline');
     if(replay)onFallback?.();
   };
   signal?.addEventListener('abort',cancelled,{once:true});
   slot.abort.signal.addEventListener('abort',item.fail,{once:true});
   neuralSpeech.current=item;
   void (async()=>{
     try{
       if(!await slot.prepared||!slot.peer)throw new Error('Remote video unavailable');
       if(abort.signal.aborted||neuralSpeech.current!==item)return;
       // Begin echo suppression before the first playable frame reaches the device.
       controller.current?.beginExternal(text);
       item.sent=true;
       const result=await slot.peer.speak(spoken,lang,{signal:abort.signal,utteranceId:id});
       if(abort.signal.aborted||neuralSpeech.current!==item)return;
       if(neuralSlot.current!==slot)throw new Error('Remote video disconnected');
       item.duration=result.durationMs;
       if(item.first===id)item.begin();
       else item.waitFirst=setTimeout(item.begin,190);
     }catch{item.fail();}
   })();
   return true;
 }
 function updateOutput(next){
   const value={...outputRef.current,...next};
   outputRef.current=value;saveCallOutput(window.localStorage,value);setOutput(value);syncNeuralAudio();
   if(isCallMuted(value)){
     stopNeuralSpeech({remote:true});stopPackedSpeech();setPack3D(false);
     cancelAck();
     controller.current?.interrupt();head.current?.stop();stopSpeech();stopDecline();
     serverSpeechEnd.current?.();
     captionTiming.current=null;setSpokenCaption(null);
     if(captionRef.current&&!captionRef.current.crisis)captionBegin(captionRef.current.text);
   }
 }
 function speechProfile(night=call.current?.night){
   const voice=night?nightVoice:normalVoice;
   return {...voice,volume:isCallMuted(outputRef.current)?0:voice.volume*outputRef.current.volume/100};
 }
 function captionBegin(text){
   const item={text,at:performance.now(),words:wordOffsets(text),interval:310/speechProfile().rateScale};
   captionTiming.current=item;setSpokenCount(1);setSpokenCaption(text);return item;
 }
 function captionBoundary(index){
   const item=captionTiming.current;
   if(!item||index<0)return;
   item.lastBoundary=performance.now();
   setSpokenCount(item.words.filter(offset=>offset<=index).length);
 }
 function captionEnd(item=captionTiming.current){
   if(!item||captionTiming.current!==item)return;
   item.ended=true;setSpokenCount(item.words.length);
 }
 useEffect(()=>{
   if(!spokenCaption)return;
   const tick=setInterval(()=>{
     const item=captionTiming.current;
     if(!item||item.ended||item.lastBoundary)return;
     // WebKit voices may omit word events. Follow the audio clock for WAV,
     // or pace approximately from the actual speech start for browser TTS.
     const count=item.clock&&item.durationMs
       ?Math.floor(item.segment
         ?(item.segment.previous+Math.min(1,item.clock()*1000/item.durationMs)*item.segment.length)*item.words.length/item.segment.total
         :item.clock()*1000/item.durationMs*item.words.length)+1
       :Math.floor((performance.now()-item.at)/item.interval)+1;
     setSpokenCount(Math.min(item.words.length,Math.max(1,count)));
   },75);
   return ()=>clearInterval(tick);
 },[spokenCaption]);
 function speakLocal(text,lang,{waitFor,allowNeural=true}={}){
   // The existing controller owns speech recognition and echo suppression.
   if(!audioAllowed.current||isCallMuted(outputRef.current))return;
   if(allowNeural&&routeVideoSpeech(text,lang,{onFallback:()=>speakLocal(text,lang,{waitFor,allowNeural:false})}))return;
   if(packEnabled)setPack3D(true);
   browserSpeech.current={text,lang,at:null,pendingUntil:performance.now()+1500};
   const item=browserSpeech.current;
   item.faceMood=captionRef.current?.reaction?.opening?undefined:captionRef.current?.reaction?.mood;
   const spoken=controller.current?.speak(text,{
     lang,...speechProfile(),companion:avatar.gender,waitFor,voiceStyle:captionRef.current?.reaction?.voiceStyle,
     prepareSpeech:captionRef.current?.reaction?.opening?undefined:()=>head.current?.prepareReply(REPLY_INHALE_MS),
     onBoundary:index=>{if(!item.clock){head.current?.browserBoundary(index);captionBoundary(index)}},
     onAudioClock(clock,durationMs,buffer,part,style,startsIn){
       if(browserSpeech.current!==item)return;
       const normalized=normalizePiperUkrainian(text)||text;
       const waveText=part??normalized;
       const wordCount=value=>value.trim().split(/\s+/u).length;
       const previous=item.playedWords??0,length=wordCount(waveText),total=wordCount(normalized);
       item.playedWords=previous+length;
       Object.assign(item,{clock,durationMs,buffer,text:waveText,style,startsIn});
       if(item.caption)Object.assign(item.caption,{clock,durationMs,segment:part?{previous,length,total}:null});
       // The current WAV (not the whole reply) drives the existing head contract.
       head.current?.serverStart(item);
     }
   });
   if(!spoken){captionBegin(text);setPack3D(false);}

 }
 function cancelAck(){ack.current?.play.cancel()}
 function previewAck(phrase,timing){
   const c=call.current;
   if(!c||ack.current||request.current||!audioAllowed.current||isCallMuted(outputRef.current)||
      document.hidden||callConfig.current.url||neuralSlot.current||packData.current||c.humanSpeaking||
      messageLanguage(phrase,c.lang||language)!=='uk'||safetyFor(phrase,'uk',safety)||
      richRequestsQuiet(phrase)||['flirt','hostility'].includes(dialogueIntent(phrase)))return;
   const available=readyCallAcknowledgments(avatar.gender);
   if(!available.length)return;
   const sad=choosePiperStyle(phrase)==='sad';
   const suitable=available.filter(id=>!sad||['hear','understand','listening','mm'].includes(id));
   c.pickAck(suitable,id=>{
     const text=callAcknowledgments[id], item={phrase,text,speechEndedAt:timing.speechEndedAt};
     const play=playCallAcknowledgment(avatar.gender,id,{...speechProfile(),speechEndedAt:timing.speechEndedAt,onEnd(){
       if(ack.current!==item)return;
       ack.current=null;
       controller.current?.endExternal();
       captionEnd(item.caption);
       head.current?.browserEnd();
     }});
     if(!play)return false;
     item.play=play;ack.current=item;
     controller.current?.beginExternal(text);
     item.caption=captionBegin(text);
     const {buffer,clock}=play,at=performance.now();
     Object.assign(item.caption,{clock,durationMs:buffer.duration*1000});
     head.current?.serverStart({text,lang:'uk',at,buffer,clock,durationMs:buffer.duration*1000});
     return true;
   });
 }
 previewRef.current=previewAck;
 function speakFromServer(text,lang,opts){
   if(!audioAllowed.current||isCallMuted(outputRef.current))return false;
   if(opts.signal?.aborted)return false;
   if((neuralSlot.current||packData.current)&&opts.filler)return false;
   if(opts.allowNeural!==false&&routeVideoSpeech(text,lang,{
     ...opts,onFallback:()=>{if(!speakFromServer(text,lang,{...opts,allowNeural:false}))opts.onEnd?.();},
   }))return true;
   if(packEnabled)setPack3D(true);
   const profile=speechProfile();
   let done=false;
   const finish=()=>{
     if(done)return;
     done=true;
     if(serverSpeechEnd.current===finish){serverSpeechEnd.current=null;setPack3D(false);}
     opts.signal?.removeEventListener('abort',finish);
     opts.onEnd?.();
   };
   serverSpeechEnd.current=finish;
   opts.signal?.addEventListener('abort',finish,{once:true});
   const playWithoutHead=(wave)=>{
     if(done||opts.signal?.aborted)return;
     // Playing the real server WAV need not wait for the renderer to finish loading.
     const item={text,lang,at:null,pendingUntil:performance.now()+1500,faceMood:opts.faceMood,filler:opts.filler};
     browserSpeech.current=item;
     const spoken=speakLine(text,lang,{...opts,...profile,companion:avatar.gender,wave,
       prepareSpeech:opts.filler?undefined:()=>head.current?.prepareReply(REPLY_INHALE_MS),
       onStart(){
         item.at=performance.now();browserSpeech.current=item;item.caption=captionBegin(text);
         head.current?.browserStart(text,lang,item.at,item.faceMood,!item.filler);
         opts.onStart?.();
       },
       onAudioClock(clock,durationMs,buffer,part,style,startsIn){
         Object.assign(item,{clock,durationMs,buffer,text:part??text,style,startsIn,track:opts.talkingHead,cues:opts.visemeCues});
         if(item.caption)Object.assign(item.caption,{clock,durationMs});
         head.current?.serverStart(item);
         opts.onAudioClock?.(clock);
       },
       onBoundary(index){if(!item.clock){head.current?.browserBoundary(index);captionBoundary(index)}},
       onEnd(){
         captionEnd(item.caption);
         if(browserSpeech.current===item)browserSpeech.current=null;
         try{head.current?.browserEnd()}finally{finish()}
       },
       onError(){if(!item.caption)captionBegin(text);finish()}
     });
     if(!spoken){captionBegin(text);finish()}
   };
   let sceneCaption;
   if(profile.volume!==1||profile.rateScale!==1||!head.current?.audio(text,lang,{...opts,
     onStart:()=>{sceneCaption=captionBegin(text);opts.onStart?.()},
     onAudioClock:(clock,durationMs)=>{if(sceneCaption)Object.assign(sceneCaption,{clock,durationMs});},
     onEnd:()=>{if(sceneCaption)captionEnd(sceneCaption);finish()},
     onError:()=>playWithoutHead(opts.wave)}))
     playWithoutHead(opts.wave);
   return true;
 }
 function activateAudio(){
   if(audioAllowed.current){syncNeuralAudio();return;}
   audioAllowed.current=true;syncNeuralAudio();markActivity();unlockCallVoice();head.current?.browserEnd();
   if(!isCallMuted(outputRef.current))warmLocalPiper(avatar.gender,language);
   const item=captionRef.current;
   if(!item?.crisis&&!request.current){
     speakLocal(item?.text??greeting[language],item?.lang??language);
   }
 }
 function closeControls(){
   clearTimeout(menuTimer.current);setControls(false);setTyping(false);setWardrobe(null);
 }
 function showControls(hold){
   clearTimeout(menuTimer.current);setControls(true);
   if(hold===true||(hold!==false&&typing))return;
   // Finish the three-second controls timeout even if continuous rendering
   // is keeping lower-priority React updates queued.
   menuTimer.current=setTimeout(()=>flushSync(closeControls),3000);
 }
 function toggleWardrobe(section){
   setTyping(false);setWardrobe(current=>current===section?null:section);showControls();
 }
 function chooseRoom(id){
   if(id!==room){
     markActivity();setRoomStatus(id===appliedRooms.current[avatar.gender]?'ready':'loading');
     setRooms(previous=>({...previous,[avatar.gender]:id}));
   }
   showControls();
 }
 function chooseTop(key){
   if(top!==key){
     markActivity();setTopStatus('loading');setTops(previous=>({...previous,[topSex]:key}));
   }
   showControls();
 }
 function chooseHair(option){
   if((choice?.id??null)!==(option?.id??null)||currentHairStatus.status==='error'){
     markActivity();
     setHairStyles(previous=>({...previous,[avatar.gender]:option?.id??null}));
     setHairStatus({gender:avatar.gender,id:currentHairStatus.id,status:'loading'});
   }
   showControls();
 }
 function switchCompanion(){
   if(!onSwitchAvatar)return;
   stopCall();
   closeControls();setCaption(null);setTopStatus('ready');
   onSwitchAvatar(otherGender);
   requestAnimationFrame(()=>surface.current?.focus({preventScroll:true}));
 }
 function diagnosticsCorner(event){
   const box=event.currentTarget.getBoundingClientRect();
   const x=event.clientX-box.left,y=event.clientY-box.top;
   return x>=0&&x<=52&&y>=0&&y<=68;
 }
 const cornerPointer=useRef(null),photoHold=useRef(null);
 function surfaceDown(event){
   if(event.pointerType==='mouse'&&event.button!==0)return;
   event.currentTarget.setPointerCapture?.(event.pointerId);
   if(diagnosticsCorner(event)&&event.isPrimary){photoHold.current=null;cornerPointer.current={id:event.pointerId,x:event.clientX,y:event.clientY};return;}
   if(event.isPrimary&&!typing&&!wardrobe)photoHold.current={id:event.pointerId,x:event.clientX,y:event.clientY,at:performance.now()};
   else photoHold.current=null;
   orbit.current.down(event.pointerId,event.clientX,event.clientY,performance.now());
 }
 function surfaceMove(event){
   const hold=photoHold.current;
   if(hold?.id===event.pointerId&&Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>12)photoHold.current=null;
   orbit.current.move(event.pointerId,event.clientX,event.clientY,performance.now());
 }
 function surfaceEnd(event,cancelled=false){
   if(event.pointerType==='mouse'&&event.button!==0&&!cancelled)return;
   const corner=cornerPointer.current;
   if(corner?.id===event.pointerId){
     cornerPointer.current=null;
     if(!cancelled&&diagnosticsCorner(event)&&Math.hypot(event.clientX-corner.x,event.clientY-corner.y)<15){
       const now=event.timeStamp,previous=cornerTap.current;
       cornerTap.current={at:now,count:now-previous.at<=850?previous.count+1:1};
       if(cornerTap.current.count===3){cornerTap.current.count=0;flushSync(()=>setDiagnostics(value=>!value));}
     }else cornerTap.current.count=0;
     return;
   }
   const hold=photoHold.current;
   if(hold?.id===event.pointerId){
     photoHold.current=null;
     if(!cancelled&&performance.now()-hold.at>=650&&Math.hypot(event.clientX-hold.x,event.clientY-hold.y)<=12){
       orbit.current.end(event.pointerId,event.clientX,event.clientY,performance.now(),true);
       activateAudio();closeControls();
       const line={uk:'Скинь фото',en:'Send me a photo',pl:'Wyślij mi zdjęcie'}[language]??'Скинь фото';
       void sendRef.current(line,false,{source:'gesture'});
       return;
     }
   }
   if(!cancelled)activateAudio();
   const action=orbit.current.end(event.pointerId,event.clientX,event.clientY,performance.now(),cancelled);
   if(action==='tap'){cornerTap.current.count=0;if(wardrobe)closeControls();else showControls();}
   if(action==='reset')closeControls();
 }
 async function run(phrase,opening=false,timing){
   const c=call.current;
   if(!c||!controller.current?.getState().active)return;
   if(!opening&&!phrase)return;
   if(!opening)head.current?.cancelRoomTour?.();
   markActivity(c);
   if(request.current){
     queued.current={phrase,opening,timing};request.current.abort();
     return;
   }
   const speechEndedAt=timing?.speechEndedAt??performance.now();
   const preview=ack.current;
   const waitFor=preview&&preview.phrase===phrase&&preview.speechEndedAt===speechEndedAt?preview.play.done:undefined;
   if(preview&&!waitFor)cancelAck();
   stopNeuralSpeech({remote:true});stopPackedSpeech();setPack3D(false);controller.current.interrupt();
   visemeRef.current=null;
   const attempt=new AbortController(),id=++generation.current;
   request.current=attempt;setWaiting(true);
   const valid=()=>mounted.current&&generation.current===id&&!attempt.signal.aborted&&call.current===c;
   const lang=opening?language:messageLanguage(phrase,c.lang||language);
   c.lang=lang;
   const blocked=opening?null:safetyFor(phrase,lang,safety);
   if(!opening){c.quiet=!!blocked||richRequestsQuiet(phrase);c.idleNudges=0;}
   if(!opening){
     captionRef.current=null;setCaption(null);
     if(!waitFor){captionTiming.current=null;setSpokenCaption(null);}
     if(!blocked){c.farewellTopic=farewellTopic(phrase)||c.farewellTopic;c.farewellSafe=true;}
     else c.farewellSafe=false;
     clearTimeout(humanTimer.current);setHumanCaption(blocked||timing?.source==='gesture'?'':phrase);
     if(!blocked)humanTimer.current=setTimeout(()=>setHumanCaption(''),3000);
   }
   const reflective=rocketbox&&!opening&&!blocked&&callReaction(phrase).mood==='thinking';
   const thinkUntil=reflective?performance.now()+820:0;
   if(reflective)head.current?.think();
   const beforeAnswer=reflective?async()=>{
     const wait=thinkUntil-performance.now();
     if(wait>0)await new Promise(resolve=>{
       const end=()=>{clearTimeout(timer);attempt.signal.removeEventListener('abort',end);resolve()};
       const timer=setTimeout(end,wait);
       if(attempt.signal.aborted)end();else attempt.signal.addEventListener('abort',end,{once:true});
     });
   }:undefined;
   try{
     if(!opening&&!blocked&&!c.quiet&&wantsPhotoHistory(phrase)){openPhoto('history');return;}
     const photo=!opening&&!blocked&&!c.quiet?callPhotoIntent(phrase):null;
     if(photo){
       const eligible=photoEligible(photo,c.lastPhoto??-Infinity,c.photoPending,performance.now());
       // A slow image host must not hold up the character's voice. The same
       // turn signal still cancels the download on interruption or hang-up.
       const remote=eligible&&photo.remote;
       if(remote){
         const lead=photoLine('fetching',lang,avatar.gender);
         c.previous=lead;
         captionFor(lead,lang,{reaction:{mood:'happy',gesture:null},visible:timing?.source==='text'});
         speakLocal(lead,lang,{waitFor});
       }
       const shared=eligible&&await sharePhoto(c,photo,attempt.signal,valid);
       if(!valid()||(shared&&remote))return;
       const key=shared?photo.key:photo.ask?(photo.key==='unsupported'?'unsupported':eligible?'fail':'cool'):null;
       const comment=key&&photoLine(key,lang,avatar.gender);
       if(comment){
         const reaction=shared?{mood:'happy',gesture:null}:callReaction('',comment);
         c.previous=comment;
         captionFor(comment,lang,{reaction,visible:timing?.source==='text'});
         speakLocal(comment,lang,{waitFor:remote?undefined:waitFor});
         return;
       }
     }
     if(blocked){
       if(blocked.type==='underage'){stopCall();current.current.onUnderage();return}
       captionFor(blocked.reply,lang,{crisis:blocked.type==='crisis',reaction:callReaction(phrase,blocked.reply,{blocked:true,crisis:blocked.type==='crisis'})});if(blocked.type!=='crisis')captionBegin(blocked.reply);return;
     }
     if(!opening&&rocketbox&&wantsRoomTour(phrase)&&head.current?.showRoom?.(()=>{
       if(!valid()||c.humanSpeaking)return;
       const line=(handheldRoomLine[lang]??handheldRoomLine.uk)[avatar.gender];
       const reaction=callReaction(phrase,line);
       markActivity(c);
       captionFor(line,lang,{reaction,visible:true});
       speakLocal(line,lang);
     }))return;
     const target={...callConfig.current};
     // A predictable night greeting works even with an older laptop server.
     // Once the caller speaks, continue using the configured server.
     if(target.url&&c.offlineUrl!==target.url&&!(opening&&c.night)){
       let sentences=[],responseLang=lang,serverCrisis=false,serverBlocked;
       const sentenceMoods=new Map();
       const warmup=opening?new AbortController():null;
       const deadline=warmup?setTimeout(()=>warmup.abort(),2200):undefined;
       const networkSignal=warmup?AbortSignal.any([attempt.signal,warmup.signal]):attempt.signal;
       try{
         const pending=lastSummary.current;
         if(opening&&target.remember&&pending?.url===target.url){
           let timer;
           try{await Promise.race([pending.done,new Promise(resolve=>{timer=setTimeout(resolve,750)})])}
           finally{clearTimeout(timer)}
           if(!valid())return;
         }
         if(c.checkedUrl!==target.url){
           const checked=await checkCallServer(target,{signal:networkSignal});
           if(!valid())return;
           c.checkedUrl=target.url;storeSpeechCapability(target,checked);setConnection(checked.mode==='demo'?'server-demo':'online');
         }
         const result=await runCallTurn(target,{
           message:opening?hello[lang]:phrase,opening,language:lang,adultConfirmed:true,crisisRegion:safety||'other',
           companion:{gender:avatar.gender},history:c.history.slice(-CALL_CONTEXT_MESSAGES),callId:c.id,
           ...(!opening?{filler:!reflective,contextualLead:!reflective,lastFiller:c.lastFiller,elapsedSinceSpeechMs:Math.round(performance.now()-speechEndedAt)}:{}),
         },{
           signal:networkSignal,beforeAnswer,speak:(text,lang,opts)=>speakFromServer(text,lang,{...opts,allowNeural:!serverCrisis&&!serverBlocked,faceMood:opening?undefined:sentenceMoods.get(opts.seq)}),stop:()=>{browserSpeech.current=null;head.current?.stop();stopSpeech()},
           onEvent(event){
             if(!valid())return;
             if(event.type==='start'){
               responseLang=['uk','pl','en'].includes(event.language)?event.language:lang;
               serverCrisis=event.crisis===true;serverBlocked=event.blocked;
               if(serverCrisis||serverBlocked){c.quiet=true;c.farewellSafe=false;clearTimeout(humanTimer.current);setHumanCaption('');}
               if(serverBlocked==='underage'){stopCall();current.current.onUnderage()}
             }
             if(event.type==='sentence'){
               clearTimeout(deadline);
               sentences.push(event.text);
               const reaction=readReaction(event,callReaction(phrase,event.text,{opening,blocked:serverBlocked,crisis:serverCrisis}));
               sentenceMoods.set(event.seq,reaction.mood);
               captionFor(sentences.join(' '),responseLang,{crisis:serverCrisis,reaction,continued:sentences.length>1,opening});
             }
           },
           onViseme(value){if(valid())visemeRef.current=value},
           onSpeaking(value,seq,text,fillerId){
             if(valid()){
               setStreamTalking(value);
               if(value){
                 if(fillerId!==undefined)c.lastFiller=fillerId;
                 controller.current?.beginExternal?.(text??sentences[seq]??'');
               }
               else controller.current?.endExternal?.();
             }
           }
         });
         if(!valid())return;
         // A deterministic greeting may be marked "local" on either a demo
         // or a model-backed server. Keep the known mode until a model turn.
         if(result?.mode==='demo')setConnection('server-demo');
         else if(result?.mode==='live')setConnection('online');
         if(!opening&&!serverBlocked&&!serverCrisis&&sentences.length)c.history=[...c.history,{role:'user',content:phrase},{role:'assistant',content:sentences.join(' ')}].slice(-CALL_CONTEXT_MESSAGES);
         if(!sentences.length)throw Error('Empty call turn');
         return;
       }catch{
         if(!valid())return;
         c.offlineUrl=target.url;c.checkedUrl='';
         speechReady.current=null;setSpeechFallback(false);
         setConnection('offline');
         if(sentences.length)return; // Never splice two answers together.
       }finally{clearTimeout(deadline)}
     }
     if(!valid())return;
     const sensitive=!opening&&(['flirt','hostility'].includes(dialogueIntent(phrase))||
       /(?:ти (?:людина|ш[іi]|бот)|чи ти справжн|ніхто крім тебе|(?:тільки|лише) ти мене розумієш|ти єдина людина)/iu.test(phrase));
     let line,reaction,usedBrain=false;
     if(lang==='uk'&&!sensitive){
       c.localActive=!target.url||c.offlineUrl===target.url;
       const profile=c.localDialogue.profile();
       const useBrainFacts=!opening&&!target.url;
       const picked=useBrainFacts?c.localDialogue.pickFacts(phrase):[];
       const recall=useBrainFacts?recallBrainFact(phrase,picked):'';
       const resolved=opening?c.localDialogue.greeting(c.browserFact):c.localDialogue.reply(phrase);
       const eligible=!opening&&!target.url&&!resolved.factual&&!recall&&!richRequestsQuiet(phrase)&&shouldGenerateCallBrain(phrase,profile);
       ({text:line,reaction}=resolved);
       if(opening)reaction=callReaction('',line,{opening:true});
       if(!opening){
         setWave(false);
         if(eligible&&callBrainStatus()==='ready'){
           const timeoutMs=callBrainTurnBudget(callBrainBackend());
           const localSignal=AbortSignal.any([attempt.signal,AbortSignal.timeout(timeoutMs)]);
           const messages=brainTurnMessages({cast:avatar.gender,phrase,history:c.brainHistory,name:profile.name,fact:c.browserFact,details:brainFactPrompt(picked),remember:target.browserMemory});
           let generated;
           try{generated=await generateCallBrain(messages,{signal:localSignal,timeoutMs})}catch{}
           if(!valid())return;
           const safe=readGeneratedCallLine(generated,{phrase,unsafe:value=>!!safetyFor(value,'uk',safety)});
           if(safe){line=safe;reaction=callReaction(phrase,safe);usedBrain=true;}
         }
         if(useBrainFacts&&target.brainMemory&&resolved.factsChanged)rememberBrainFacts(localStorage,c.localDialogue.facts());
         if(eligible&&line)c.brainHistory=nextBrainHistory(c.brainHistory,phrase,line);
         rememberLocal(c,phrase);
       }
     }else{
       c.localActive=false;
       const remembered=opening&&callConfig.current.browserMemory?recallCallFact(c.browserFact,lang):'';
       const boundary=/ніхто крім тебе|(?:тільки|лише) ти мене розумієш|ти єдина людина/iu.test(phrase);
       const reply=opening?(remembered||greeting[lang]):demoReply(phrase,c.memory,'room','intro',c.turn++,lang,c.previous??'',safety,avatar.gender);
       if(!opening){c.memory=reply.memory;if(!sensitive)rememberLocal(c,phrase)}
       line=opening?reply:(boundary?'Я можу вислухати, але не заміню близьких. Є хтось, кому ти можеш сьогодні написати?':reply.reply);
       reaction=callReaction(phrase,line,{opening});
     }
     if(opening&&c.night){line=nightOpening(line,lang);reaction={mood:'warm',gesture:'nod'};}
     if(!line)return;
     c.previous=line;
     if(!opening)performance.mark(usedBrain?'tykho:brain-turn':'tykho:local-dialogue-turn',{detail:{mood:reaction?.mood,voiceStyle:reaction?.voiceStyle}});
     captionFor(line,lang,{reaction,visible:opening||timing?.source==='text',opening});
     if(opening&&!head.current&&!neuralSlot.current&&!packEnabled){
       const deadline=performance.now()+1550;
       while(!head.current&&valid()&&performance.now()<deadline)
         await new Promise(resolve=>setTimeout(resolve,42));
     }
     if(beforeAnswer)await beforeAnswer();
     if(valid())speakLocal(line,lang,{waitFor});
   }finally{
     if(generation.current!==id)return;
     markActivity(c);
     visemeRef.current=null;if(!ack.current&&!neuralSpeech.current&&!packSpeech.current)controller.current?.endExternal?.();if(!neuralSpeech.current&&!packSpeech.current)setStreamTalking(false);request.current=null;setWaiting(false);
     if(queued.current){const next=queued.current;queued.current=null;void sendRef.current(next.phrase,next.opening,next.timing)}
   }
 }
 const sendRef=useRef(run);sendRef.current=run;
 function stopCamera(){
   ++version.current;const currentStream=stream.current;stream.current=null;
   currentStream?.getTracks().forEach(track=>track.stop());
   if(video.current)video.current.srcObject=null;
 }
 function stopCall({keepPack=false}={}){
   cancelAck();closeNeural();stopPackedSpeech({restore:false});
   if(!keepPack)packedPlayer.current?.reset();
   if(mounted.current)setPack3D(false);
   if(mounted.current)setMicHelp(null);
   stopDecline();clearTimeout(farewellTimer.current);clearTimeout(menuTimer.current);clearTimeout(humanTimer.current);captionTiming.current=null;
   ++generation.current;queued.current=null;request.current?.abort();request.current=null;
   visemeRef.current=null;captionRef.current=null;browserSpeech.current=null;head.current?.cancelRoomTour?.();head.current?.stop();stopSpeech();controller.current?.end();stopCamera();
   const c=call.current;call.current=null;
   if(c?.id&&c.config.url&&c.config.remember){
     const pending={url:c.config.url,done:null};
     pending.done=finishCall(c.config,c.id).catch(()=>{}).finally(()=>{if(lastSummary.current===pending)lastSummary.current=null});
     lastSummary.current=pending;
   }
 }
 function storeSpeechCapability(target,health){
   if(callConfig.current.url!==target.url||callConfig.current.token!==target.token)return;
   speechReady.current=health.speechFallback===true?target:null;
   setSpeechFallback(!!speechReady.current);
 }
 function startCall(){
   stopCall();clearPhotos();setFarewell(false);rejectedBeforeCall.current=false;setDeclineCaption(null);setEndNote(null);setHumanCaption('');setSpokenCaption(null);
   const target={...callConfig.current};
   const hour=new Date().getHours(),night=isNightCall(hour);
   call.current={night,startedAt:performance.now(),id:newCallId(),config:target,history:[],brainHistory:[],memory:defaultMemory(),turn:0,checkedUrl:'',offlineUrl:'',
     localDialogue:createRichLocalDialogue(avatar.gender,window.localStorage,target.browserMemory,{initialFacts:!target.url&&target.brainMemory?readBrainFacts(localStorage):[]}),localActive:false,
     browserFact:target.browserMemory?loadLocalFact():null,lastActivity:performance.now(),lastPrompt:-Infinity,promptCount:0,quiet:false,humanSpeaking:false,pickAck:createCallAcknowledgmentPicker()};
   controller.current?.accept({microphone:false});
   if(!isCallMuted(outputRef.current)){
     prefetchLocalGreeting(avatar.gender,language,night,{engine:!rocketbox});
     if(!rocketbox&&audioAllowed.current)warmLocalPiper(avatar.gender,language);
   }
   closeControls();setDiagnostics(false);cornerTap.current={at:-Infinity,count:0};cornerPointer.current=null;orbit.current=createCallOrbit();
   captionRef.current=null;setCaption(null);setInput('');setCameraError(false);setCamera('off');
   setConnection(target.url?'checking':'unset');setWaiting(false);setStreamTalking(false);setStarted(Date.now());
   if(rocketbox){setTopStatus('ready');setTops(previous=>({...previous,[topSex]:rocketboxTopAt(topSex,hour)}))}
   setWave(!night&&!rocketbox);setRoomHour(hour);setRoomStatus('ready');setScreen('active');
   if(target.url){
     void warmCall(target).catch(()=>{});
     if(night){
       const startedCall=call.current;
       const current=()=>call.current===startedCall&&callConfig.current.url===target.url&&callConfig.current.token===target.token;
       // The greeting itself is local, so check the server out of band.
       void checkCallServer(target,{signal:AbortSignal.timeout(4000)}).then(health=>{
         if(!current()||startedCall.checkedUrl)return;
         startedCall.checkedUrl=target.url;
         storeSpeechCapability(target,health);
         setConnection(health.mode==='demo'?'server-demo':'online');
       },()=>{if(current()&&!startedCall.checkedUrl)setConnection('offline')});
     }
   }
   if(pair.current)startNeural(pair.current);
   if(packEnabled)showPackState('greet');
   head.current?.greet();
   void sendRef.current(hello[language],true);
 }
 function finish(){
   if(!call.current)return;
   const duration=callDuration(Date.now()-started);
   const options=speechProfile(), topic=call.current.farewellSafe?call.current.farewellTopic:null;
   const line=callFarewell(language,avatar.gender,topic);
   const outgoing=rocketbox&&picture.current?.querySelector('[data-avatar-ready="true"]')?head.current:null;
   const cachedFarewell=packEnabled&&packData.current?.assets.farewell&&packedPlayer.current;
   stopCall({keepPack:!!cachedFarewell});clearTimeout(photoTimer.current);setPhotoPeek(null);setPhotoViewer(null);setEndNote({duration,line});setHumanCaption('');setSpokenCaption(null);
   if(cachedFarewell&&showPackState('farewell')){
     setFarewell(true);
     farewellTimer.current=setTimeout(()=>{setFarewell(false);},3800);
   }else if(outgoing){
     setFarewell(true);
     outgoing.farewell();
     farewellTimer.current=setTimeout(()=>{outgoing.browserEnd();setFarewell(false);},3200);
   }
   if(options.volume>0){
     unlockCallVoice();
     speakLine(line,language,{...options,companion:avatar.gender,
       onStart:()=>outgoing?.browserStart(line,language),
       onBoundary:index=>outgoing?.browserBoundary(index),
       onEnd:()=>outgoing?.browserEnd(),onError:()=>outgoing?.browserEnd()});
   }
   closeControls();setCaption(null);setInput('');setCamera('off');setWaiting(false);setStreamTalking(false);setSettings(false);setWave(false);setScreen('ended');
 }
 useEffect(()=>{
   mounted.current=true;
   let wasSpeaking=false;
   controller.current=createVoiceCall({
     lang:language,onState:state=>{
       if(!mounted.current)return;
       setVoice(state);
       if(state.recognition==='text-only')setMicHelp(['not-allowed','service-not-allowed','permission-denied'].includes(state.error)?'denied':'unavailable');
       if(wasSpeaking!==state.speaking||state.recognition==='idle')markActivity();
       wasSpeaking=state.speaking;
       const item=browserSpeech.current;
       if(item&&state.speaking&&!item.at){item.at=performance.now();item.caption=captionBegin(item.text);head.current?.browserStart(item.text,item.lang,item.at,item.faceMood)}
       else if(item?.at&&!state.speaking&&!request.current){captionEnd(item.caption);browserSpeech.current=null;setPack3D(false);head.current?.browserEnd()}
       else if(item&&!item.at&&state.error==='speech-unavailable'){browserSpeech.current=null;setPack3D(false);captionBegin(item.text);}
     },
     canTranscribe:()=>!!speechReady.current?.url,
     transcribe:(wav,{signal})=>{
       const target=speechReady.current;
       const active=call.current?.config;
       if(!target||target.url!==active?.url||target.token!==active.token)throw Error('Transcription unavailable');
       return transcribeCallWav(active,wav,{signal});
     },
     onUtterance:(text,timing)=>void sendRef.current(text,false,timing),
     onHumanWords:text=>{if(current.current.rocketbox&&!safetyFor(text,call.current?.lang??current.current.language,current.current.safety))head.current?.humanWords(callReaction(text));},
     onTurnPreview:(text,timing)=>previewRef.current?.(text,timing),
     onHumanActivity:active=>{const c=call.current;if(c){c.humanSpeaking=active;head.current?.humanActivity(active);markActivity(c)}},
     onInterrupt:()=>{
       cancelAck();stopNeuralSpeech({remote:true});stopPackedSpeech();setPack3D(false);markActivity();head.current?.cancelRoomTour?.();queued.current=null;request.current?.abort();
       browserSpeech.current=null;visemeRef.current=null;captionTiming.current=null;
       setSpokenCaption(null);head.current?.stop();
     }
   });
   if(!initialDecline)startCall();
   const stopOnPageHide=event=>{stopCall();if(event.persisted){setFarewell(false);setCaption(null);setInput('');setScreen('ended');setCamera('off')}};
   const restore=event=>{if(event.persisted&&mounted.current&&!rejectedBeforeCall.current)startCall()};
   const hideCamera=()=>{if(document.visibilityState==='hidden'){cancelAck();if(!call.current){stopDecline();stopSpeech()}stopCamera();setCamera('off');controller.current?.setMicrophone(false)}};
   window.addEventListener('pagehide',stopOnPageHide);window.addEventListener('pageshow',restore);
   document.addEventListener('visibilitychange',hideCamera);
   return ()=>{
     mounted.current=false;window.removeEventListener('pagehide',stopOnPageHide);window.removeEventListener('pageshow',restore);
     document.removeEventListener('visibilitychange',hideCamera);check.current?.abort();stopCall();controller.current=null;
   };
 },[]);
 useEffect(()=>{
   // New call ID/history for the new person, but preserve this tab's server token.
   if(activeCast.current!==avatar.gender){activeCast.current=avatar.gender;startCall();}
 },[avatar.gender]);
 useEffect(()=>{
   title.current?.focus({preventScroll:true});
   const escape=e=>{
     if(e.key!=='Escape'||screen!=='active'||settings||micHelp||photoViewer!==null)return;
     e.preventDefault();
     if(controls){closeControls();surface.current?.focus({preventScroll:true});}
     else finish();
   };
   window.addEventListener('keydown',escape);return ()=>window.removeEventListener('keydown',escape);
 },[screen,settings,controls,micHelp,photoViewer]);
 useEffect(()=>{
   if(!wave||screen!=='active'||!picture.current)return;
   let timer;
   const ready=()=>{
     if(!timer&&picture.current?.querySelector('[data-avatar-ready="true"]'))timer=setTimeout(()=>setWave(false),6200);
   };
   const observer=new MutationObserver(ready);
   observer.observe(picture.current,{subtree:true,attributes:true,childList:true,attributeFilter:['data-avatar-ready']});
   ready();
   return ()=>{observer.disconnect();clearTimeout(timer)};
 },[wave,screen,started]);
 useEffect(()=>{
   if(screen!=='active')return;
   const timer=setInterval(()=>{
     const c=call.current, state=controller.current?.getState();
     if(!c||!state?.active||(!c.localActive&&!head.current&&!packData.current)||!audioAllowed.current||document.hidden||typing||settings||micHelp||photoViewer!==null||state.speaking||
        c.humanSpeaking||neuralSpeech.current||packSpeech.current||(browserSpeech.current&&!browserSpeech.current.at)||controller.current?.hasPendingTurn()||request.current||queued.current)return;
     const now=performance.now(), lang=c.lang||language;
     const line=nextSilencePrompt(c,now,lang);
     if(!line)return;
     c.lastPrompt=now;c.promptCount++;c.idleNudges=(c.idleNudges??0)+1;
     const prompt=c.localActive&&lang==='uk'?c.localDialogue.idle():{text:line,reaction:{mood:'neutral',gesture:'nod'}};
     if(!prompt.text)return;
     captionFor(prompt.text,lang,{reaction:prompt.reaction});
     speakLocal(prompt.text,lang);
   },250);
   return ()=>clearInterval(timer);
 },[screen,typing,settings,micHelp,language,photoViewer]);
 useEffect(()=>{
   if(camera==='on'&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play().catch(()=>{});}
 },[camera]);
 useEffect(()=>{
   if(settings&&!dialog.current?.open)dialog.current?.showModal();
   else if(!settings&&dialog.current?.open)dialog.current.close();
 },[settings]);
 async function configure(e){
   e.preventDefault();
   const form=new FormData(e.currentTarget);
   let url;
   try{url=normaliseCallUrl(form.get('url'))}catch{setFormStatus(copy[8]);return}
   const updated={url,token:String(form.get('token')??'').trim().slice(0,512),
     remember:!!url&&form.has('remember'),browserMemory:form.has('browserMemory'),brainMemory:form.has('browserMemory')&&form.has('brainMemory')};
   try{
     if(url)localStorage.setItem(serverMemorySlot(url),updated.remember?'on':'off');
     localStorage.setItem(localPreference,updated.browserMemory?'on':'off');
     localStorage.setItem(brainMemoryPreference,updated.brainMemory?'on':'off');
     if(!updated.brainMemory)localStorage.removeItem(brainMemorySlot);
     if(!updated.browserMemory){localStorage.removeItem(localFactSlot);localStorage.removeItem(localNameSlot);}
   }catch{}
   setMemoryStatus(null);
   check.current?.abort();
   const testing=new AbortController();check.current=testing;
   setFormStatus(url?copy[7]:copy[4]);
   setConnection(url?'checking':'unset');
   // Abort old-origin speech before changing identity; never reuse old transcript.
   cancelAck();queued.current=null;request.current?.abort();controller.current?.interrupt();controller.current?.setMicrophone(false);
   speechReady.current=null;setSpeechFallback(false);
   const c=call.current;
   if(c){
     if(c.config.url!==updated.url||c.config.token!==updated.token||c.config.remember!==updated.remember){c.id=newCallId();c.history=[];c.brainHistory=[];c.memory=defaultMemory()}
     if(c.config.browserMemory!==updated.browserMemory){
       c.localDialogue=createRichLocalDialogue(avatar.gender,window.localStorage,updated.browserMemory);
       c.browserFact=updated.browserMemory?loadLocalFact():null;c.brainHistory=[];
     }
     if(c.config.brainMemory!==updated.brainMemory||c.config.browserMemory!==updated.browserMemory||c.config.url!==updated.url)c.localDialogue.clearFacts();
     c.localActive=false;c.config=updated;c.checkedUrl='';c.offlineUrl='';c.browserFact=updated.browserMemory?loadLocalFact():null;
   }
   setConfig(updated);callConfig.current=updated;saveUrl(url);
   if(!url)return;
   try{
     const result=await checkCallServer(updated,{signal:testing.signal});
     if(!mounted.current||testing.signal.aborted)return;
     if(c&&c===call.current)c.checkedUrl=url;
     storeSpeechCapability(updated,result);
     setConnection(result.mode==='demo'?'server-demo':'online');setFormStatus(result.mode==='demo'?copy[6]:copy[11]);
   }catch{
     if(!mounted.current||testing.signal.aborted)return;
     if(c&&c===call.current)c.offlineUrl=url;
     setConnection('offline');setFormStatus(copy[5]);
   }
 }
 async function forgetMemory(remote){
   try{
     if(remote){
       const target=callConfig.current;
       if(!target.url)return;
       await serverRequest(target,'/api/memory',{method:'DELETE'});
     }else{
       request.current?.abort();
       localStorage.removeItem(localFactSlot);
       localStorage.removeItem(localNameSlot);
       localStorage.removeItem(brainMemorySlot);
       if(call.current){call.current.browserFact=null;call.current.brainHistory=[];call.current.localDialogue.clear();}
     }
     setMemoryStatus(memoryCopy[4]);
   }catch{setMemoryStatus(memoryCopy[5])}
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
 useEffect(()=>{
   if(micHelp&&!micDialog.current?.open)micDialog.current?.showModal();
   else if(!micHelp&&micDialog.current?.open)micDialog.current.close();
 },[micHelp]);
 function enableMic(){
   try{localStorage.setItem(micIntroSlot,'seen')}catch{}
   setMicHelp(null);activateAudio();showControls();
   if(!callConfig.current.url&&!isCallMuted(outputRef.current))primeCallAcknowledgments(avatar.gender,language);
   controller.current?.setMicrophone(true);
 }
 function toggleMic(){
   if(voice.microphone){cancelAck();showControls();controller.current?.setMicrophone(false);return}
   if(voice.recognition==='text-only'){
     setMicHelp(['not-allowed','service-not-allowed','permission-denied'].includes(voice.error)?'denied':'unavailable');return;
   }
   let seen=false;
   try{seen=localStorage.getItem(micIntroSlot)==='seen'}catch{}
   if(seen)enableMic();else{clearTimeout(menuTimer.current);setMicHelp('intro')}
 }
 function typeWithoutMic(){
   setMicHelp(null);setWardrobe(null);setTyping(true);markActivity();showControls(true);
 }
 const packActive=packEnabled&&language==='uk'&&(screen==='active'||farewell);
 const packVisible=packActive&&!pack3D&&!!packFrame;
 const liveVisible=neuralState==='ready'&&!pack3D&&(!packVisible||livePackSpeech);
 useEffect(()=>{
   if(!packActive||!packA.current||!packB.current)return;
   let backgroundStarted=false;
   const player=createNeuralPackPlayer([packA.current,packB.current],{
     onFrame(clip){
       if(!packVisual.current)performance.mark('tykho:neural-pack-first-frame',{detail:{portraitId,version:packData.current?.version,clip:clip.id}});
       packVisual.current=clip.id;setPackFrame(clip.id);
       if(clip.tier!=='background'&&!backgroundStarted&&call.current&&packData.current?.version===4){
         backgroundStarted=true;
         performance.mark('tykho:neural-pack-background-requested',{detail:{portraitId,version:4}});
         void prefetchNeuralPack(portraitId,{version:4,background:true});
       }
     },
     onEmpty(){packVisual.current='';if(mounted.current)setPackFrame('');},
   });
   packedPlayer.current=player;
   let current=true,revision=0,targetVersion=Infinity,lowerJob;
   const accept=pack=>{
     packData.current=pack;setPackVersion(pack.version);setPackStatus('ready');
     const expected=++revision;
     void prefetchNeuralPack(portraitId,{version:pack.version}).then(cached=>{
       if(current&&cached&&revision===expected)setPackStatus('cached');
     });
     return pack;
   };
   const session={lower(failedVersion){
     if(!current||failedVersion<=1)return Promise.resolve(null);
     if(packData.current&&packData.current.version<failedVersion)return Promise.resolve(packData.current);
     const below=failedVersion-1;
     if(!lowerJob||below<targetVersion){
       targetVersion=below;
       setPackStatus('loading');
       packData.current=null;
       const expected=++revision;
       lowerJob=loadBestNeuralManifest(portraitId,{version:below}).then(pack=>{
         if(!current)return null;
         if(expected!==revision)return lowerJob;
         return accept(pack);
       },()=>{
         if(current&&expected===revision){
           packData.current=null;setPackVersion(null);setPackStatus('unavailable');player.reset();
         }
         return current&&expected!==revision?lowerJob:null;
       });
     }
     return lowerJob;
   }};
   packSession.current=session;
   setPackStatus('loading');setPackVersion(null);setPack3D(false);packReaction.current=null;
   void loadBestNeuralManifest(portraitId).then(data=>{
     if(!current)return;
     accept(data);
     if(!packSpeech.current&&call.current)showPackState('greet');
   },()=>{if(current)setPackStatus('unavailable');});
   return ()=>{
     current=false;packData.current=null;packSession.current=null;packedPlayer.current=null;
     stopPackedSpeech({restore:false});player.reset();
   };
 },[packActive,portraitId]);
 useEffect(()=>{
   if(!packActive||!packData.current||packSpeech.current||livePackSpeech||pack3D||!call.current)return;
   if(waiting){const timer=setTimeout(()=>{if(!packSpeech.current)showPackState('think');},170);return ()=>clearTimeout(timer);}
   const mood=caption?.reaction?.mood;
   const direct=mood==='happy'?'smile':mood==='sad'?'empathy':'';
   if(direct&&!caption?.crisis&&packReaction.current!==caption.reaction.id){
     packReaction.current=caption.reaction.id;showPackState(direct);
   }else if(packVisual.current==='think'||!packVisual.current)showPackState('listen');
 },[packActive,waiting,caption?.reaction?.id,livePackSpeech,pack3D]);
 function typed(e){e.preventDefault();const text=input.trim().slice(0,800);if(!text)return;activateAudio();controller.current?.cancelPendingTurn();void sendRef.current(text,false,{source:'text'});setInput('');setTyping(false);showControls(false)}
 useEffect(()=>{
   const player=neuralVideo.current;
   if(!player||!neuralMedia)return;
   player.srcObject=neuralMedia.stream;
   syncNeuralAudio();
   return ()=>{player.pause();player.srcObject=null;};
 },[neuralMedia]);
 useEffect(()=>{
   const player=neuralVideo.current;
   if((neuralState!=='ready'||!player)&&!packActive)return;
   let frame,previous=performance.now();
   const render=(now)=>{
     const {x,y,scale}=neuralCrop(orbit.current.tick(now-previous));
     previous=now;
     const transform=`translate3d(${x.toFixed(2)}%,${y.toFixed(2)}%,0) scale(${scale.toFixed(4)})`;
     for(const video of [player,packA.current,packB.current])if(video&&video.style.transform!==transform)video.style.transform=transform;
     frame=requestAnimationFrame(render);
   };
   frame=requestAnimationFrame(render);
   let videoFrame,lastVideoFrame=performance.now();
   const observe=()=>{
     lastVideoFrame=performance.now();
     videoFrame=player.requestVideoFrameCallback(observe);
   };
   let health;
   if(neuralState==='ready'&&typeof player?.requestVideoFrameCallback==='function'){
     videoFrame=player.requestVideoFrameCallback(observe);
     health=setInterval(()=>{
       if(document.hidden){lastVideoFrame=performance.now();return;}
       if(performance.now()-lastVideoFrame>6500)closeNeural('offline');
     },1000);
   }
   return ()=>{
     cancelAnimationFrame(frame);clearInterval(health);
     if(videoFrame!==undefined)player?.cancelVideoFrameCallback?.(videoFrame);
   };
 },[neuralState,neuralMedia,packActive]);
 useEffect(()=>{
   const modal=neuralDialog.current;
   if(pairing&&!modal.open)modal.showModal();
   else if(!pairing&&modal.open)modal.close();
 },[pairing]);
 function closePairing(){
   setPairing(false);requestAnimationFrame(()=>surface.current?.focus({preventScroll:true}));
 }
 function savePairing(event){
   event.preventDefault();
   const next=parseNeuralPairing(new FormData(event.currentTarget).get('neuralCode'));
   if(!next){setPairError(true);return;}
   pair.current=next;keepNeuralPairing(next);
   activateAudio();closePairing();closeControls();startNeural(next);
 }
 function leaveNeural(){
   pair.current=null;keepNeuralPairing(null);closeNeural();
   if(packEnabled){saveNeuralCacheMode(false);setPackEnabled(false);stopPackedSpeech({restore:false});}
   closePairing();closeControls();
 }
 const phase=voice.speaking||streamTalking?'speaking':(voice.listening||voice.microphone)?'listening':'idle';
 const reaction=caption?.reaction;
 const pose=useMemo(()=>({phase:waiting&&!reaction&&!streamTalking?'thinking':phase,reaction,greeting:wave,farewell,startedAt:call.current?.startedAt,speechPending:now=>now<(browserSpeech.current?.pendingUntil??0)||Boolean(call.current?.humanSpeaking),top,onTopChange,onTopError,visemeRef,orbit,onHead,onGreetingDraw,onWaveComplete:()=>setWave(false)}),[phase,reaction,wave,farewell,waiting,streamTalking,top,topSex,rocketbox,started,roomHour]);
 const connectionText={unset:copy[4],offline:copy[5],'server-demo':copy[6],checking:copy[7],online:copy[3]}[connection];
 const fallbackSrc=screen==='active'||declineCaption?wardrobePortrait(avatar,top,choice?.id,roomHour,room):portrait;
 const fallback=<img className="scene-startup-portrait call-portrait"
   src={fallbackSrc} {...posterBackdrop(fallbackSrc,avatar,roomHour,room)}
   onError={({currentTarget})=>fallbackPortrait(currentTarget,avatar)} alt=""/>;
 const controlsLabel={uk:'Керування дзвінком',pl:'Sterowanie połączeniem',en:'Call controls'}[language]??'Call controls';
 const textLabel={uk:'Написати повідомлення',pl:'Napisz wiadomość',en:'Write a message'}[language]??'Write a message';
 const closeSettings=()=>{setSettings(false);requestAnimationFrame(()=>settingsButton.current?.focus({preventScroll:true}))};
 return <main className={'video-call video-call--'+screen} data-call-screen={screen} data-call-phase={phase} data-call-connection={connection} data-call-companion={avatar.gender} data-call-light={isNightCall(roomHour)?'night':'normal'} data-neural-state={neuralState} data-neural-mode={neuralMedia?.mode} data-neural-pack={packActive?packStatus:undefined} data-neural-portrait={packActive?portraitId:undefined} data-neural-pack-version={packActive?packVersion??undefined:undefined} data-neural-pack-clip={packVisible?packFrame:undefined} data-neural-first-frame={neuralFrame||undefined} aria-label={t('Відеодзвінок')}>
   <div className="video-call-picture" ref={picture}>
    {!liveVisible&&!packVisible&&((screen==='active'||farewell)?<SceneGuard key={avatar.gender} fallback={fallback}><Suspense fallback={fallback}><CallScene Room={Room} avatar={avatar} call={pose} t={t} hairstyle={rocketbox?null:choice} onHairStatus={onHairStatus} room={room} roomHour={roomHour} onRoomStatus={onRoomStatus} rocketbox={rocketbox}/></Suspense></SceneGuard>:fallback)}
    {packActive&&<div className="neural-pack-layer" data-visible={packVisible} aria-hidden="true">
     <video ref={packA} data-neural-pack-video data-ready="false" className="neural-call-video" playsInline disablePictureInPicture/>
     <video ref={packB} data-neural-pack-video data-ready="false" className="neural-call-video" playsInline disablePictureInPicture/>
    </div>}
    {screen==='active'&&neuralMedia&&<video ref={neuralVideo} data-neural-video className="neural-call-video" data-ready={liveVisible}
      autoPlay playsInline aria-label={neuralMedia.mode==='stub'?neuralLabels[8]:neuralLabels[9]}
      onLoadedData={neuralReady} onPlaying={neuralReady}
      onError={()=>closeNeural('offline')}/>}
    {screen==='active'&&<button ref={surface} type="button" className="video-call-surface" aria-label={controlsLabel}
     aria-expanded={controls} aria-controls={controls?'clean-call-controls':undefined}
     onContextMenu={event=>event.preventDefault()} onPointerDown={surfaceDown} onPointerMove={surfaceMove} onPointerUp={e=>surfaceEnd(e)}
     onPointerCancel={e=>surfaceEnd(e,true)} onLostPointerCapture={e=>surfaceEnd(e,true)}
     onClick={e=>{if(e.detail===0){activateAudio();if(wardrobe)closeControls();else showControls()}}}/>}
   </div>
   <CallPhotos photos={photos} peek={screen==='active'&&!caption?.crisis?photoPeek:null} viewer={photoViewer} lang={language}
    onView={openPhoto} onClose={closePhoto} onError={photoUnloaded}/>
   {screen==='active'?<>
    {!packVisible&&['connecting','offline'].includes(neuralState)&&<span className="sr-call" role="status">{neuralLabels[neuralState==='connecting'?5:6]}</span>}
    {diagnostics&&<CallDiagnostics picture={picture}/>}
    {camera==='on'&&<div className="video-call-self"><video ref={video} muted autoPlay playsInline aria-label={t('Локальне зображення твоєї камери')}/></div>}
    {caption?.crisis&&<div className="video-call-crisis" aria-live="assertive" lang={caption.lang}>
     <p>{caption.text}</p>{crisisResources(caption.lang,caption.crisisRegion).map(link=><a key={link.href} href={link.href}>{link.number} {link.label}</a>)}</div>}
    <div className="call-overlay-stack">
    {captionsOn(output)&&humanCaption&&<p className="call-human-caption" data-human-caption>{humanCaption}</p>}
    {caption&&!caption.crisis&&<div className={captionsOn(output)&&spokenCaption?'video-call-caption local-dialog-caption':'video-call-caption sr-call'} lang={caption.lang}>
     <p className="sr-call" aria-live="polite">{caption.text}</p>
     {captionsOn(output)&&<p className="call-caption-words" aria-hidden="true" data-caption-words>
       {spokenCaption?captionWindow(spokenCaption,spokenCount):''}
     </p>}</div>}
    {controls&&<div className="video-call-bottom clean-call-menu" id="clean-call-controls" onKeyDown={e=>{if(e.key==='Escape'){closeControls();surface.current?.focus({preventScroll:true});}else if(!typing)showControls();}}>
      <div className="call-appearance-actions">
       {onSwitchAvatar&&<button type="button" data-switch-companion aria-label={cast[1]+': '+otherName} onClick={switchCompanion}>
        <UserRoundCog size={17} aria-hidden="true"/><span>{cast[0]} {targetName}</span>
       </button>}
       <button type="button" data-neural-pair aria-haspopup="dialog" onClick={()=>{closeControls();setPairError(false);setPairing(true)}}>{neuralLabels[0]}</button>
       {(liveVisible||packVisible)&&<button type="button" onClick={()=>{orbit.current=createCallOrbit();showControls()}}>{neuralLabels[10]}</button>}
       {neuralAudioBlocked&&<button type="button" onClick={syncNeuralAudio}>{neuralLabels[11]}</button>}
       {!liveVisible&&!packVisible&&<>
       <button type="button" aria-expanded={wardrobe==='tops'} aria-controls={wardrobe==='tops'?'call-wardrobe':undefined} onClick={()=>toggleWardrobe('tops')}>
        <Shirt size={17} aria-hidden="true"/><span>{outfitCopy.title}</span>
       </button>
       {!rocketbox&&<button type="button" aria-expanded={wardrobe==='hair'} aria-controls={wardrobe==='hair'?'call-wardrobe':undefined} onClick={()=>toggleWardrobe('hair')}>
        <Scissors size={17} aria-hidden="true"/><span>{hairLabel}</span>
       </button>}
       <button type="button" aria-expanded={wardrobe==='rooms'} aria-controls={wardrobe==='rooms'?'call-wardrobe':undefined} onClick={()=>toggleWardrobe('rooms')}>
        <PanelsTopLeft size={17} aria-hidden="true"/><span>{roomLabel}</span>
       </button></>}
      </div>
      <div className="call-output-settings" onPointerDown={()=>clearTimeout(menuTimer.current)} onPointerUp={showControls}>
       <label><input type="checkbox" checked={captionsOn(output)} disabled={isCallMuted(output)} onChange={e=>{updateOutput({subtitles:e.target.checked});showControls()}}/>{outputLabels[0]}</label>
       <label className="call-voice-volume"><span>{outputLabels[1]} <output>{output.volume}%</output></span><input type="range" min="0" max="100" step="1" value={output.volume} aria-label={outputLabels[1]} onChange={e=>updateOutput({volume:Number(e.target.value)})}/></label>
       <button type="button" aria-pressed={isCallMuted(output)} onClick={()=>{updateOutput({muted:!isCallMuted(output),...(output.volume===0?{volume:100}:{})});showControls()}}>{outputLabels[2]}</button>
      </div>
      {wardrobe&&<div className="call-wardrobe" id="call-wardrobe" role="group" aria-label={wardrobe==='tops'?outfitCopy.title:wardrobe==='hair'?hairLabel:roomLabel}>
       {wardrobe==='tops'?<>
        {(rocketbox?rocketboxTopKeys(topSex,isNightCall(roomHour)):Object.keys(callTops[topSex])).map(key=><button type="button" className="call-wardrobe-option" key={key} aria-pressed={top===key} data-call-top-option={key} onClick={()=>chooseTop(key)}>
          <img src={rocketbox?wardrobePortrait(avatar,key,null,12,'default'):wardrobePreview(topSex,key)} data-rb-preview={rocketbox?'true':undefined} alt=""/><span>{rocketbox?rocketboxTopLabel(topSex,key,language):outfitCopy[key]}</span>
        </button>)}
        {topStatus!=='ready'&&<p role="status">{topStatus==='loading'?cast[2]:outfitCopy.error}</p>}
       </>:wardrobe==='hair'?<CallHairPicker gender={avatar.gender} language={language} selection={choice} status={currentHairStatus} onChange={chooseHair}/>:<>
        {(callRooms[avatar.gender]??callRooms.female).map(({id,labels})=>
          <button type="button" key={id} className="call-room-option" aria-pressed={room===id} data-call-room-option={id} onClick={()=>chooseRoom(id)}>
            {labels[language]??labels.uk}
          </button>)}
        {roomStatus!=='ready'&&<p role="status">{roomStatus==='loading'?roomLoading:roomError}</p>}
       </>}
      </div>}
      {cameraError&&<p className="video-call-note" role="status">{t('Камера недоступна. Дзвінок продовжується без відео з твого боку.')}</p>}
      {typing&&<form className="video-call-form" onSubmit={typed}>
       <input autoFocus aria-label={t('Повідомлення під час дзвінка')} placeholder={t('Або напиши повідомлення…')} maxLength={800} value={input} onChange={e=>{setInput(e.target.value);markActivity();showControls()}}/>
       <button type="submit" disabled={!input.trim()} aria-label={t('Надіслати повідомлення')}><Send size={18}/></button>
      </form>}
      <div className="video-call-controls">
       <CallButton label={t(voice.microphone?'Вимкнути мікрофон':'Увімкнути мікрофон')} pressed={voice.microphone} action={toggleMic} icon={voice.microphone?Mic:MicOff}/>
       <CallButton label={t(camera==='off'?'Увімкнути камеру':'Вимкнути камеру')} pressed={camera==='on'} action={()=>{showControls();void toggleCamera()}} icon={camera==='on'?Video:VideoOff}/>
       <CallButton label={t('Завершити дзвінок')} action={finish} icon={PhoneOff} tone="red"/>
       <CallButton label={textLabel} pressed={typing} action={()=>{markActivity();setWardrobe(null);setTyping(!typing);showControls(!typing)}} icon={MessageCircle} tone="compact"/>
      </div>
    </div>}
    </div>
   </>:<>
     <button ref={settingsButton} type="button" className="video-call-settings-button" aria-label={t('Налаштування')} onClick={()=>{setFormStatus(null);setMemoryStatus(null);setSettings(true)}}><Settings2 size={20} aria-hidden="true"/></button>
     <header className="video-call-header"><h1 tabIndex={-1} ref={title}>{t('Дзвінок завершено')}</h1>{declineCaption&&<p className="decline-caption" role="status">{declineCaption}</p>}{endNote&&<><p className="call-duration">{outputLabels[3]} <time>{endNote.duration}</time></p><p className="call-farewell">{endNote.line}</p></>}</header>
     <div className="video-call-identity" aria-hidden="true"><img src={portrait} alt=""/><span><PhoneOff size={17}/></span></div>
     <div className="video-call-bottom video-call-controls">
       {photos.length>0&&<PhotoArchiveButton count={photos.length} lang={language} onClick={()=>openPhoto('history')}/>}
       <CallButton label={copy[9]} action={()=>{audioAllowed.current=true;unlockCallVoice();startCall()}} icon={Phone} tone="green"/>
     </div>
   </>}
   <dialog className="video-call-dialog" ref={neuralDialog} aria-labelledby="neural-pair-title"
     onCancel={event=>{event.preventDefault();closePairing()}}>
     <form onSubmit={savePairing} key={pairing?'neural-open':'neural-closed'} autoComplete="off">
       <header><h2 id="neural-pair-title">{neuralLabels[0]}</h2><button type="button" aria-label={t('Закрити')} onClick={closePairing}><X size={20} aria-hidden="true"/></button></header>
       <p>{neuralLabels[3]}</p>
       {language==='uk'&&<button type="button" aria-pressed={packEnabled} data-neural-pack-toggle onClick={togglePack}>{packLabels[0]}</button>}
       {packEnabled&&['cached','unavailable'].includes(packStatus)&&<p role="status">{packLabels[packStatus==='cached'?1:2]}</p>}
       <label>{neuralLabels[1]}<input name="neuralCode" type="password" maxLength={1900} autoCapitalize="none" autoComplete="off" spellCheck={false} required/></label>
       <button type="submit" className="primary" data-neural-connect>{neuralLabels[2]}</button>
       {pair.current&&<><button type="button" onClick={()=>{if(pair.current)startNeural(pair.current);closePairing()}}>{neuralLabels[12]}</button>
         <button type="button" onClick={leaveNeural}>{neuralLabels[7]}</button></>}
       {pairError&&<p role="alert">{neuralLabels[4]}</p>}
       {neuralState==='ready'&&<p role="status">{neuralLabels[neuralMedia?.mode==='stub'?8:9]}</p>}
     </form>
   </dialog>
   <dialog className="video-call-dialog call-mic-dialog" ref={micDialog}
    aria-labelledby="call-mic-title" aria-describedby="call-mic-description"
    onCancel={e=>{e.preventDefault();setMicHelp(null);surface.current?.focus({preventScroll:true})}}>
     <header><h2 id="call-mic-title">{micLabels[0]}</h2><button type="button" aria-label={t('Закрити')} onClick={()=>setMicHelp(null)}><X size={20} aria-hidden="true"/></button></header>
     <p id="call-mic-description">{micHelp==='denied'?micLabels[2]:micHelp==='unavailable'?micLabels[4]:micLabels[1]}</p>
     {micHelp==='denied'&&<p>{micLabels[3]}</p>}
     {micHelp==='intro'&&speechFallback&&<p>{(speechNotice[language]??speechNotice.uk)[0]}</p>}
     <div className="call-mic-actions">
      <button type="button" className="primary" onClick={enableMic}>{micHelp==='intro'?micLabels[5]:micLabels[6]}</button>
      <button type="button" className="call-mic-secondary" onClick={typeWithoutMic}>{micLabels[7]}</button>
     </div>
   </dialog>
   <dialog className="video-call-dialog" ref={dialog} onCancel={e=>{e.preventDefault();closeSettings()}} aria-labelledby="call-settings-title">
     <form onSubmit={configure} key={settings?'open':'closed'}>
      <header><h2 id="call-settings-title">{t('Налаштування')}</h2><button type="button" aria-label={t('Закрити')} onClick={closeSettings}><X size={20}/></button></header>
      <label>{copy[0]}<input name="url" type="url" placeholder="https://…" autoComplete="url" defaultValue={config.url} maxLength={500}/></label>
      <label>{copy[1]}<input name="token" type="password" autoComplete="off" defaultValue={config.token} maxLength={512}/></label>
      <label className="call-memory-choice"><input name="browserMemory" type="checkbox" defaultChecked={config.browserMemory}/>{memoryCopy[0]}</label>
      <label className="call-memory-choice"><input name="remember" type="checkbox" defaultChecked={config.remember}/>{memoryCopy[1]}</label>
      {language==='uk'&&!config.url&&<label className="call-memory-choice"><input name="brainMemory" type="checkbox" defaultChecked={config.brainMemory}/>Запам’ятовувати більше деталей між дзвінками</label>}
      <p>{memoryCopy[6]}</p>
      {language==='uk'&&!config.url&&callBrainEnabled()&&<div className="call-brain-settings">
       <strong>{brainCopy.title}</strong>
       <p><a href={import.meta.env.BASE_URL+'gemma-model-notice.txt'} target="_blank" rel="noreferrer">Про модель і ліцензію</a></p>
       <p role="status">{brainCopy[brainStatus]??brainCopy.idle}</p>
       {brainStatus!=='ready'&&brainStatus!=='loading'&&<>
        <label className="call-memory-choice"><input type="checkbox" checked={brainTerms} onChange={event=>setBrainTerms(event.target.checked)}/>
          Погоджуюся з <a href="https://ai.google.dev/gemma/terms" rel="noreferrer" target="_blank">умовами Gemma</a> та <a href="https://ai.google.dev/gemma/prohibited_use_policy" rel="noreferrer" target="_blank">обмеженнями використання</a>.
        </label>
        <button type="button" disabled={!brainTerms} onClick={()=>void warmCallBrain({allowDownload:true,wifiOnly:false,acceptedTerms:true}).catch(()=>{})}>
         {brainCopy.download} (до {CALL_BRAIN_DOWNLOAD_MB} МБ)
        </button>
        {brainStatus==='error'&&<button type="button" disabled={!brainTerms} onClick={()=>void warmCallBrain({allowDownload:true,wifiOnly:false,acceptedTerms:true,preferredBackend:'wasm'}).catch(()=>{})}>
         Спробувати запасний режим WASM (окреме завантаження)
        </button>}
       </>}
      </div>}
      <button type="button" onClick={()=>void forgetMemory(false)}>{memoryCopy[2]}</button>
      {config.url&&<button type="button" onClick={()=>void forgetMemory(true)}>{memoryCopy[3]}</button>}
      {memoryStatus&&<p role="status">{memoryStatus}</p>}
      <p>{copy[12]} {(speechNotice[language]??speechNotice.uk)[0]}</p><button className="primary" type="submit">{copy[2]}</button>
      <p role="status">{formStatus??connectionText}</p>
     </form>
   </dialog>
 </main>;
}

function CallDiagnostics({picture}){
 const [metrics,setMetrics]=useState(null);
 useEffect(()=>{
   const read=()=>setMetrics(picture.current?.querySelector('[data-call-scene] canvas')?.__callRenderMetrics??null);
   read();const timer=setInterval(read,300);
   return ()=>clearInterval(timer);
 },[picture]);
 return <aside className="call-diagnostics" aria-label="Render diagnostics" data-call-diagnostics="">
   FPS {metrics?.fps?.toFixed(1)??'…'} · DPR {metrics?.dpr?.toFixed(2)??'…'} · CPU {metrics?.renderMs?.toFixed(1)??'…'} ms/frame
 </aside>;
}

function CallButton({icon:Icon,label,action,tone='',pressed}){
 return <button type="button" className={'video-call-control '+tone} aria-pressed={pressed} onClick={action}><span className="video-call-control-icon"><Icon size={24} aria-hidden="true"/></span><span>{label}</span></button>;
}
