import {createPiperSession,synthesizePiper,PIPER_RUNTIME,PIPER_STEM} from './piper-wasm.mjs';
import {normalizePiperUkrainian} from './piper-uk-text.mjs';

let enginePromise=null;
let assetRoot=null;
let queue=Promise.resolve();
const pending=new Map();

function loadEngine(baseUrl,voiceCache){
  const base=new URL(baseUrl);
  if(base.origin!==self.location.origin||!/^https?:$/.test(base.protocol)||
     base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/'))
    throw new Error('Invalid Ukrainian audio asset location');
  const root=new URL('voice/',base).href;
  if(enginePromise&&assetRoot!==root)throw new Error('Ukrainian audio asset location changed');
  if(!enginePromise){
    assetRoot=root;
    const asset=name=>new URL(name,root).href;
    // On the very first visit the call can appear before the SW takes control.
    // Fill its versioned cache directly for fixed model URLs in this case.
    const cachePrefix='tykho-voice:'+base.pathname+':';
    const unclaimed=typeof voiceCache==='string'&&voiceCache.startsWith(cachePrefix)&&
      /^[a-f0-9]{20}$/.test(voiceCache.slice(cachePrefix.length))&&!self.navigator.serviceWorker?.controller;
    const cache=unclaimed&&self.caches?self.caches.open(voiceCache).catch(()=>null):Promise.resolve(null);
    const reader=async (name,cacheMode='default')=>{
      const request=new Request(asset(name),{mode:'same-origin',redirect:'error',cache:cacheMode});
      const storage=await cache;
      const hit=await storage?.match(request).catch(()=>null);
      if(hit?.ok)return hit;
      const response=await fetch(request);
      if(storage&&response.status===200&&!(response.headers.get('content-type')??'').includes('text/html'))
        void storage.put(request,response.clone()).catch(()=>{});
      return response;
    };
    enginePromise=(async()=>{
      const [model,config]=await Promise.all([
        reader(PIPER_STEM+'.onnx').then(response=>{
          if(!response.ok)throw new Error('Ukrainian voice model is unavailable');
          return response.arrayBuffer();
        }),
        reader(PIPER_STEM+'.onnx.json').then(response=>{
          if(!response.ok)throw new Error('Ukrainian voice config is unavailable');
          return response.json();
        }),
      ]);
      const wasm=PIPER_RUNTIME+'.wasm',mjs=PIPER_RUNTIME+'.mjs';
      const engine=await createPiperSession({model,config,wasm:asset(wasm),mjs:asset(mjs)});
      // ORT loaded its own runtime URLs. Use the already-warm HTTP cache
      // to promote them to persistent storage if the SW had not claimed us.
      if(unclaimed)void cache.then(storage=>storage&&Promise.all([reader(wasm,'force-cache'),reader(mjs,'force-cache')])).catch(()=>{});
      return engine;
    })().catch(error=>{enginePromise=null;assetRoot=null;throw error});
  }
  return enginePromise;
}

self.onmessage=({data})=>{
  const {id,type,gender,text,baseUrl,voiceCache}=data??{};
  if(type==='cancel'){
    const job=pending.get(id);
    if(job)job.cancelled=true;
    return;
  }
  if((typeof id!=='string'&&typeof id!=='number')||pending.has(id)||
     !['warm','synthesize'].includes(type)||!['female','male'].includes(gender))return;
  const job={cancelled:false};
  pending.set(id,job);
  queue=queue.then(async()=>{
    try{
      if(job.cancelled)return;
      const engine=await loadEngine(baseUrl,voiceCache);
      if(job.cancelled)return;
      if(type==='warm'){self.postMessage({id,ok:true});return}
      const normalizedText=normalizePiperUkrainian(typeof text==='string'?text.slice(0,600):'');
      if(!normalizedText)throw new Error('Empty Ukrainian speech');
      const wave=await synthesizePiper(engine,normalizedText,gender,()=>job.cancelled);
      if(!job.cancelled)self.postMessage({id,ok:true,wave,normalizedText},[wave]);
    }catch(error){
      if(!job.cancelled)self.postMessage({id,ok:false,error:String(error?.message??'Ukrainian voice unavailable').slice(0,200)});
    }finally{pending.delete(id)}
  });
};
