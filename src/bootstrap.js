import {preloadSelection} from './startup-preloads.js';
import {fallbackPortrait,posterBackdrop,portraitSource,savedWardrobePortrait} from './call-poster.js';
import {registerPwa} from './pwa.js';
import {isNightCall} from './night-call.js';
import {callOptions,isCallMuted,readCallOutput} from './call-experience.js';
import {isIPhoneHomeScreen} from './incoming-call.js';
import {hasCallWebGL} from './call-webgl.js';
import {callVideoPortrait,callVideoStorage,realCallLaunch,realCallPortrait,realCallPosterUrl,readCallVideoOverride,readCallVideoPrefs,webCallVideoAvailable} from './call-video-mode.js';

const copy={
  uk:['Як на пристрої','Мова інтерфейсу','ПЕРЕД ТИМ ЯК УВІЙТИ','Тихий вечір починається тут.','Відеорозмова з віртуальним компаньйоном. Демо для повнолітніх, без сексуальних сцен. Не замінює живого спілкування чи професійної допомоги.','Мені є 18','Мені немає 18','Гру можна відкрити, лише якщо тобі є 18 років.','Завантажуємо 3D-сцену','Оновлено','Не вдалося завантажити гру. Онови сторінку.'],
  pl:['Jak na urządzeniu','Język interfejsu','ZANIM WEJDZIESZ','Spokojny wieczór zaczyna się tutaj.','Rozmowa wideo z wirtualnym towarzyszem. Demo dla dorosłych, bez scen seksualnych. Nie zastępuje kontaktu z ludźmi ani profesjonalnej pomocy.','Mam co najmniej 18 lat','Nie mam 18 lat','Gra jest dostępna tylko dla osób pełnoletnich.','Wczytujemy scenę 3D','Zaktualizowano','Nie udało się wczytać gry. Odśwież stronę.'],
  en:['Follow device','Interface language','BEFORE YOU ENTER','A quiet evening starts here.','A video call with a virtual companion. A demo for adults, with no sexual scenes. It does not replace human connection or professional help.','I’m 18 or older','I’m under 18','You must be 18 or older to play.','Loading the 3D scene','Updated','Could not load the game. Reload the page.']
};
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem('tykho:'+k))??f}catch{return f}};
const write=(k,v)=>{try{localStorage.setItem('tykho:'+k,JSON.stringify(v))}catch{}};
const $=id=>document.getElementById(id);
let stopPwa=()=>{}, starting=false;
function renderCopy(){
  const prefs=read('preferences',{});
  const lang=callOptions(location.search).language;
  document.documentElement.lang=lang;
  document.documentElement.dataset.textSize=prefs.fontSize||'standard';
  document.documentElement.dataset.contrast=String(!!prefs.contrast);
  const c=copy[lang];
  for(const [i,id] of ['entry-kicker','entry-title','entry-description','entry-yes','entry-no','entry-denied','entry-loading'].entries())$(id).textContent=c[i+2];
  return c;
}
async function start(){
  if(starting||read('ageDenied',false))return;
  starting=true;performance.mark('tykho:boot-start');
  const c=renderCopy();
  $('entry-gate').hidden=true;
  $('entry-splash').dataset.callLight=isNightCall(new Date().getHours())?'night':'normal';
  $('entry-splash').hidden=false;
  const previous=read('avatar',null);
  const {rocketbox,language}=callOptions(location.search);
  const saved=previous?{gender:previous.gender==='male'?'male':'female',hair:previous.gender==='male'?'crop':'bob',outfit:'sport',rocketbox}:null;
  const real=realCallLaunch(location.search)&&webCallVideoAvailable();
  const videoPrefs=readCallVideoPrefs(callVideoStorage());
  const photo=real&&saved&&realCallPortrait(videoPrefs,saved.gender);
  const videoChosen=real||!!(saved&&language==='uk'&&webCallVideoAvailable()&&callVideoPortrait(videoPrefs,readCallVideoOverride(location.search),saved.gender));
  if(real){$('entry-loading').hidden=true;document.querySelector('#entry-splash .entry-brand').hidden=true;}
  // Start the worker before React, selection and Answer, after age consent.
  // Rocketbox gets the cold network first; the worker can still use a cached graph.
  if(!videoChosen&&isIPhoneHomeScreen()&&!isCallMuted(readCallOutput(window.localStorage)))
    void import('./ai/local-piper.js').then(voice=>voice.prepareIncomingPiper(saved?.gender,language,{cacheOnly:rocketbox}),()=>{});
  const portrait=$('entry-portrait');
  const posterAvatar=saved??{rocketbox};
  portrait.onerror=()=>{if(real)portrait.hidden=true;else fallbackPortrait(portrait,posterAvatar);};
  const src=photo?realCallPosterUrl(photo,import.meta.env.BASE_URL,document.baseURI):saved?savedWardrobePortrait(saved):portraitSource(posterAvatar);
  if(!real)portrait.style.backgroundImage=posterBackdrop(src,posterAvatar).style?.backgroundImage??'';
  if(!real||photo)portrait.src=src;else portrait.hidden=true;
  const preload3D=!videoChosen&&(!saved||hasCallWebGL());
  if(preload3D)preloadSelection(saved);
  stopPwa();
  // Start evaluating the engine in parallel with React for returning callers.
  if(saved&&preload3D)void import('./TalkingHeadScene.jsx').then(scene=>scene.warmCallAvatar(saved.gender,rocketbox),()=>{});
  try{const entry=await import('./main.jsx');performance.mark('tykho:main-ready');entry.mountGame()}
  catch{const status=$('entry-loading');status.hidden=false;status.dataset.failed='';status.textContent=c[10]}
}
// Production inlines this entry but Rollup may also import its shared exports
// from lazy chunks. Attach listeners and mount React once per document.
const booted=Symbol.for('tykho.booted');
if(!window[booted]){
  window[booted]=true;
  renderCopy();
  $('entry-yes').disabled=read('ageDenied',false)===true;
  $('entry-yes').addEventListener('click',()=>{write('age',true);void start()});
  $('entry-no').addEventListener('click',()=>{$('entry-denied').hidden=false});
  if(read('age',false)===true&&!read('ageDenied',false))void start();
  else if(navigator.serviceWorker?.controller)stopPwa=registerPwa(()=>{
    const msg=$('entry-update');if(!msg)return;
    msg.textContent=renderCopy()[9];msg.hidden=false;msg.setAttribute('data-update-notice','');
    setTimeout(()=>{msg.hidden=true;msg.removeAttribute('data-update-notice')},3500);
  },{observeOnly:true,warmAvatar:!realCallLaunch(location.search)});
}
