const greetings={
  female:new Map([['Привіт! Як до тебе звертатися?','day'],['Не спиться? Як до тебе звертатися?','night']]),
  male:new Map([['Привіт! Я Марко, а тебе як звати?','day'],['Не спиться? Я Марко, а тебе як звати?','night']]),
};

let worker, next=0;
const jobs=new Map(), warmed=new Map(), greetingCache=new Map();
const gender=companion=>companion==='male'?'male':'female';
const baseUrl=()=>new URL(import.meta.env.BASE_URL,document.baseURI);
export const hasLocalPiper=()=>typeof Worker==='function'&&typeof document!=='undefined'
  &&!globalThis.window?.Capacitor?.isNativePlatform?.();
const cancelled=()=>new DOMException('Speech cancelled','AbortError');
function firstVisitVoiceCache(base){
  if(navigator.serviceWorker?.controller)return undefined;
  try{
    const id=JSON.parse(document.getElementById('boot-plan').textContent).voiceId;
    if(/^[a-f0-9]{20}$/.test(id))return 'tykho-voice:'+base.pathname+':'+id;
  }catch{}
}


function getWorker(){
  if(worker)return worker;
  const w=new Worker(new URL('./local-piper.worker.js',import.meta.url),{type:'module'});
  w.addEventListener('message',({data})=>{
    if(worker!==w||!jobs.has(data?.id)||typeof data.ok!=='boolean')return;
    if(data.ok)jobs.get(data.id).finish(null,data.wave);
    else jobs.get(data.id).finish(new Error('Local Ukrainian speech unavailable'));
  });
  w.addEventListener('error',()=>{
    if(worker!==w)return;
    w.terminate();worker=undefined;warmed.clear();
    for(const job of jobs.values())job.finish(new Error('Local speech worker failed'));
  });
  worker=w;
  return w;
}

function request(type,cast,text,{signal,timeout=24_000}={}){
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
    jobs.set(id,{finish});
    signal?.addEventListener('abort',abort,{once:true});
    try{
      const base=baseUrl();
      w.postMessage({id,type,gender:cast,text,baseUrl:base.href,voiceCache:firstVisitVoiceCache(base)});
    }
    catch(error){finish(error)}
  });
}

function greetingWave(cast,kind){
  const key=cast+'-'+kind;
  if(!greetingCache.has(key)){
    const pending=(async()=>{
      const base=baseUrl(),url=new URL('voice/greeting-'+key+'.wav',base);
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

/** Warm only the small exact greeting while the first 3D frame is pending. */
export function prefetchLocalGreeting(companion,lang='uk',night=false){
  if(lang==='uk'&&hasLocalPiper())void greetingWave(gender(companion),night?'night':'day').catch(()=>{});
}

/** Load one same-origin voice session asynchronously; never request or record speech here. */
export function warmLocalPiper(companion,lang='uk'){
  if(lang!=='uk'||!hasLocalPiper())return;
  const cast=gender(companion);
  void greetingWave(cast,'day').catch(()=>{});
  if(!warmed.has(cast)){
    const warm=request('warm',cast,undefined,{timeout:60_000}).catch(()=>{warmed.delete(cast)});
    warmed.set(cast,warm);
  }
}

export async function synthesizeLocalPiper(text,companion,signal){
  if(signal?.aborted)throw cancelled();
  const cast=gender(companion), kind=greetings[cast].get(text);
  if(kind){
    try{
      const wave=await greetingWave(cast,kind);
      if(signal?.aborted)throw cancelled();
      return {wave,source:'bundled'};
    }catch{if(signal?.aborted)throw cancelled()}
  }
  const wave=await request('synthesize',cast,text,{signal});
  if(!(wave instanceof ArrayBuffer)||wave.byteLength<44)throw Error('Invalid local speech');
  return {wave,source:'piper'};
}
