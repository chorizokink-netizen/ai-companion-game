import {v8DeviceTier} from './v8-device-tier.mjs';
import {singleClipLease} from './single-clip-lease.mjs';
import {anyPreviewSignal} from './abort-compat.mjs';
import {waitRecordedVoiceEnd} from './recorded-voice-tail.mjs';
import {warmMicClarification} from '../../shared/call-mic-clarification.mjs';
import {getEnabledPortraitIds,MARKO_ENABLED,SINGLE_MIRA_PORTRAIT} from '../../shared/companions.mjs';
import {disabledCompanionMedia} from './companion-media.mjs';
import {videoDeviceScreen,videoMediaReleases} from './mobile-media-release.mjs';
import {prefetchToCache} from './prefetch-to-cache.mjs';
import {createWasmAacDecoder} from './wasm-mp4-audio.mjs';
import {loadNeuralManifest,neuralPackRevision} from '../../src/ai/neural-pack-v1.js';
import {createNeuralPackPlayer} from '../../src/ai/neural-pack-player.js';
import {observeNeuralReaction} from '../../src/ai/neural-reaction-observer.js';
import {connectNeural,parseNeuralPairing} from '../../src/ai/neural-stream.js';
import {createStreamingWasmPlayer as createPersistentH264Player,openCore} from './streaming-wasm-av.mjs';
import {createSingleNeuralPlayer} from '../../src/ai/neural-single-player.mjs';
import {voiceContext,primeVoiceContext,releaseVoiceContext} from '../../src/ai/speech-level.js';
import {startNeuralVoice} from '../../src/ai/neural-voice-clock.js';
import {previewMic,isRecentPreviewEcho} from './recognition.js';
import {previewDialogue} from './dialogue-v3.js';
import {mobileWebKit,preferPairedVoice,preferSystemVoice} from '../../src/ai/web-voice-preference.mjs';
import {hasLocalUkrainianVoice,playSystemVoice,primeSystemVoice} from './system-voice.mjs';
import {recordedStart} from './recorded-start.mjs';
import {prepareNativeRecordedPair} from './native-recorded-pair.mjs';
import {allowNativeReaction} from './native-reaction-policy.mjs';
import {preparePreviewVoice,playPreviewPiper} from './voice-v3.js';
import {createPreviewPhotos} from './photos-v3.js';
import {selectPreviewDialogueClip} from './preview-missing-lines-match.mjs';
import {startIncomingRing} from '../../src/incoming-call.js';
import {isNightCall} from '../../src/night-call.js';
import {captionsOn,isCallMuted,readCallOutput,saveCallOutput} from '../../src/call-experience.js';
import {embeddedGame} from './game-embed.js';
import {readVideoHandheld,videoHandheldKey,videoSelfieMaxBytes} from '../../src/call-video-handheld.js';
import {continuitySelfieFiles,orderedContinuitySelfies} from '../../src/call-selfie-continuity.js';
import {callVideoStorage} from '../../src/call-video-mode.js';
import {verifiedV3Meta,readVerifiedV3Speech,verifiedV3Clip} from './verified-v3-speech.js';

const $=id=>document.getElementById(id);
const base=new URL('./',location.href);
const ids=getEnabledPortraitIds(['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']);
const game=embeddedGame();
const v8Diagnostic=v8DeviceTier(typeof __MIRA2_V8_DIAGNOSTIC__==='undefined'?null:__MIRA2_V8_DIAGNOSTIC__);
if(v8Diagnostic&&(!game.enabled||game.face!=='mira-2'||SINGLE_MIRA_PORTRAIT!=='mira-2'))throw Error('Mira 2 diagnostic only');
const names=id=>(MARKO_ENABLED&&id.startsWith('marko')?'Марко':'Міра')+(game.enabled||SINGLE_MIRA_PORTRAIT?'':' '+id.at(-1));
const poster=id=>new URL((v8Diagnostic?'portraits-v8/':'portraits/')+id+'.webp',base).href;
const storageKey='tykho-preview:neural-media-graded-r5:'+base.pathname;
const mediaBase=new URL('./media-r5/',base);
const verifiedV3Release=typeof __VERIFIED_V3_RELEASE__==='undefined'?null:__VERIFIED_V3_RELEASE__;
const mobile540=typeof __MOBILE_540_RELEASE__==='undefined'?null:__MOBILE_540_RELEASE__;
const mobile720=typeof __MOBILE_720_RELEASE__==='undefined'?null:__MOBILE_720_RELEASE__;
const wantsCompact=game.enabled&&mobileWebKit();
const mediaChoices=videoMediaReleases({compact:wantsCompact,hd:mobile720,sd:mobile540,screen:videoDeviceScreen(),gradeOnly:game.fallback3D});
const compact=!!v8Diagnostic||(wantsCompact&&mediaChoices.length>0);
let session,pair,pendingPairCode,modeMuted=false,gameOutput=null,menuTimeout,fallbackSent=false,gamePaused=false;
const micLabels={off:'Мікрофон вимкнено',starting:'Браузер запитує доступ до мікрофона…',listening:'Мікрофон увімкнено · українська',denied:'Немає доступу до мікрофона. Дозволь його в браузері або натисни «Написати».',unsupported:'Цей браузер не підтримує голосове розпізнавання. Натисни «Написати».',unavailable:'Голосове розпізнавання недоступне. Спробуй ще раз або натисни «Написати».'};
function micState(state){
  $('call').dataset.mic=state;
  $('mic-state').textContent=micLabels[state];
  const on=state==='listening'||state==='starting';
  $('mic').setAttribute('aria-pressed',String(on));
  $('mic').textContent=on?'Вимкнути мікрофон':'Увімкнути мікрофон';
}
function menu(show){
  clearTimeout(menuTimeout);
  $('controls').hidden=!show;
  $('surface').setAttribute('aria-expanded',String(show));
  if(show)menuTimeout=setTimeout(()=>menu(false),3000);
}
function composer(show){
  $('say').hidden=!show;menu(false);
  if(show)$('say').querySelector('input').focus();else document.activeElement?.blur?.();
}
$('surface').onclick=()=>{if(!$('say').hidden){composer(false);return;}menu($('controls').hidden);};
$('hide').onclick=()=>menu(false);
$('controls').addEventListener('pointerdown',()=>{if(!$('controls').hidden)menu(true);});
$('controls').addEventListener('keydown',()=>{if(!$('controls').hidden)menu(true);});
$('text').onclick=()=>composer(true);
$('cancel-text').onclick=()=>composer(false);
$('mic').onclick=()=>{const m=session?.mic;if(m?.enabled())m.stop();else m?.start();};
const primeVideoSpeech=e=>{
  if(!modeMuted&&preferSystemVoice()&&(e.type==='click'||e.key==='Enter'||e.key===' '))primeSystemVoice(e);
};
document.addEventListener('click',primeVideoSpeech,{capture:true});
document.addEventListener('keydown',primeVideoSpeech,{capture:true});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('pairing').open){if(!$('say').hidden)composer(false);else menu(false);}}});

if(!SINGLE_MIRA_PORTRAIT&&!game.enabled&&location.hash.startsWith('#neural=')){
  pair=parseNeuralPairing(location.hash);
  history.replaceState(history.state,'',location.pathname+location.search);
}
let service;
const startOfflineService=()=>service??=navigator.serviceWorker?.register('./offline.js',{updateViaCache:'none'}).catch(()=>null);
if(!compact)void startOfflineService();
const videos=[...document.querySelectorAll('video.film:not(#stream)')];
const pcElement=$('stream');
const stream=compact?videos[0]:pcElement;
if(compact){
  for(const node of videos.splice(1))node.remove();
  pcElement.remove();
}
function remoteVisible(value){
  if(compact&&!stream.srcObject)return;
  stream.dataset.ready=String(Boolean(value));
  if(value)stream.dataset.peerActive='true';else delete stream.dataset.peerActive;
  if(compact)stream.dataset.front=stream.dataset.ready;
}
function clearRemote(){
  if(!compact||stream.srcObject){
    remoteVisible(false);
    stream.pause();stream.srcObject=null;
    if(compact){stream.removeAttribute('src');stream.load();}
  }
}
function attachRemote(s){
  if(compact)s.player.hold();
  stream.srcObject=s.peer.stream;stream.muted=modeMuted;
  if(game.enabled)stream.volume=voiceLevel(s).volume;
  const peer=s.peer;
  return stream.play().catch(()=>{
    if(session!==s||s.peer!==peer||stream.srcObject!==peer.stream)return;
    stream.muted=true;return stream.play();
  });
}
const callMedia=$('call');
function syncHandheld(){
  callMedia.dataset.videoHandheld=readVideoHandheld(callVideoStorage())?'on':'off';
  callMedia.dataset.cameraPaused=String(document.hidden||gamePaused);
}
if(game.enabled){
  const shift=document.createElement('div'),drift=document.createElement('div');
  shift.id='video-camera-shift';drift.id='video-camera-drift';
  shift.setAttribute('aria-hidden','true');
  callMedia.prepend(shift);shift.append(drift);
  drift.append($('poster'),...videos,...(compact?[]:[stream]),$('mouth-motion'));
  syncHandheld();
  addEventListener('storage',event=>{if(event.key===videoHandheldKey||event.key===null)syncHandheld();});
}

// A browser that requested the no-WebGL route must never try to create a
// video GL renderer. Keep its known-good native video path.
const decoded=v8Diagnostic?v8Diagnostic.wasm:compact&&!game.fallback3D&&typeof WebAssembly==='object';
const h264Canvas=decoded?document.createElement('canvas'):null;
if(h264Canvas){
 h264Canvas.className='film';h264Canvas.dataset.h264='true';
 Object.defineProperties(h264Canvas,{videoWidth:{get:()=>h264Canvas.width},videoHeight:{get:()=>h264Canvas.height}});
 videos[0].after(h264Canvas);
}
const frontVideo=()=>h264Canvas?.dataset.front==='true'?h264Canvas:videos.find(v=>v.dataset.front==='true'&&v.dataset.ready==='true');
const photos=createPreviewPhotos({call:$('call'),menu:document.querySelector('#controls .bottom'),
  hideMenu:()=>menu(false),getSession:()=>session,getVideo:()=>stream.srcObject&&stream.dataset.ready==='true'?stream:frontVideo(),getSelfie:game.enabled?gameSelfie:null});
photos.bindLongPress($('surface'),text=>{if(session){primeVoiceContext();void reply(session,text);}});
function status(text){$('state').textContent=text;}
function setScreen(screen){
  $('choose').hidden=game.enabled||screen!=='pick';$('call').hidden=screen==='pick';
  $('call').dataset.screen=screen;
  $('ring').hidden=screen!=='incoming';$('surface').hidden=screen!=='active';
  syncCaption();$('ended').hidden=screen!=='ended';
  menu(false);$('say').hidden=true;
}
const cache=()=>globalThis.caches?.open(storageKey).catch(()=>null);
function mediaFetch(url,signal,persistentCache=false){
 if(disabledCompanionMedia(url))throw Error('Companion media is disabled');
  const timeout=AbortSignal.timeout(6000);
  return fetch(url,{cache:persistentCache?'no-store':'default',credentials:'same-origin',redirect:'error',signal:signal?anyPreviewSignal([signal,timeout]):timeout});
}
async function validatedMedia(r,{type,bytes,hash}){
  if(r.status!==200)throw Error('Missing media');
  if(!bytes)return r;
  const data=await r.arrayBuffer();
  if(data.byteLength!==bytes)throw Error('Bad media size');
  if(hash){
    const hex=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');
    if(hex!==hash)throw Error('Bad media checksum');
  }
  return new Response(data,{headers:{'content-type':type}});
}
async function cached(url,{type,bytes,hash,signal,background=false}={}){
 if(disabledCompanionMedia(url))throw Error('Companion media is disabled');
  const store=await cache();
  if(background)return prefetchToCache(url,{
    store,signal,fetcher:()=>mediaFetch(url,signal,true),
    validatedResponse:r=>validatedMedia(r,{type,bytes,hash}),
  });
  const hit=await store?.match(url);
  if(hit)return hit;
  const r=await validatedMedia(await mediaFetch(url,signal,Boolean(store)),{type,bytes,hash});
  await store?.put(url,r.clone()).catch(()=>{});
  return r;
}
const selfieUrl=path=>new URL(path,base).href;
async function readSelfieBytes(file,signal){
  const url=selfieUrl(file);
  if(disabledCompanionMedia(url))return null;
  const store=await cache();
  let response=await store?.match(url);
  const fromNetwork=!response;
  if(fromNetwork){
    if(navigator.onLine===false)return null;
    const timeout=AbortSignal.timeout(6000);
    response=await fetch(url,{credentials:'same-origin',redirect:'error',
      signal:signal?anyPreviewSignal([signal,timeout]):timeout});
  }
  if(response.status!==200||response.headers.get('content-type')?.split(';',1)[0]!=='image/jpeg')return null;
  const length=Number(response.headers.get('content-length'));
  if(length>videoSelfieMaxBytes)return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length<1024||bytes.length>videoSelfieMaxBytes||signal?.aborted)return null;
  // A foreground request should not wait for a disk write. Clone the
  // validated small bytes, not a live network response stream.
  if(fromNetwork)void store?.put(url,new Response(bytes,{headers:{'content-type':'image/jpeg'}})).catch(()=>{});
  return bytes;
}
async function gameSelfie(s,signal,placeRequest=null){
  for(const next of orderedContinuitySelfies(s.id,s.selfie,placeRequest)){
    if(signal?.aborted||session!==s)return null;
    try{
      const jpeg=await readSelfieBytes(next.file,signal);
      if(!jpeg)continue;
      // WebKit rejects some offline Blob URLs from CacheStorage. Give the
      // renderer bytes offline, an in-memory object URL online.
      const bytes=navigator.onLine===false?jpeg:null;
      const blob=bytes?null:new Blob([jpeg],{type:'image/jpeg'});
      if(signal?.aborted||session!==s)return null;
      const onShown=()=>{
        if(session!==s||signal?.aborted)return;
        s.selfie={time:next.time,scene:next.scene};
        void warmSelfies(s,next.time);
      };
      return {bytes,blob,onShown};
    }catch{}
  }
  return null;
}
async function warmSelfies(s,time=s.selfie.time){
  if(!game.enabled||navigator.connection?.saveData||s.selfieWarmTimes.has(time))return;
  s.selfieWarmTimes.add(time);
  await (compact?s.listeningFrame:s.firstFrame);
  for(const file of continuitySelfieFiles(s.id,time)){
    if(session!==s||s.abort.signal.aborted||s.selfie.time!==time){
      s.selfieWarmTimes.delete(time);
      return;
    }
    await cached(selfieUrl(file),{signal:s.abort.signal,background:true}).catch(()=>{});
  }
}
async function foregroundBytes(url,{type,bytes,hash,signal}){
 if(disabledCompanionMedia(url))throw Error('Companion media is disabled');
 const store=await cache();
 const hit=await store?.match(url);
 if(hit)return hit.arrayBuffer();
 const response=await mediaFetch(url,signal,Boolean(store));
 if(response.status!==200)throw Error('Missing media');
 const data=await response.arrayBuffer();
 if(bytes&&data.byteLength!==bytes)throw Error('Bad media size');
 if(hash){
  const checksum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
  if(checksum!==hash)throw Error('Bad media checksum');
 }
 if(signal?.aborted)throw signal.reason;
 if(store)void store.put(url,new Response(data,{headers:{'content-type':type}})).catch(()=>{});
 return data;
}
function clipReady(s,clip,signal){
  if(s.singleClip)return s.singleClip.acquire(clip,signal??s.abort.signal);
  if(s.codedVideo)return foregroundBytes(clip.url,{type:'video/mp4',bytes:clip.bytes,hash:clip.sha256,signal:signal??s.abort.signal})
    .then(trackData=>({...clip,trackData}));
  if(compact)return cached(clip.url,{type:'video/mp4',bytes:clip.bytes,hash:clip.sha256,signal:signal??s.abort.signal})
    .then(r=>r.blob()).then(blob=>({...clip,blob}));
  if(!s.blobs.has(clip.url)){
    const task=cached(clip.url,{type:'video/mp4',bytes:clip.bytes,hash:clip.sha256,signal}).then(r=>r.blob()).then(blob=>{
      if(s.abort.signal.aborted)throw Error('Call ended');
      return {...clip,url:URL.createObjectURL(blob)};
    }).catch(error=>{s.blobs.delete(clip.url);throw error});
    s.blobs.set(clip.url,task);
  }
  return s.blobs.get(clip.url);
}
const audioURL=clip=>new URL(clip.file.replace(/\.mp4$/,'.m4a'),clip.url).href;
function decodeAudio(raw,signal){
  if(signal?.aborted)throw signal.reason;
  let limit;
  return Promise.race([voiceContext().decodeAudioData(raw),new Promise((_,reject)=>{limit=setTimeout(()=>reject(Error('Audio decode timeout')),2200);})]).finally(()=>clearTimeout(limit));
}
function audioReady(s,clip,signal){
  if(!s.audio.has(clip.url)){
    const url=clip.audio?.url??audioURL(clip);
    const owner=signal??s.abort.signal;
    const rawBytes=v8Diagnostic?.nativeDirect?fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:owner}).then(async r=>{if(!r.ok)throw Error('Missing AAC');const raw=await r.arrayBuffer();const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(x=>x.toString(16).padStart(2,'0')).join('');if(raw.byteLength!==clip.audio.bytes||actual!==clip.audio.sha256||owner.aborted)throw Error('AAC integrity');return raw;}):compact?foregroundBytes(url,{...clip.audio,type:'audio/mp4',signal:owner}):cached(url,{...clip.audio,signal:owner}).then(r=>r.arrayBuffer());
    s.audio.set(clip.url,rawBytes.then(async raw=>{
      if(s.aacDecoder){
        try{return await s.aacDecoder.decode(raw,voiceContext(),{signal:signal??s.abort.signal});}
        catch(error){
          if(s.abort.signal.aborted||signal?.aborted)throw error;
          s.aacDecoder.close();s.aacDecoder=null;
        }
      }
      const buffer=await decodeAudio(raw,signal??s.abort.signal);return {buffer,duration:buffer.duration};
    }).catch(error=>{s.audio.delete(clip.url);throw error}));
  }
  return s.audio.get(clip.url);
}
const packLabel=data=>data?.version>1?'HD':'SD';
const packStatus=data=>packLabel(data)+' · офлайн готовий';
function cacheSelected(s,data,first){
  if(s.singleClip)return;
  const all=[...new Set([first,data.assets.listen,data.assets.think,...Object.values(data.assets),...data.phrases])].filter(Boolean);
  const isCurrent=()=>session===s&&!s.abort.signal.aborted&&s.data===data;
  const jobsFor=clips=>clips.flatMap(clip=>[
    ()=>cached(clip.url,{type:'video/mp4',bytes:clip.bytes,hash:clip.sha256,signal:s.abort.signal,background:true}),
    ...(clip.text?[()=>cached(clip.audio?.url??audioURL(clip),{...clip.audio,signal:s.abort.signal,background:true})]:[]),
  ]);
  let incomplete=false;
  const mobileKeep=new Set(['listen','think','smile','empathy','greet','farewell',
    'intro-day','intro-night','hello','hi','aha','yes','see-you','bye']);
  const starter=clip=>compact?(clip===first||mobileKeep.has(clip.id)):clip.tier!=='background';
  function waitForQuiet(){
    return new Promise(resolve=>{
      let timer;
      const signal=s.abort.signal;
      function finish(result){clearTimeout(timer);signal.removeEventListener('abort',cancel);resolve(result);}
      const cancel=()=>finish(false);
      function check(){
        if(!isCurrent()||signal.aborted)return finish(false);
        const idleIn=45_000-(performance.now()-(s.lastInputAt??s.answeredAt??0));
        if(idleIn<=0&&!s.playing)return finish(true);
        timer=setTimeout(check,Math.max(1200,idleIn));
      }
      signal.addEventListener('abort',cancel,{once:true});check();
    });
  }
  async function drain(jobs,parallel,idle=false){
    await Promise.all(Array.from({length:parallel},async()=>{
      while(jobs.length&&isCurrent()){
        if(idle&&!await waitForQuiet())return;
        if(!isCurrent())return;
        await jobs.shift()().catch(()=>{incomplete=true;});
      }
    }));
  }
  void (async()=>{
    await drain(jobsFor(all.filter(starter)),compact?1:2);
    // Ensure listening/short exact replies work offline first. A long
    // conversation should not allocate and hash the remaining mobile
    // catalogue between every turn; continue once the call is quiet.
    const extra=all.filter(clip=>!starter(clip));
    if(extra.length){
      await s.firstFrame;
      if(!isCurrent()||navigator.connection?.saveData)return;
      await drain(jobsFor(extra),1,compact);
    }
    if(isCurrent()&&!incomplete){
      s.cached=true;$('call').dataset.cache='ready';
      if(!s.peer&&!s.connecting)status(packStatus(data));
    }
  })();
}
function display(s,clip,options){
  return new Promise(resolve=>{
    const signal=options.signal??s.abort.signal;
    if(session!==s||signal.aborted){clip.release?.();return resolve(false);}
    const onAbort=()=>done(false);
    const done=value=>{signal.removeEventListener('abort',onAbort);resolve(value);};
    signal.addEventListener('abort',onAbort,{once:true});
    if(compact&&clip.blob){
      const url=URL.createObjectURL(clip.blob);
      let released=false;
      clip={...clip,blob:null,url,release(){if(!released){released=true;URL.revokeObjectURL(url);}}};
    }
    if(!s.player.show(clip,{...options,signal,onStart:(video,info)=>{options.onStart?.(video,info);if(options.loop)done(true);},onEnd:()=>done(true),onFail:()=>done(false)}))done(false);
  });
}
async function startState(s,key,loop=true,probe=null,warmReaction=false,budget=null){
  if(v8Diagnostic&&s.night){if(key==='listen')key='night-listen';if(key==='smile')key='night-smile';}
  const media=s.data?.assets[key];if(!media||session!==s){probe?.fail();return false;}
  try{
    const front=frontVideo();
    if($('call').dataset.clip===key&&!front?.paused&&front?.loop){probe?.media(front);return true;}
    const pending=clipReady(s,media,budget?.signal);
    const clip=await (budget?budget.wait(pending):pending);
    if(session!==s||budget?.signal.aborted){clip.release?.();probe?.cancel();return false;}
    const shown=display(s,clip,{loop,warmReaction,signal:budget?.signal,playbackRate:1,onStart(video,info){if(!v8Diagnostic?.nativeDirect)video.playbackRate=1;probe?.media(video,info);}});
    if(!probe)return shown;
    const ok=await shown;
    if(!ok)probe.fail();
    return ok;
  }catch{probe?.fail();return false;}
}
function syncCaption(){
  $('caption').hidden=$('call').dataset.screen!=='active'||(!session?.forceCaption&&gameOutput&&!captionsOn(gameOutput));
}
function caption(text,{force=false}={}){
  $('caption').textContent=text;
  if(session){
    session.forceCaption=force;
    if(text)session.lastSpoken=text;
  }
  syncCaption();
}
function voiceLevel(s){
  const level=(gameOutput?.volume??100)/100*(s?.night?.8:1);
  return {volume:modeMuted?0:level,rateScale:s?.night?.9:1};
}
function syncOutput(muted=modeMuted){
  modeMuted=muted;
  $('mute').setAttribute('aria-pressed',String(muted));
  $('mute').textContent=muted?'Увімкнути звук':'Вимкнути звук';
  if(!compact||stream.srcObject){
    stream.muted=muted;
    if(game.enabled)stream.volume=voiceLevel(session).volume;
    if(!muted&&stream.srcObject)void stream.play().catch(()=>{stream.muted=true;});
  }
  session?.gain?.(voiceLevel(session).volume);
  syncCaption();
}
function syncGameOutput(){
  if(!game.authorized)return;
  gameOutput=readCallOutput(localStorage);
  syncOutput(isCallMuted(gameOutput));
}
function setMute(muted){
  if(game.authorized){
    gameOutput={...readCallOutput(localStorage),muted};
    if(!muted&&gameOutput.volume===0)gameOutput.volume=100;
    saveCallOutput(localStorage,gameOutput);
  }
  syncOutput(muted);
}
async function localSay(s,phrase,{boundedStart=false,startupBudgetMs}={}){
  const gate=boundedStart?recordedStart(s.abort.signal,startupBudgetMs):null;
  const signal=gate?.signal??(phrase.revision==='v3'&&!phrase.mobile?anyPreviewSignal([s.abort.signal,AbortSignal.timeout(1800)]):undefined);
  let clip,audio,voice,started=false,voiceEnded,rate=1;
  const ended=new Promise(resolve=>voiceEnded=resolve);
  const playbackAbort=new AbortController();
  const playbackSignal=anyPreviewSignal([gate?.signal??s.abort.signal,playbackAbort.signal]);
  const nativeMux=Boolean(v8Diagnostic?.nativeDirect&&phrase.nativeMux);
  try{
    if(nativeMux){const pending=clipReady(s,phrase,signal);clip=await (gate?gate.wait(pending):pending);}else{
      const pair=v8Diagnostic?.nativeDirect?prepareNativeRecordedPair({audio:async()=>{const ctx=voiceContext();if(!ctx)throw Error('Missing audio context');if(ctx.state!=='running')await ctx.resume();if(signal?.aborted||s.abort.signal.aborted)throw signal?.reason??s.abort.signal.reason;return audioReady(s,phrase,signal);},clip:()=>clipReady(s,phrase,signal),signal:signal??s.abort.signal}):Promise.all([clipReady(s,phrase,signal),audioReady(s,phrase,signal)]);
      [clip,audio]=await (gate?gate.wait(pair):pair);
    }
    const initialLevel=voiceLevel(s);
    const ok=await display(s,clip,{signal:playbackSignal,audible:nativeMux,muted:modeMuted,volume:initialLevel.volume,playbackRate:initialLevel.rateScale,onStart(video){
      if(session!==s||gate?.signal.aborted)return;
      remoteVisible(false);
      const level=voiceLevel(s);rate=level.rateScale;if(!v8Diagnostic?.nativeDirect)video.playbackRate=rate;
      if(nativeMux){$('call').dataset.audioCodec='native-mux-aac';s.gain=volume=>s.player.level({volume,muted:modeMuted});s.gain(level.volume);}
      else{$('call').dataset.audioCodec=audio.software?'aac-wasm':'browser';voice=startNeuralVoice(audio.buffer,{...level,duration:audio.duration,onEnd:voiceEnded,onLevel:set=>{s.gain=set;},clearSourceBuffer:true});}
      if(!nativeMux&&!voice&&level.volume>0){playbackAbort.abort();gate?.stop();return;}
      gate?.started();$('call').dataset.audio=(nativeMux||voice)&&!modeMuted?'playing':'muted';
      $('call').dataset.speechRevision=phrase.revision??'r5';$('call').dataset.reply='cached';started=true;caption(phrase.text);
    }});
    // #146 keeps already-dispatched separate audio through its tail. In native mux, audio and
    // picture share the media clock; never start a second fallback after recorded playback begins.
    if(voice&&started){const remaining=1000*(audio.duration-voice.clock())/rate;await waitRecordedVoiceEnd(ended,s.abort.signal,remaining);}
    return started&&(ok||nativeMux||Boolean(voice));
  }finally{playbackAbort.abort();gate?.stop();voice?.cancel();voice=null;audio=null;s.gain=null;s.audio.delete(phrase.url);}
}
async function startPeer(s){
  if(SINGLE_MIRA_PORTRAIT)return;
  if(!pair||s.peer||s.connecting||session!==s)return;
  const selected=pair;
  s.connecting=selected;status('Під’єднуємо ПК…');
  try{
    const peer=await connectNeural(selected,s.id.startsWith('mira')?'mira':'mark',{
      signal:s.abort.signal,
      onLost(){if(session===s&&pair===selected){s.peer=null;clearRemote();s.remote?.(false);status('ПК недоступний · офлайн');}},
      onFirstFrame({id}){if(s.remoteId===id)s.remote?.(true);},
      onRenderError(id){if(s.remoteId===id)s.remote?.(false);}
    });
    if(session!==s||pair!==selected){peer.close();return;}
    s.peer=peer;
    if(!compact)await attachRemote(s);
    status(peer.mode==='neural'?'ПК під’єднано':'ПК під’єднано · тестовий режим');
  }catch{if(session===s&&pair===selected){s.peer?.close();s.peer=null;clearRemote();status('ПК недоступний · офлайн');}}
  finally{
    s.connecting=null;
    if(session===s&&pair!==selected)void startPeer(s);
  }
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
  try{
    if(compact)void attachRemote(s).catch(()=>off());
    const resultPromise=s.peer.speak(text,'uk',{signal:s.abort.signal,utteranceId:id}).catch(()=>null);
    const result=await Promise.race([resultPromise,decoded.then(ok=>ok?resultPromise:null)]);
    if(!result||!await decoded||session!==s||stream.readyState<2){void s.peer?.cancel(id).catch(()=>{});return false;}
    remoteVisible(true);caption(text);$('call').dataset.audio=stream.muted?'muted':'playing';
    await new Promise(resolve=>{
      const end=()=>{clearTimeout(timer);s.abort.signal.removeEventListener('abort',end);resolve();};
      const timer=setTimeout(end,result.durationMs+150);s.abort.signal.addEventListener('abort',end,{once:true});
    });
    return true;
  }finally{
    if(session===s){if(compact)clearRemote();else remoteVisible(false);}
    clearTimeout(timeout);s.abort.signal.removeEventListener('abort',off);s.remote=null;s.remoteId=null;
  }
}
// Watch the app's existing voice-start signal. Warm only an already selected,
// signed silent reaction, after real speech begins; never await the work.
function reactionTurn(s,key){
  const media=s.data?.assets[key],data=s.data,node=$('call');
  let voiceAt=null,audioState=null,closed=false,timer;
  const startedAt=performance.now();
  const enabled=!compact&&globalThis.__tykhoDisableReactionPrime!==true&&!navigator.connection?.saveData;
  if(!media||media.source!=='leonid-v4'||(!enabled&&typeof globalThis.__tykhoReactionProbe!=='function'))return null;
  const eligible=()=>!closed&&session===s&&s.data===data&&!s.abort.signal.aborted&&!gamePaused&&!document.hidden&&!photos.isOpen()&&node.dataset.screen==='active';
  const observer=new MutationObserver(()=>{
    const state=node.dataset.audio;
    if(voiceAt!==null||(state!=='playing'&&state!=='muted'))return;
    voiceAt=performance.now();audioState=state;observer.disconnect();
    if(enabled&&eligible())timer=setTimeout(()=>{
      if(!eligible())return;
      void clipReady(s,media).then(clip=>{if(eligible())s.player.prepareSilent(clip,{signal:s.abort.signal});}).catch(()=>{});
    },0);
  });
  const close=()=>{closed=true;observer.disconnect();clearTimeout(timer);s.abort.signal.removeEventListener('abort',close);};
  observer.observe(node,{attributes:true,attributeFilter:['data-audio']});
  s.abort.signal.addEventListener('abort',close,{once:true});
  return {close,enabled,details:()=>({firstSpeechDispatchMs:voiceAt===null?null:voiceAt-startedAt,audioState})};
}
async function speak(s,result){
  const text=warmMicClarification(result?.text,'uk');
  if(s.playing||session!==s||!text)return;
  s.playing=true;$('say').querySelector('button').disabled=true;
  delete $('call').dataset.speechRevision;
  const choosePack=data=>selectPreviewDialogueClip(data,text)?.clip;
  const mood=result.reaction?.mood;
  const reaction=result.intent==='goodbye'?'farewell':mood==='happy'?'smile':mood==='sad'?'empathy':null;
  const eligibleReaction=Boolean(reaction&&result.intent!=='greeting'&&!result.blocked);
  const turn=eligibleReaction?reactionTurn(s,reaction):null;
  let recordedPresented=false;
  const system=preferSystemVoice();
  const pairedFirst=system&&!modeMuted&&voiceLevel(s).volume>0&&preferPairedVoice()&&Boolean(s.peer)&&!result.blocked;
  try{
    if(result.blocked==='crisis'||result.blocked==='underage'){
      caption(text,{force:true});if(result.blocked==='underage')s.mic.stop();return;
    }
    if(pairedFirst&&await remoteSay(s,text))return;
    const match=selectPreviewDialogueClip(s.data,text);
    if(v8Diagnostic){$('call').dataset.diagnosticDialogue=JSON.stringify({intent:result.intent,text,exact:Boolean(match?.exact),clip:match?.clip?.id??null,night:s.night});}
    // A real local iOS voice can narrate uncached text, but cannot animate
    // this face. Prefer only the exact, verified mobile video + AAC pair.
    // Keep explicitly selected PC audio first and never hide a new model download.
    let triedRecorded=false;
    const nativeExact=Boolean(v8Diagnostic?.nativeDirect&&match?.exact&&match.clip.mobile&&match.clip.revision==='v8');
    const legacyExact=system&&compact&&match?.exact&&match.clip.mobile&&(match.clip.revision==='v3'||(v8Diagnostic&&match.clip.revision==='v8'))&&
      hasLocalUkrainianVoice()&&voiceContext()?.state==='running';
    // The existing recorded V8 pair needs no installed system voice. At the cold first greeting,
    // permit the already-primed context to resume while the current listening clip stays visible.
    if((nativeExact||legacyExact)&&!modeMuted&&voiceLevel(s).volume>0&&!result.blocked&&!result.renderedPhoto){
      triedRecorded=true;
      try{if(await localSay(s,match.clip,{boundedStart:true,startupBudgetMs:nativeExact&&match.clip.nativeMux?5200:undefined})){recordedPresented=true;return;}}catch{}
      if(session!==s||s.abort.signal.aborted)return;
      // A native speech timeout can be immediately followed by a reaction.
      // Do not open a speculative listening decoder that finally supersedes.
      if(!nativeExact)void startState(s,'listen',true);
    }
    if(system){
      if(session!==s||s.abort.signal.aborted)return;
      caption(text);
      $('call').dataset.reply='system';
      if(modeMuted||voiceLevel(s).volume===0){$('call').dataset.audio='muted';return;}
      const voiced=await playSystemVoice({text,signal:s.abort.signal,...voiceLevel(s),
        gender:s.dialogue.gender,onLevel:set=>{s.gain=set;},onStart:()=>{
          if(session!==s)return;
          $('call').dataset.audio='playing';
          $('call').dataset.voiceStarted=String(performance.now());
        }});
      if(voiced||session!==s||s.abort.signal.aborted)return;
    }
    // With no installed system voice, exact bundled audio or a paired PC
    // remains usable. Never download the browser model as a hidden fallback.
    const hit=triedRecorded?null:match?.clip;
    if(hit){
      const v3=verifiedV3Clip(s.v3Speech,hit);
      if(v3){
        try{if(await localSay(s,v3))return;}catch{}
        finally{
          // Keep the checked disk-cache pair for offline use, not a second
          // set of live video blobs and decoded buffers for the whole call.
          const pending=s.blobs.get(v3.url);
          s.blobs.delete(v3.url);s.audio.delete(v3.url);
          void pending?.then(v=>URL.revokeObjectURL(v.url),()=>{});
        }
        if(session!==s||s.abort.signal.aborted)return;
      }
      try{if(await localSay(s,hit))return;}catch{}
      if(s.data?.version>1){
        try{
          const sd=await loadPack(s,1);
          if(session!==s)return;
          const same=choosePack(sd);
          if(same&&await localSay(s,same)){return;}
        }catch{}
      }
    }
    if(!pairedFirst&&!result.blocked&&await remoteSay(s,text))return;
    if(session!==s)return;
    if(system){caption(text,{force:true});status('Український системний голос недоступний · субтитри працюють');return;}
    $('call').dataset.reply='piper';$('call').dataset.thinkStarted=String(performance.now());
    const voiced=await playPreviewPiper({text,cast:s.dialogue.gender,voiceStyle:result.reaction?.voiceStyle,
      signal:s.abort.signal,base,level:()=>voiceLevel(s),
      think:()=>startState(s,'think',true),listen:()=>startState(s,'listen',true),
      // The visible photograph is the turn's primary visual. Keep the real
      // acknowledgment audio, but don't repeatedly copy frames from its video.
      caption,canvas:result.renderedPhoto===true?null:$('mouth-motion'),getVideo:frontVideo,portrait:s.id,onGain:set=>s.gain=set,
      onVoice:()=>{if(session===s){$('call').dataset.audio=modeMuted?'muted':'playing';$('call').dataset.voiceStarted||=String(performance.now());}}
    });
    if(!voiced&&session===s){caption(text,{force:true});status('Голос ще недоступний · субтитри працюють');}
  }catch{
    if(session===s){caption(text,{force:true});status('Голос ще недоступний · субтитри працюють');}
  }finally{
    // Never use a silent motion asset in place of speech. Once the actual
    // recorded/Piper/PC audio finishes, use a short same-face reaction.
    turn?.close();
    if(session===s&&eligibleReaction&&(!v8Diagnostic?.nativeDirect||allowNativeReaction({reaction,recordedPresented,previous:s.lastNativeReaction,now:performance.now()}))&&(s.data?.assets[reaction]?.source==='leonid-v4'||v8Diagnostic&&s.data?.assets[reaction]?.source==='leonid-v8')){
      const notify=globalThis.__tykhoReactionProbe;
      const probe=observeNeuralReaction({
        notify:typeof notify==='function'?row=>notify({...row,...turn?.details()}):null,portrait:s.id,clip:reaction,
        signal:s.abort.signal,isCurrent:()=>session===s&&!gamePaused&&!photos.isOpen()&&$('call').dataset.screen==='active'});
      // An optional silent expression must not leave the composer locked if
      // CacheStorage or a superseded media request never settles in WebKit.
      const budget=recordedStart(s.abort.signal,2200);
      let shown=false;
      try{
        shown=await startState(s,reaction,true,probe,turn?.enabled===true&&!document.hidden&&!gamePaused&&!photos.isOpen(),budget);
        if(shown){
          if(v8Diagnostic?.nativeDirect)s.lastNativeReaction={key:reaction,at:performance.now()};
          budget.started();
          await new Promise(resolve=>{
            const finish=()=>{clearTimeout(timer);budget.signal.removeEventListener('abort',finish);resolve();};
            const timer=setTimeout(finish,700);
            if(budget.signal.aborted)finish();else budget.signal.addEventListener('abort',finish,{once:true});
          });
        }
      }finally{
        // Leave an already visible expression in place until the listening
        // clip replaces it. Unshown media must not arrive on the next turn.
        if(shown)budget.dispose();else budget.stop();
      }
    }
    s.playing=false;s.quietUntil=performance.now()+350;
    if(session===s){$('say').querySelector('button').disabled=false;$('call').dataset.audio='idle';void startState(s,'listen');}
  }
}
function stop(){
  const s=session;session=null;if(!s)return;
  s.ring?.();s.mic?.stop();s.abort.abort();s.aacDecoder?.close();s.aacDecoder=null;s.markFirstFrame?.();s.markListeningFrame?.();s.peer?.close();s.player.reset();s.singleClip?.close();
  for(const p of s.blobs.values())void p.then(v=>URL.revokeObjectURL(v.url),()=>{});
  s.blobs.clear();s.audio.clear();
  if(game.enabled)releaseVoiceContext();
  clearRemote();
  delete $('call').dataset.motionSource;delete $('call').dataset.audioCodec;
  delete $('call').dataset.cache;delete $('call').dataset.firstFrame;delete $('call').dataset.clip;delete $('call').dataset.audio;
  for(const key of ['pack','packVersion','videoResolution','reply','voiceCache','thinkStarted','voiceStarted','speechRevision'])delete $('call').dataset[key];
  $('mouth-motion').hidden=true;caption('');
}
function gameFallback(s){
  if(!game.enabled||fallbackSent||(s&&session!==s))return;
  fallbackSent=true;
  photos.dismiss();stop();setScreen('ended');
  game.send('fallback');
}
function gameSettings(){
  composer(false);photos.dismiss();game.send('settings');
}
async function loadPack(s,version,skipVariant){
  if(version===4)for(const {release,variant,grade} of mediaChoices){
    if(variant===skipVariant)continue;
    const proof=release.portraits?.[s.id];
    if(!proof||!/^[a-f0-9]{64}$/.test(proof.sha256)||!Number.isSafeInteger(proof.bytes)||proof.bytes<24||proof.bytes>48*1024)continue;
    try{
      const data=await loadNeuralManifest(s.id,{version,variant,base:new URL(release.path,base).href,
        fetcher:url=>cached(url.href,{bytes:proof.bytes,hash:proof.sha256,type:'application/json',signal:s.abort.signal})});
      return {...data,grade,variant};
    }catch(error){if(s.abort.signal.aborted)throw error;}
  }
  if(game.fallback3D)throw Error('Missing graded fallback media');
  // If neither signed handset tier can load, let the existing ladder go
  // to SD. Do not silently give an SE the ungraded 720p pack.
  if(version===4&&compact)throw Error('Missing handset media');
  return loadNeuralManifest(s.id,{version,base:mediaBase.href,fetcher:url=>cached(url.href)});
}
function setPack(s,data){
  s.data=data;
  $('call').dataset.pack=data.version>1?'hd':'sd';
  $('call').dataset.packVersion=String(data.version);
  $('call').dataset.videoResolution=data.width+'x'+data.height;
}
async function loadFallbackPack(s,version){
  for(const candidate of (game.fallback3D?[4]:compact?[4,1]:[4,2,1]).filter(n=>n<=version)){
    if(session!==s)break;
    try{return await loadPack(s,candidate);}catch{}
  }
  throw Error('Neural pack unavailable');
}
function choose(id){
 if(!ids.includes(id))return;
  stop();photos.reset();primeVoiceContext();
  const hour=new Date().getHours();
  const micSuspensions=new Set([...document.hidden?['hidden']:[],...gamePaused?['parent']:[]]);
  const s={id,abort:new AbortController(),blobs:new Map(),audio:new Map(),night:isNightCall(hour),selfie:{time:isNightCall(hour)?'dusk':'day',scene:null},selfieWarmTimes:new Set(),micSuspensions,dialogue:previewDialogue(id,{game:game.enabled})};
  s.firstFrame=new Promise(resolve=>{s.markFirstFrame=resolve;});
  s.listeningFrame=new Promise(resolve=>{s.markListeningFrame=resolve;});
  if(compact&&!v8Diagnostic){
    // A cold 3G first frame gets the link before the SW fetches optional
    // posters and shell assets. Existing offline caches remain available.
    const warmActive=()=>{if(session===s&&!s.abort.signal.aborted)return startOfflineService();};
    const deadline=setTimeout(warmActive,40_000);
    void s.listeningFrame.then(()=>{clearTimeout(deadline);return warmActive();});
  }
  const view={onFrame(clip){
    if(session!==s)return;
    if(!$('call').dataset.firstFrame){
      $('call').dataset.firstFrame=String(Math.round(performance.now()-s.answeredAt));
      if(game.enabled)game.send('first-frame');
    }
    $('call').dataset.clip=clip.id;
    $('call').dataset.motionSource=clip.source??'inal';
    s.markFirstFrame();
    if(clip.id==='listen')s.markListeningFrame();
  }};
  s.codedVideo=decoded;
  if(compact&&decoded)s.aacDecoder=createWasmAacDecoder(openCore);
  if(!compact)s.player=createNeuralPackPlayer(videos,view);
  else{
    const releaseRows=[],loopRecoveryRows=[];
    const legacy=createSingleNeuralPlayer(videos[0],{...view,releaseBoundary:v8Diagnostic?.releaseBoundary===true,loopRecovery:v8Diagnostic?.loopRecovery===true,onLoopRecovery:row=>{if(loopRecoveryRows.length>=128)loopRecoveryRows.shift();loopRecoveryRows.push(row);$('call').dataset.diagnosticLoopRecovery=JSON.stringify(loopRecoveryRows)},onReleaseBoundary:row=>{if(releaseRows.length>=128)releaseRows.shift();releaseRows.push(row);$('call').dataset.diagnosticReleaseBoundaries=JSON.stringify(releaseRows)}}),optimized=decoded?createPersistentH264Player(h264Canvas,view):null;
    function directBlobClip(clip){
      if(!clip.trackData)return clip;
      const url=URL.createObjectURL(new Blob([clip.trackData],{type:'video/mp4'}));
      let released=false;
      return {...clip,trackData:null,url,release(){if(!released){released=true;URL.revokeObjectURL(url);}}};
    }
    s.player={
      show(clip,options){
        if(v8Diagnostic&&v8Diagnostic.wasm&&!s.codedVideo){clip.release?.();return false;}
        if(!s.codedVideo||!clip.trackData)return legacy.show(directBlobClip(clip),options);
        if(stream.srcObject)clearRemote();
        return optimized.show(clip,{...options,onFail(error){
          s.codedVideo=false;optimized.reset();
          if(v8Diagnostic){options.onFail?.(error);return;}
          if(!error.started&&session===s&&!options.signal?.aborted&&legacy.show(directBlobClip(clip),options))return;
          options.onFail?.(error);
        }});
      },
      releaseClip(){optimized?.releaseClip();return legacy.reset();},
      reset(){optimized?.reset();legacy.reset();},
      hold(){optimized?.hold();legacy.hold();},
      level(options){legacy.level(options);},
      prepareSilent(){return false;},
    };
  }
  if(v8Diagnostic)s.singleClip=singleClipLease({native:!decoded,direct:v8Diagnostic.nativeDirect===true,detach:()=>s.player.releaseClip(),observe:n=>{$('call').dataset.videoSlots=String(n)},fetchBytes:async(media,signal)=>{
    if(disabledCompanionMedia(media.url))throw Error('Disabled portrait');
    const response=await fetch(media.url,{cache:'no-store',credentials:'same-origin',redirect:'error',signal});
    if(!response.ok)throw Error('Missing V8 media');
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength!==media.bytes)throw Error('V8 byte count');
    const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
    if(sha!==media.sha256||signal.aborted)throw Error('V8 integrity or superseded clip');
    return bytes;
  }});
  session=s;if(!v8Diagnostic)void warmSelfies(s);$('poster').src=poster(id);$('ring-name').textContent=$('call-name').textContent=names(id);
  $('call').dataset.portrait=id;$('call').dataset.callLight=s.night?'night':'normal';setScreen('incoming');
  s.ring=startIncomingRing();
  s.mic=previewMic({onState:micState,onWords:text=>reply(s,text),shouldIgnore:text=>s.playing||s.photoBusy||photos.isOpen()||$('memory-panel').open||performance.now()<(s.quietUntil??0)||!$('say').hidden||$('pairing').open||isRecentPreviewEcho(text,s.lastSpoken,s.quietUntil)});
  const preferred=neuralPackRevision();
  const fixture=v8Diagnostic?{...v8Diagnostic.pack,assets:Object.fromEntries(Object.entries(v8Diagnostic.pack.assets).map(([id,a])=>[id,{...a,id,source:'leonid-v8',url:new URL(v8Diagnostic.path+a.file,base).href}])),phrases:v8Diagnostic.pack.phrases.map(a=>({...a,mobile:true,revision:'v8',source:'v8-derivative',url:new URL(v8Diagnostic.path+a.file,base).href,audio:{...a.audio,type:'audio/mp4',url:new URL(v8Diagnostic.path+a.audio.file,base).href}}))}:null;
  s.ready=(fixture?Promise.resolve(fixture):loadFallbackPack(s,preferred)).then(data=>{
    if(session!==s)return;
    setPack(s,data);
    // Keep cold connection and visible states on R5; start optional metadata
    // only after the actual first frame. The warmed legacy pairs still cover
    // the whole call if V3 is unavailable or the network is slow.
    const meta=game.enabled&&!compact&&data.version===4&&!data.grade&&verifiedV3Meta(verifiedV3Release,s.id,base);
    if(meta)void s.firstFrame.then(async()=>{
      if(session!==s||s.data!==data||s.abort.signal.aborted)return;
      const response=await cached(meta.url,{...meta,signal:s.abort.signal});
      const speech=readVerifiedV3Speech(await response.json(),s.id,meta.url);
      if(session===s&&s.data===data&&!s.abort.signal.aborted)s.v3Speech=speech;
    }).catch(()=>{});
    const warmSelected=()=>{if(session===s&&s.data===data&&!s.abort.signal.aborted)
      cacheSelected(s,data,data.phrases.find(x=>x.id===(s.night?'intro-night':'intro-day')));};
    // Start the foreground first clip before mobile offline indexing. Cold
    // starts must not share the link with unrelated clip downloads.
    if(preferSystemVoice())void (compact?s.listeningFrame:s.firstFrame).then(warmSelected);else warmSelected();
    return data;
  }).catch(()=>{if(session===s){status('Пакет ще не завантажився');gameFallback(s);}});
}
if(!game.enabled&&SINGLE_MIRA_PORTRAIT){$('choose').querySelector('h1').textContent='Міра';$('choose').querySelector('header p:nth-of-type(2)').textContent='Відеодзвінок з Мірою · 18+.';}
if(!game.enabled)for(const id of ids){
  const btn=document.createElement('button');btn.className='face';btn.dataset.face=id;
  const photo=document.createElement('img');photo.src=poster(id);photo.alt='';
  const label=document.createElement('span');label.textContent=names(id);
  btn.append(photo,label);btn.onclick=()=>choose(id);$('faces').append(btn);
}
async function gameOpeningLoop(s){
  if(!game.enabled)return true;
  if(s.data?.assets.greet.source==='leonid-v4'&&await startState(s,'greet'))return session===s;
  if(await startState(s,'listen'))return session===s;
  if(session!==s)return false;
  if(v8Diagnostic){gameFallback(s);return false;}
  // A verified 720 manifest can still point at an unavailable opening clip.
  // The no-WebGL route retries graded 540 instead of the legacy ungraded art.
  const retries=game.fallback3D?(s.data?.variant==='mobile-720'?[4]:[]):(compact?[1]:[2,1]).filter(n=>n<s.data?.version);
  for(const revision of retries){
    try{
      const data=await loadPack(s,revision,game.fallback3D?s.data?.variant:undefined);
      if(game.fallback3D&&data.variant!=='mobile-540')break;
      if(session!==s)return false;
      setPack(s,data);s.cached=false;delete $('call').dataset.cache;
      cacheSelected(s,data,data.phrases.find(x=>x.id===(s.night?'intro-night':'intro-day')));
      if(await startState(s,'listen'))return session===s;
    }catch{}
  }
  gameFallback(s);return false;
}
$('answer').onclick=()=>{
  const s=session;if(!s)return;
  s.ring?.();primeVoiceContext();s.answeredAt=performance.now();
  setScreen('active');status(s.cached?packStatus(s.data):'Офлайн-кліпи');
  if(s.micSuspensions.size)s.resumeMic=true;else s.mic.start();
  void s.ready.then(async()=>{
    if(session!==s||!s.data)return;
    const greeting=s.dialogue.greeting(s.night);
    const match=selectPreviewDialogueClip(s.data,warmMicClarification(greeting?.text,'uk'));
    const directGreeting=Boolean(v8Diagnostic?.nativeDirect&&match?.exact&&match.clip.nativeMux&&!modeMuted&&voiceLevel(s).volume>0);
    // Cold exact AAC greeting is the first native clip; opening listen first
    // creates a second decoder handshake during the opening. The poster
    // keeps the same face visible until the initial video frame arrives.
    if(!directGreeting&&!await gameOpeningLoop(s))return;
    if(session!==s)return;
    if(v8Diagnostic)$('call').dataset.diagnosticOpening=directGreeting?'native-greeting-first':'listen-first';
    void speak(s,greeting);
    // Keep the first visible clip ahead of the optional model download.
    if(!preferSystemVoice())void preparePreviewVoice(base,s.abort.signal).then(ready=>{if(ready&&session===s)$('call').dataset.voiceCache='ready';},()=>{});
  });
  void startPeer(s);
};
async function reply(s,text){
  if(session!==s||!s?.data||!text||s.playing||s.photoBusy)return;
  s.lastInputAt=performance.now();
  caption('');
  if(!s.dialogue.check(text)&&photos.handles(text)){
    s.photoBusy=true;
    try{
      let renderedPhoto=false;
      const answer=await photos.request(s,text,{onShown:()=>{renderedPhoto=true;}});
      if(answer&&session===s)await speak(s,{text:answer,intent:'photo',renderedPhoto});
    }finally{s.photoBusy=false;}
    return;
  }
  $('call').removeAttribute('data-voice-started');
  void speak(s,s.dialogue.reply(text));
}
$('say').onsubmit=e=>{
  e.preventDefault();const s=session,input=e.target.querySelector('input'),text=input.value.trim();
  if(!s?.data||!text||s.playing)return;
  primeVoiceContext();if(!modeMuted&&stream.srcObject)setMute(false);
  input.value='';composer(false);reply(s,text);
};
for(const id of ['reject','end'])$(id).onclick=()=>{photos.dismiss();stop();setScreen('ended');};
$('back').onclick=()=>{if(game.enabled){gameSettings();return;}stop();photos.reset();setScreen('pick');};
$('again').onclick=()=>{
  if(game.enabled){if(game.authorized&&game.face)choose(game.face);return;}
  stop();photos.reset();setScreen('pick');
};
$('game-settings').onclick=gameSettings;
for(const id of ['game-rockets','game-ended-rockets'])$(id).onclick=()=>gameFallback(session);
$('memory').onclick=()=>{
  if(!session)return;
  menu(false);$('remember').checked=session.dialogue.enabled();$('memory-status').textContent='';$('memory-panel').showModal();
};
$('remember').onchange=()=>{session?.dialogue.setMemory($('remember').checked);};
$('forget').onclick=()=>{session?.dialogue.clear();$('memory-status').textContent='Пам’ять очищено';};
$('close-memory').onclick=()=>$('memory-panel').close();
$('mute').onclick=()=>{primeVoiceContext();setMute(!modeMuted);};
if(SINGLE_MIRA_PORTRAIT)$('pc').hidden=true;
$('pc').onclick=()=>{
  if(SINGLE_MIRA_PORTRAIT)return;
  menu(false);
  const input=$('pair-form').querySelector('input');
  if(pendingPairCode){input.value=pendingPairCode;pendingPairCode=undefined;}
  $('pair-error').textContent='';
  $('pairing').showModal();
};$('close').onclick=()=>$('pairing').close();
$('pair-form').onsubmit=e=>{
  e.preventDefault();if(SINGLE_MIRA_PORTRAIT)return;const input=e.target.querySelector('input');const next=parseNeuralPairing(input.value);input.value='';
  if(!next){$('pair-error').textContent='Невірний код. Скопіюй його з ПК.';return;}
  pair=next;$('pair-error').textContent='';$('pairing').close();
  if(session?.peer){session.peer.close();session.peer=null;clearRemote();}
  if(session)void startPeer(session);
};
function suspendMic(reason,suspend){
  const s=session;
  if(!s)return;
  if(suspend){
    s.micSuspensions.add(reason);
    if(s.mic.enabled()){s.resumeMic=true;s.mic.stop();}
  }else if(s.micSuspensions.delete(reason)&&!s.micSuspensions.size&&s.resumeMic&&$('call').dataset.screen==='active'){
    s.resumeMic=false;s.mic.start();
  }
}
document.addEventListener('visibilitychange',()=>{suspendMic('hidden',document.hidden);if(game.enabled)syncHandheld();});
if(game.enabled)addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==window.parent)return;
  if(event.data?.type==='tykho:video-pair-code'){
    if(!SINGLE_MIRA_PORTRAIT&&game.authorized&&typeof event.data.code==='string'&&parseNeuralPairing(event.data.code))pendingPairCode=event.data.code;
    return;
  }
  if(event.data?.type==='tykho:video-pause')gamePaused=true;
  else if(event.data?.type==='tykho:video-resume'){gamePaused=false;syncGameOutput();}
  else return;
  syncHandheld();suspendMic('parent',gamePaused);
});
function releasePage(){
  stop();photos.reset();
  const mouth=$('mouth-motion');mouth.width=0;mouth.height=0;
  if(game.enabled)releaseVoiceContext();
}
if(game.enabled)addEventListener('tykho:video-release',releasePage);
addEventListener('pagehide',releasePage);
addEventListener('pageshow',e=>{
  if(!e.persisted||session)return;
  if(game.enabled&&game.authorized&&game.face)choose(game.face);
  else if(!game.enabled)setScreen('pick');
});
if(game.enabled){
  document.documentElement.dataset.videoMode='game';
  $('choose').hidden=true;
  $('back').textContent='Налаштування гри';$('again').textContent='Подзвонити знову';
  $('game-settings').hidden=false;
  for(const id of ['game-rockets','game-ended-rockets'])$(id).hidden=game.fallback3D||!!SINGLE_MIRA_PORTRAIT;
  if(game.authorized&&game.face){
    syncGameOutput();
    addEventListener('storage',event=>{
      if(event.key==='tykho:call-output'||event.key===null)syncGameOutput();
    });
    choose(game.face);game.send('ready');
  }
  else gameFallback();
}

