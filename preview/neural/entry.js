import {loadNeuralManifest} from '../../src/ai/neural-pack-v1.js';
import {createNeuralPackPlayer} from '../../src/ai/neural-pack-player.js';
import {connectNeural,parseNeuralPairing} from '../../src/ai/neural-stream.js';
import {voiceContext,primeVoiceContext} from '../../src/ai/speech-level.js';
import {startNeuralVoice} from '../../src/ai/neural-voice-clock.js';
import {startIncomingRing} from '../../src/incoming-call.js';

const $=id=>document.getElementById(id);
const base=new URL('./',location.href);
const ids=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const names=id=>(id.startsWith('mira')?'Міра ':'Марко ')+id.at(-1);
const poster=id=>new URL('portraits/'+id+'.webp',base).href;
const storageKey='tykho-preview:neural-media-v1:'+base.pathname;
let session,pair,modeMuted=false;
if(location.hash.startsWith('#neural=')){
  pair=parseNeuralPairing(location.hash);
  history.replaceState(history.state,'',location.pathname+location.search);
}
const service=navigator.serviceWorker?.register('./offline.js',{updateViaCache:'none'}).catch(()=>null);
const videos=[...document.querySelectorAll('video.film:not(#stream)')];
const stream=$('stream');
function status(text){$('state').textContent=text;}
function setScreen(screen){
  $('choose').hidden=screen!=='pick';$('call').hidden=screen==='pick';
  $('call').dataset.screen=screen;
  $('ring').hidden=screen!=='incoming';$('controls').hidden=screen!=='active';$('ended').hidden=screen!=='ended';
}
const cache=()=>globalThis.caches?.open(storageKey).catch(()=>null);
async function cached(url,{type,bytes,hash}={}){
  const store=await cache();
  let r=await store?.match(url);
  if(r)return r;
  r=await fetch(url,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});
  if(r.status!==200)throw Error('Missing media');
  if(bytes){
    const data=await r.arrayBuffer();
    if(data.byteLength!==bytes)throw Error('Bad media size');
    if(hash){
      const hex=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');
      if(hex!==hash)throw Error('Bad media checksum');
    }
    r=new Response(data,{headers:{'content-type':type}});
  }
  await store?.put(url,r.clone()).catch(()=>{});
  return r;
}
function clipReady(s,clip){
  if(!s.blobs.has(clip.id)){
    const task=cached(clip.url,{type:'video/mp4',bytes:clip.bytes,hash:clip.sha256}).then(r=>r.blob()).then(blob=>{
      if(s.abort.signal.aborted)throw Error('Call ended');
      return {...clip,url:URL.createObjectURL(blob)};
    }).catch(error=>{s.blobs.delete(clip.id);throw error});
    s.blobs.set(clip.id,task);
  }
  return s.blobs.get(clip.id);
}
function audioReady(s,clip){
  if(!s.audio.has(clip.id)){
    const url=new URL(clip.file.replace(/\.mp4$/,'.m4a'),clip.url).href;
    s.audio.set(clip.id,cached(url).then(r=>r.arrayBuffer()).then(raw=>voiceContext().decodeAudioData(raw))
      .catch(error=>{s.audio.delete(clip.id);throw error}));
  }
  return s.audio.get(clip.id);
}
function cacheSelected(s,data,first){
  const all=[...new Set([first,data.assets.listen,data.assets.think,...Object.values(data.assets),...data.phrases])];
  // Warm the first audible line ahead of the optional remaining phrases.
  const jobs=all.flatMap(clip=>clip.text?[()=>clipReady(s,clip),()=>audioReady(s,clip)]:[()=>clipReady(s,clip)]);
  const worker=async()=>{while(jobs.length&&!s.abort.signal.aborted){await jobs.shift()().catch(()=>{s.incomplete=true});}};
  void Promise.all([worker(),worker(),worker()]).then(()=>{
    if(session===s&&!s.incomplete&&!s.peer){
      s.cached=true;$('call').dataset.cache='ready';status('Офлайн-пакет готовий');
    }
  });
}
function display(s,clip,options){
  return new Promise(resolve=>{
    if(session!==s||s.abort.signal.aborted)return resolve(false);
    const onAbort=()=>done(false);
    const done=value=>{s.abort.signal.removeEventListener('abort',onAbort);resolve(value);};
    s.abort.signal.addEventListener('abort',onAbort,{once:true});
    if(!s.player.show(clip,{...options,signal:s.abort.signal,onStart:video=>{options.onStart?.(video);if(options.loop)done(true);},onEnd:()=>done(true),onFail:()=>done(false)}))done(false);
  });
}
function startState(s,key){
  const clip=s.data?.assets[key];if(!clip)return;
  void clipReady(s,clip).then(v=>{
    if(session===s&&!s.playing)void display(s,v,{loop:key==='listen'});
  }).catch(()=>{});
}
function caption(text){$('caption').textContent=text;}
function setMute(muted){
  modeMuted=muted;
  $('mute').setAttribute('aria-pressed',String(muted));
  $('mute').textContent=muted?'Увімкнути звук':'Вимкнути звук';
  stream.muted=muted;session?.gain?.(muted?0:session.night?.8:1);
}
async function localSay(s,phrase){
  const [clip,audio]=await Promise.all([clipReady(s,phrase),audioReady(s,phrase)]);
  let voice;
  const ok=await display(s,clip,{onStart(video){
    if(session!==s)return;
    stream.dataset.ready='false';
    if(s.night)video.playbackRate=.9;else video.playbackRate=1;
    voice=startNeuralVoice(audio,{volume:modeMuted?0:s.night?.8:1,rateScale:s.night?.9:1,onLevel:set=>{s.gain=set;}});
    $('call').dataset.audio=voice&&!modeMuted?'playing':'muted';
    caption(phrase.text);
  }});
  voice?.cancel();s.gain=null;return ok;
}
async function startPeer(s){
  if(!pair||s.peer||s.connecting||session!==s)return;
  s.connecting=true;status('Під’єднуємо ПК…');
  try{
    const peer=await connectNeural(pair,s.id.startsWith('mira')?'mira':'mark',{
      signal:s.abort.signal,
      onLost(){if(session===s){s.peer=null;stream.dataset.ready='false';s.remote?.(false);status('ПК недоступний · офлайн');}},
      onFirstFrame({id}){if(s.remoteId===id)s.remote?.(true);},
      onRenderError(id){if(s.remoteId===id)s.remote?.(false);}
    });
    if(session!==s){peer.close();return;}
    s.peer=peer;stream.srcObject=peer.stream;stream.muted=modeMuted;
    try{await stream.play();}catch{stream.muted=true;await stream.play();}
    status(peer.mode==='neural'?'ПК під’єднано':'ПК під’єднано · тестовий режим');
  }catch{if(session===s){s.peer?.close();s.peer=null;stream.dataset.ready='false';status('ПК недоступний · офлайн');}}
  finally{s.connecting=false;}
}
async function remoteSay(s,text){
  if(!s.peer||session!==s)return false;
  const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
  let timeout,off;
  s.remoteId=id;
  const decoded=new Promise(resolve=>{
    s.remote=resolve;off=()=>resolve(false);
    timeout=setTimeout(off,2400);s.abort.signal.addEventListener('abort',off,{once:true});
    });
  const resultPromise=s.peer.speak(text,'uk',{signal:s.abort.signal,utteranceId:id}).catch(()=>null);
  try{
    const result=await Promise.race([resultPromise,decoded.then(ok=>ok?resultPromise:null)]);
    if(!result||!await decoded||session!==s||stream.readyState<2){void s.peer?.cancel(id).catch(()=>{});return false;}
    stream.dataset.ready='true';caption(text);$('call').dataset.audio=stream.muted?'muted':'playing';
    await new Promise(resolve=>{
      const end=()=>{clearTimeout(timer);s.abort.signal.removeEventListener('abort',end);resolve();};
      const timer=setTimeout(end,result.durationMs+150);s.abort.signal.addEventListener('abort',end,{once:true});
    });
    stream.dataset.ready='false';return true;
  }finally{clearTimeout(timeout);s.abort.signal.removeEventListener('abort',off);s.remote=null;s.remoteId=null;}
}
async function speak(s,key,remoteText){
  if(s.playing||session!==s)return;
  const phrase=s.data?.phrases.find(x=>x.id===key);
  s.playing=true;$('say').querySelector('button').disabled=true;
  try{
    if(remoteText&&await remoteSay(s,remoteText))return;
    if(phrase)await localSay(s,phrase);
  }catch{
    if(session===s){caption(phrase?.text??'Не вдалося завантажити репліку.');status('Кліп недоступний');}
  }finally{
    s.playing=false;
    if(session===s){$('say').querySelector('button').disabled=false;$('call').dataset.audio='idle';startState(s,'listen');}
  }
}
function stop(){
  const s=session;session=null;if(!s)return;
  s.ring?.();s.abort.abort();s.peer?.close();s.player.reset();
  for(const p of s.blobs.values())void p.then(v=>URL.revokeObjectURL(v.url),()=>{});
  stream.dataset.ready='false';stream.pause();stream.srcObject=null;
  delete $('call').dataset.cache;delete $('call').dataset.firstFrame;delete $('call').dataset.clip;delete $('call').dataset.audio;
  caption('');
}
function choose(id){
  stop();primeVoiceContext();
  const hour=new Date().getHours();
  const s={id,abort:new AbortController(),blobs:new Map(),audio:new Map(),night:hour>=22||hour<6};
  s.player=createNeuralPackPlayer(videos,{onFrame(clip){
    if(session!==s)return;
    $('call').dataset.firstFrame||=String(Math.round(performance.now()-s.answeredAt));
    $('call').dataset.clip=clip.id;
  }});
  session=s;$('poster').src=poster(id);$('ring-name').textContent=$('call-name').textContent=names(id);
  $('call').dataset.portrait=id;setScreen('incoming');
  s.ring=startIncomingRing();
  s.ready=loadNeuralManifest(id,{base:base.href,fetcher:url=>cached(url.href)}).then(data=>{
    if(session!==s)return;
    s.data=data;
    cacheSelected(s,data,data.phrases.find(x=>x.id===(s.night?'intro-night':'intro-day')));
    return data;
  }).catch(()=>{if(session===s)status('Пакет ще не завантажився');});
}
for(const id of ids){
  const btn=document.createElement('button');btn.className='face';btn.dataset.face=id;
  const photo=document.createElement('img');photo.src=poster(id);photo.alt='';
  const label=document.createElement('span');label.textContent=names(id);
  btn.append(photo,label);btn.onclick=()=>choose(id);$('faces').append(btn);
}
$('answer').onclick=()=>{
  const s=session;if(!s)return;
  s.ring?.();primeVoiceContext();s.answeredAt=performance.now();
  setScreen('active');status(s.cached?'Офлайн-пакет готовий':'Офлайн-кліпи');
  const intro=s.night?'intro-night':'intro-day';
  void s.ready.then(()=>{if(session===s&&s.data)void speak(s,intro);});
  void startPeer(s);
};
$('say').onsubmit=e=>{
  e.preventDefault();const s=session,input=e.target.querySelector('input'),text=input.value.trim();
  if(!s?.data||!text||s.playing)return;
  primeVoiceContext();input.value='';caption('');
  const key=/сумно|погано|втом|важк|самот/u.test(text.toLowerCase())?'sorry':/дякую/u.test(text.toLowerCase())?'please':/бувай|до зустрічі/u.test(text.toLowerCase())?'see-you':/привіт|вітаю/u.test(text.toLowerCase())?'how-are-you':/добре|класно|чудово/u.test(text.toLowerCase())?'great':'listening';
  const lines={'sorry':'Мені шкода. Можемо поговорити, якщо хочеш.','please':'Будь ласка. Як минув твій день?','see-you':'До зустрічі! Дякую, що подзвонив.','how-are-you':'Привіт! Як ти сьогодні?','great':'Чудово! Що тебе найбільше потішило?',listening:'Я слухаю. Розкажи трохи більше.'};
  startState(s,'think');void speak(s,key,lines[key]);
};
for(const id of ['reject','end'])$(id).onclick=()=>{stop();setScreen('ended');};
for(const id of ['back','again'])$(id).onclick=()=>{stop();setScreen('pick');};
$('mute').onclick=()=>{primeVoiceContext();setMute(!modeMuted);};
$('pc').onclick=()=>$('pairing').showModal();$('close').onclick=()=>$('pairing').close();
$('pair-form').onsubmit=e=>{
  e.preventDefault();const input=e.target.querySelector('input');const next=parseNeuralPairing(input.value);input.value='';
  if(!next){$('pair-error').textContent='Невірний код. Скопіюй його з ПК.';return;}
  pair=next;$('pair-error').textContent='';$('pairing').close();
  if(session?.peer){session.peer.close();session.peer=null;stream.dataset.ready='false';}
  if(session)void startPeer(session);
};
addEventListener('pagehide',stop);
addEventListener('pageshow',e=>{if(e.persisted&&!session)setScreen('pick');});
void service;
