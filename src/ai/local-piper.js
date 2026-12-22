import {getEnabledCompanionSex} from '../../shared/companions.mjs';
import {preferSystemVoice} from './web-voice-preference.mjs';
import {commonPiperKind,commonPiperPhrases} from './piper-chunks.mjs';
import {normalizePiperUkrainian} from './piper-uk-text.mjs';
import {choosePiperStyle,readPiperStyle} from './piper-style.mjs';
const greetings={
  female:new Map([['Привіт! Як до тебе звертатися?','day'],['Не спиться? Як до тебе звертатися?','night']]),
  male:new Map([['Привіт! Я Марко, а тебе як звати?','day'],['Не спиться? Я Марко, а тебе як звати?','night']]),
};

let worker, next=0;
const jobs=new Map(), warmed=new Map(), greetingCache=new Map();
const gender=getEnabledCompanionSex;
const baseUrl=()=>new URL(import.meta.env.BASE_URL,document.baseURI);
export const hasLocalPiper=()=>typeof Worker==='function'&&typeof document!=='undefined'
  &&!globalThis.window?.Capacitor?.isNativePlatform?.()&&!preferSystemVoice();
const cancelled=()=>new DOMException('Speech cancelled','AbortError');
function voiceCacheName(base){
  try{
    const id=JSON.parse(document.getElementById('boot-plan').textContent).voiceId;
    if(/^[a-f0-9]{20}$/.test(id))return 'tykho-voice:'+base.pathname+':'+id;
  }catch{}
}
function firstVisitVoiceCache(base){
  return navigator.serviceWorker?.controller?undefined:voiceCacheName(base);
}

function getWorker(){
  if(worker)return worker;
  const w=new Worker(new URL('./local-piper.worker.js',import.meta.url),{type:'module'});
  w.addEventListener('message',({data})=>{
    const job=jobs.get(data?.id);
    if(worker!==w||!job)return;
    if(data.wave instanceof ArrayBuffer&&data.wave.byteLength>=44&&typeof data.part==='string')
      job.chunk?.({wave:data.wave,text:data.part,source:'piper',index:data.index,style:data.style,gap:data.gap});
    else if(data.ok===true)job.finish();
    else if(data.ok===false)job.finish(new Error('Local Ukrainian speech unavailable'));
  });
  w.addEventListener('error',()=>{
    if(worker!==w)return;
    w.terminate();worker=undefined;warmed.clear();
    for(const job of jobs.values())job.finish(new Error('Local speech worker failed'));
  });
  worker=w;
  return w;
}

function request(type,cast,text,{signal,timeout=24_000,chunk,voiceStyle}={}){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(cancelled());
    const w=getWorker(), id=++next;
    const finish=(error,wave)=>{
      if(!jobs.delete(id))return;
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(wave);
    };
    const abort=()=>{try{w.postMessage({id,type:'cancel'})}catch{} finish(cancelled())};
    const timer=setTimeout(()=>{
      try{w.postMessage({id,type:'cancel'})}catch{}
      finish(new Error('Local speech timed out'));
    },timeout);
    jobs.set(id,{finish,chunk});
    signal?.addEventListener('abort',abort,{once:true});
    try{
      const base=baseUrl();
      w.postMessage({id,type,gender:cast,text,voiceStyle,baseUrl:base.href,voiceCache:firstVisitVoiceCache(base)});
    }
    catch(error){finish(error)}
  });
}

function greetingWave(cast,kind,variant='greeting'){
  const key=variant+'-'+cast+'-'+kind;
  if(!greetingCache.has(key)){
    const pending=(async()=>{
      const base=baseUrl(),url=new URL('voice/'+key+'.wav',base);
      const cacheName=firstVisitVoiceCache(base);
      const cache=cacheName?await globalThis.caches?.open(cacheName).catch(()=>null):null;
      const hit=await cache?.match(url.href).catch(()=>null);
      const reply=hit??await fetch(url,{redirect:'error',signal:AbortSignal.timeout(2500)});
      if(!reply.ok)throw Error('Local greeting unavailable');
      const copy=cache&&!hit&&/^audio\//i.test(reply.headers.get('content-type')||'')?reply.clone():null;
      const wave=await reply.arrayBuffer();
      if(copy&&wave.byteLength>=44&&wave.byteLength<=900_000)void cache.put(url.href,copy).catch(()=>{});
      return wave;
    })().then(wave=>{
      if(wave.byteLength<44||wave.byteLength>900_000)throw Error('Invalid local greeting');
      return wave;
    }).catch(error=>{greetingCache.delete(key);throw error});
    greetingCache.set(key,pending);
  }
  return greetingCache.get(key);
}

// Uses the same versioned Cache Storage / service-worker file path as greetings.
export function loadCallAcknowledgment(cast,id){return greetingWave(gender(cast),id,'ack')}

/** Fetch voice assets early, without starting inference before the first frame. */
export function prefetchLocalGreeting(companion,lang='uk',night=false,{engine=true}={}){
  if(lang!=='uk'||!hasLocalPiper())return;
  void greetingWave(gender(companion),night?'night':'day').catch(()=>{});
  if(!engine||warmed.has(gender(companion)))return;
  try{
    const base=baseUrl();
    getWorker().postMessage({type:'prefetch',baseUrl:base.href,voiceCache:firstVisitVoiceCache(base)});
  }catch{}
}

/** Prime the worker before the incoming screen without delaying Answer. */
export function prepareIncomingPiper(companion,lang='uk',{cacheOnly=false}={}){
  if(lang!=='uk'||!hasLocalPiper())return;
  if(!cacheOnly&&(companion==='male'||companion==='female')){warmLocalPiper(companion,lang);return}
  try{
    const base=baseUrl();
    performance.mark('tykho:piper-prepare-start',{detail:{cacheOnly}});
    getWorker().postMessage({type:'prepare',baseUrl:base.href,
      cacheOnly,voiceCache:cacheOnly?voiceCacheName(base):firstVisitVoiceCache(base)});
  }catch{}
}

/** Load one same-origin voice session asynchronously; never request or record speech here. */
export function warmLocalPiper(companion,lang='uk'){
  if(lang!=='uk'||!hasLocalPiper())return;
  const cast=gender(companion);
  void greetingWave(cast,'day').catch(()=>{});
  if(!warmed.has(cast)){
    performance.mark('tykho:piper-warm-start',{detail:{cast}});
    const warm=request('warm',cast,undefined,{timeout:60_000}).then(()=>{
      performance.mark('tykho:piper-warm-ready',{detail:{cast}});
    },()=>{warmed.delete(cast)});
    warmed.set(cast,warm);
    // Warm the tiny local acknowledgements without competing with initial ONNX download.
    void warm.then(()=>{
      for(const kind of Object.keys(commonPiperPhrases))
        if(kind!== (cast==='male'?'mira-farewell':'marko-farewell'))void greetingWave(cast,kind).catch(()=>{});
    });
  }
}

export async function streamLocalPiper(text,companion,signal,chunk,{voiceStyle,previewLease}={}){
  if(signal?.aborted)throw cancelled();
  const cast=gender(companion), normalized=normalizePiperUkrainian(text);
  const candidate=greetings[cast].get(text)??commonPiperKind(normalized);
  const kind=candidate===(cast==='male'?'mira-farewell':'marko-farewell')?null:candidate;
  if(kind){
    let wave;
    const pending=greetingWave(cast,kind);
    try{wave=await pending}catch{}
    finally{
      const key='greeting-'+cast+'-'+kind;
      if(previewLease&&greetingCache.get(key)===pending)greetingCache.delete(key);
    }
    if(signal?.aborted)throw cancelled();
    if(wave){chunk({wave,text:normalized,source:'bundled',index:0,style:readPiperStyle(voiceStyle)??choosePiperStyle(normalized),gap:0});return}
  }
  if(previewLease)return previewLease.synthesize({text,gender:cast,signal,chunk,voiceStyle,baseUrl:baseUrl().href});
  await request('synthesize',cast,text,{signal,chunk,voiceStyle});
}
