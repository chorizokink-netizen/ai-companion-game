import {getEnabledCompanionSex} from '../../shared/companions.mjs';
import {createPiperSession,synthesizePiper,PIPER_RUNTIME,PIPER_STEM,PIPER_MODEL} from './piper-wasm.mjs';
import {createPiperHeapMeter} from './piper-heap-meter.mjs';
const heapMeter=createPiperHeapMeter();
import {piperSegments} from './piper-chunks.mjs';
import {choosePiperStyle,piperStyle,piperSegmentStyle,readPiperStyle} from './piper-style.mjs';
import {normalizePiperUkrainian,accentPiperUkrainian} from './piper-uk-text.mjs';

let enginePromise=null,downloadPromise=null;
let assetRoot=null;
let queue=Promise.resolve();
const pending=new Map();
const probed=new Set();

function piperAssetRoot(baseUrl){
  const base=new URL(baseUrl);
  if(base.origin!==self.location.origin||!/^https?:$/.test(base.protocol)||
     base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/'))
    throw new Error('Invalid Ukrainian audio asset location');
  return {base,root:new URL('voice/',base).href};
}

function isVoiceCache(base,voiceCache){
  const prefix='tykho-voice:'+base.pathname+':';
  return typeof voiceCache==='string'&&voiceCache.startsWith(prefix)&&
    /^[a-f0-9]{20}$/.test(voiceCache.slice(prefix.length));
}

async function prepareEngine(baseUrl,voiceCache,cacheOnly,trackHeap){
  if(cacheOnly){
    // Share Rocketbox's asset budget: only prime when the entire heavy bundle is local.
    const {base,root}=piperAssetRoot(baseUrl);
    if(!isVoiceCache(base,voiceCache)||!await self.caches?.has(voiceCache))return;
    const cache=await self.caches.open(voiceCache);
    const files=[PIPER_MODEL,PIPER_STEM+'.onnx.json',PIPER_RUNTIME+'.wasm',PIPER_RUNTIME+'.mjs'];
    if(!(await Promise.all(files.map(file=>cache.match(new URL(file,root))))).every(response=>response?.ok))return;
  }
  await loadEngine(baseUrl,voiceCache,trackHeap);
}

function downloadAssets(baseUrl,voiceCache,previewAssets=false){
  const {base,root}=piperAssetRoot(baseUrl);
  if(downloadPromise&&assetRoot!==root)throw new Error('Ukrainian audio asset location changed');
  if(!downloadPromise){
    assetRoot=root;
    const asset=name=>new URL(name,root).href;
    // On the very first visit the call can appear before the SW takes control.
    // Fill its versioned cache directly for fixed model URLs in this case.
    const unclaimed=isVoiceCache(base,voiceCache)&&!self.navigator.serviceWorker?.controller;
    const previewKey=previewAssets&&base.pathname.endsWith('/video-mode/')?'tykho-preview:voice-v3:'+base.pathname:null;
    const cacheName=previewKey??(unclaimed?voiceCache:null);
    const cache=cacheName&&self.caches?self.caches.open(cacheName).catch(()=>null):Promise.resolve(null);
    const reader=async (name,cacheMode='default')=>{
      const request=new Request(asset(name),{mode:'same-origin',redirect:'error',cache:cacheMode});
      const storage=await cache;
      const hit=await storage?.match(request).catch(()=>null);
      if(hit?.ok)return hit;
      const response=await fetch(request);
      if(storage&&!previewKey&&response.status===200&&!(response.headers.get('content-type')??'').includes('text/html'))
        void storage.put(request,response.clone()).catch(()=>{});
      return response;
    };
    downloadPromise=(async()=>{
      const wasm=PIPER_RUNTIME+'.wasm',mjs=PIPER_RUNTIME+'.mjs';
      const binary=async name=>{
        const response=await reader(name);
        if(!response.ok)throw new Error('Ukrainian voice asset unavailable');
        return response.arrayBuffer();
      };
      // Download graph and WASM concurrently; the latter previously started
      // only once the much larger model had completed loading.
      const [model,config,wasmBytes]=await Promise.all([
        binary(PIPER_MODEL),
        reader(PIPER_STEM+'.onnx.json').then(response=>{
          if(!response.ok)throw new Error('Ukrainian voice config unavailable');
          return response.json();
        }),
        binary(wasm),
      ]);
      return {model,config,wasm:asset(wasm),mjs:asset(mjs),wasmBinary:new Uint8Array(wasmBytes),
        persistModule:()=>{if(unclaimed)void reader(mjs,'force-cache').catch(()=>{})}};
    })().catch(error=>{downloadPromise=null;assetRoot=null;throw error});
  }
  return downloadPromise;
}

function loadEngine(baseUrl,voiceCache,trackHeap=false){
  if(enginePromise)return enginePromise;
  enginePromise=downloadAssets(baseUrl,voiceCache,trackHeap).then(async({persistModule,...assets})=>{
    const tracking=trackHeap&&heapMeter.start();
    let engine;
    try{engine=await createPiperSession(assets);}finally{if(tracking)heapMeter.stop();}
    persistModule();
    downloadPromise=null;
    return engine;
  }).catch(error=>{enginePromise=null;probed.clear();throw error});
  return enginePromise;
}

self.onmessage=({data})=>{
  const {id,type,gender:requestedGender,text,baseUrl,voiceCache,cacheOnly}=data??{};
  const gender=getEnabledCompanionSex(requestedGender);
  if(type==='prepare'){
    // The session has one shared graph and does not need a selected speaker.
    void prepareEngine(baseUrl,voiceCache,cacheOnly===true,data.previewTrackHeap===true).catch(()=>{});
    return;
  }
  if(type==='prefetch'){
    // A regular Safari tab has no ring. Fetch early, but don't initialize
    // ONNX or run inference while the 3D scene prepares its first frame.
    try{if(!enginePromise)void downloadAssets(baseUrl,voiceCache).catch(()=>{})}catch{}
    return;
  }
  if(type==='cancel'){
    const job=pending.get(id);
    if(job)job.cancelled=true;
    return;
  }
  if((typeof id!=='string'&&typeof id!=='number')||pending.has(id)||
     !['warm','synthesize'].includes(type)||!['female','male'].includes(requestedGender))return;
  const job={cancelled:false};
  pending.set(id,job);
  queue=queue.then(async()=>{
    try{
      if(job.cancelled)return;
      const engine=await loadEngine(baseUrl,voiceCache,data.previewTrackHeap===true);
      if(job.cancelled)return;
      if(type==='warm'){
        if(!probed.has(gender)){
          await synthesizePiper(engine,'Так.',gender,()=>job.cancelled);
          probed.add(gender);
        }
        if(!job.cancelled)self.postMessage({id,ok:true});
        return;
      }
      const normalizedText=normalizePiperUkrainian(typeof text==='string'?text.slice(0,600):'');
      if(!normalizedText)throw new Error('Empty Ukrainian speech');
      const explicitStyle=readPiperStyle(data?.voiceStyle);
      const replyStyle=explicitStyle??choosePiperStyle(normalizedText);
      for(const [index,clip] of piperSegments(normalizedText).entries()){
        if(job.cancelled)return;
        const style=explicitStyle??piperSegmentStyle(clip.sentence,replyStyle);
        const part=clip.text;
        const wave=await synthesizePiper(engine,accentPiperUkrainian(part),gender,()=>job.cancelled,{style,trimLead:true});
        if(!job.cancelled)self.postMessage({id,wave,part,index,style,gap:clip.end?piperStyle(style).gap:0},[wave]);
        // Give the worker a turn to process a newer cancel message.
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(!job.cancelled)self.postMessage({id,ok:true,heapBytes:data.previewTrackHeap===true?heapMeter.bytes():null});
    }catch(error){
      if(!job.cancelled)self.postMessage({id,ok:false,error:String(error?.message??'Ukrainian voice unavailable').slice(0,200)});
    }finally{pending.delete(id)}
  });
};
