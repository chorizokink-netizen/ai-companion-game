/* Inlined into the classic service worker; not a separate network dependency. */
const neuralPackVersions=[1,2,3,4];
const neuralPackPath=version=>'neural-packs/v'+version+'/';
const neuralCachePrefix='tykho-neural-pack:'+root.pathname+':';
const neuralPackLimit=version=>version===4?32_000_000:version>1?8_000_000:10*1024*1024;
const neuralClipLimit=2*1024*1024;
const neuralManifestLimit=48*1024;
const neuralCacheSlots=2;
const neuralStates=['listen','think','greet','smile','empathy','farewell'];
const neuralPackId=/^(?:mira|marko)-[1-3]$/;
const neuralPackCatalog=version=>[release.neuralPackHashes,release.neuralPackHashesV2,release.neuralPackHashesV3,release.neuralPackHashesV4][version-1]??{};
const neuralCacheName=(id,version=1)=>neuralCachePrefix+'v'+version+':'+id+':'+neuralPackCatalog(version)[id];
const neuralAllowed=(id,version=1)=>neuralPackVersions.includes(version)&&typeof id==='string'&&neuralPackId.test(id)&&Object.hasOwn(neuralPackCatalog(version),id);
const neuralPath=(id,file,version=1)=>absolute(neuralPackPath(version)+id+'/'+file);
const neuralCompleteKey=(id,version)=>neuralPath(id,'__verified__',version);
const neuralJobs=new Map(), neuralBackgroundJobs=new Map(), neuralClipJobs=new Map();
let neuralTail=Promise.resolve();

function validateNeuralManifest(data,id,version=1,manifestBytes=0){
  const actor=id.startsWith('mira-')?'mira':'mark', [width,height]=version>1?[720,1280]:[360,640];
  if(data?.version!==version||data.portraitId!==id||data.actor!==actor||
     data.width!==width||data.height!==height||
     !Array.isArray(data.phrases)||data.phrases.length<20||data.phrases.length>(version===4?53:30)||(version===4&&data.phrases.length!==53)||
     !data.assets||Object.keys(data.assets).length!==neuralStates.length)
    throw Error('Unsupported portrait pack manifest');
  const files=new Set(), phraseIds=new Set();
  let total=version>1?manifestBytes:0, priorityBytes=total;
  const entries=[...neuralStates.map(state=>data.assets[state]),...data.phrases];
  for(const [index,entry] of entries.entries()){
    if(!entry||!/^[-a-z0-9]{1,48}\.mp4$/.test(entry.file??'')||files.has(entry.file)||
       !Number.isSafeInteger(entry.bytes)||entry.bytes<24||entry.bytes>neuralClipLimit||
       !/^[a-f0-9]{64}$/.test(entry.sha256??''))throw Error('Invalid portrait pack clip');
    files.add(entry.file);
    if(version===4&&(index<neuralStates.length+23?entry.tier!==undefined:entry.tier!=='background'))
      throw Error('Invalid portrait pack tier');
    total+=entry.bytes;
    if(version===4&&entry.tier!=='background'&&(priorityBytes+=entry.bytes)>12_000_000)
      throw Error('Portrait startup exceeds memory budget');
    if(total>neuralPackLimit(version))throw Error('Portrait pack exceeds memory budget');
    if(index>=neuralStates.length){
      if(!/^[-a-z0-9]{1,48}$/.test(entry.id??'')||phraseIds.has(entry.id)||
         typeof entry.text!=='string'||!entry.text.trim()||entry.text.length>180||
         !Array.isArray(entry.tags)||entry.tags.length>12||
         entry.tags.some(tag=>typeof tag!=='string'||tag.length>64))throw Error('Invalid portrait pack phrase');
      phraseIds.add(entry.id);
    }
  }
  return {entries,total,priorityBytes:version===4?priorityBytes:total};
}

async function verifiedNeuralBytes(url,{limit,hash,size,signal,mime,background=false}){
  const response=await fetch(url,{cache:'no-store',redirect:'error',signal,...(background?{priority:'low'}:{})});
  if(response.status!==200||!response.body||!mime.test(response.headers.get('content-type')??''))
    throw Error('Incomplete portrait pack resource');
  const reader=response.body.getReader(), chunks=[];
  let length=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>limit)throw Error('Oversized portrait pack resource');
      chunks.push(value);
    }
  }catch(error){try{await reader.cancel()}catch{} throw error}
  if(size!==undefined&&size!==length)throw Error('Incomplete portrait pack resource');
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength}
  const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
    .map(byte=>byte.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw Error('Portrait pack SHA-256 mismatch');
  return bytes;
}

async function trimNeuralPackCaches(keep,siblings=[]){
  const known=new Map(neuralPackVersions.flatMap(version=>Object.keys(neuralPackCatalog(version))
    .filter(id=>neuralAllowed(id,version)).map(id=>[neuralCacheName(id,version),{id,version}])));
  const others=[];
  for(const key of await caches.keys()){
    if(!key.startsWith(neuralCachePrefix)||key===keep)continue;
    const record=known.get(key);
    if(!record){await caches.delete(key);continue;}
    if(record.version>1){
      const cache=await caches.open(key);
      if(!await cache.match(neuralCompleteKey(record.id,record.version))){await caches.delete(key);continue;}
    }
    others.push(key);
  }
  // Evict only after a complete promotion. Prefer the selected portrait's
  // closest older verified revision (v2, then v1 when promoting v3).
  for(const key of siblings){
    const index=others.indexOf(key);
    if(index>=0){others.splice(index,1);others.push(key);}
  }
  while(others.length>neuralCacheSlots-(keep?1:0))await caches.delete(others.shift());
}

async function fillNeuralPack(id,version=1,background=false){
  const cacheKey=neuralCacheName(id,version);
  if(background&&!await caches.has(cacheKey))throw Error('Portrait starter unavailable');
  const cache=await caches.open(cacheKey);
  const manifestUrl=neuralPath(id,'manifest.json',version);
  const commit=async()=>{
    if(version>1)await cache.put(neuralCompleteKey(id,version),new Response('1'));
    const siblings=neuralPackVersions.filter(older=>older<version&&neuralAllowed(id,older))
      .map(older=>neuralCacheName(id,older));
    await trimNeuralPackCaches(cacheKey,siblings);
  };
  const complete=await cache.match(manifestUrl);
  if(background&&(!complete||!await cache.match(neuralCompleteKey(id,version))))
    throw Error('Portrait starter unavailable');
  const signal=AbortSignal.timeout(90_000);
  const bytes=complete?new Uint8Array(await complete.arrayBuffer()):await verifiedNeuralBytes(manifestUrl,{
    limit:neuralManifestLimit,hash:neuralPackCatalog(version)[id],signal,mime:/^(?:application\/json|text\/plain)\b/i
  });
  const layout=validateNeuralManifest(JSON.parse(new TextDecoder().decode(bytes)),id,version,bytes.byteLength);
  const entries=version===4?layout.entries.filter(entry=>(entry.tier==='background')===background):layout.entries;
  const total=background?layout.total-layout.priorityBytes:layout.priorityBytes;
  const existing=new Set((await cache.keys()).map(request=>request.url));
  if(complete&&entries.every(entry=>existing.has(neuralPath(id,entry.file,version)))){
    if(!background&&version>1&&!existing.has(neuralCompleteKey(id,version)))await commit();
    return {ok:true,bytes:total,alreadyCached:true};
  }
  // Keep the manifest offline once parsed. It lets a caller use a verified
  // listening clip while the remaining pack is still warming.
  if(!complete)await cache.put(manifestUrl,new Response(bytes,{
    headers:{'content-type':'application/json','content-length':String(bytes.byteLength)}
  }));
  // The vital first two states lead the queue. At most two small clips are
  // downloaded and SHA-256 checked at once, not the whole pack in memory.
  let index=0;
  const fill=async()=>{
    for(let i;(i=index++)<entries.length;){
      const {file,bytes:size,sha256}=entries[i],url=neuralPath(id,file,version);
      if(existing.has(url))continue;
      if(background&&!await caches.has(cacheKey))throw Error('Portrait starter evicted');
      const task=(async()=>{
        const body=await verifiedNeuralBytes(url,{limit:size,size,hash:sha256,signal,mime:/^video\/mp4\b/i,background});
        const response=new Response(body,{headers:{
          'content-type':'video/mp4','content-length':String(size),'accept-ranges':'bytes'
        }});
        await cache.put(url,response);
      })();
      neuralClipJobs.set(url,task);
      try{await task}finally{neuralClipJobs.delete(url)}
    }
  };
  const fills=await Promise.allSettled(background?[fill()]:[fill(),fill()]);
  if(fills.some(result=>result.status==='rejected'))throw Error('Portrait pack download incomplete');
  if(!background)await commit();
  return {ok:true,bytes:total,alreadyCached:false};
}

function queueNeuralPack(id,version=1,background=false){
  // Backward clients used one argument. Accept only cataloged path versions.
  if(!neuralAllowed(id,version)||(background&&version!==4))return Promise.resolve({ok:false,bytes:0,error:'unsupported'});
  const cacheKey=neuralCacheName(id,version);
  if(background){
    if(neuralBackgroundJobs.has(cacheKey))return neuralBackgroundJobs.get(cacheKey);
    // Finish this portrait's starter first, but do not tie up the global
    // startup queue with 30 deprioritized clips.
    const extra=queueNeuralPack(id,version).then(result=>
      result.ok?fillNeuralPack(id,version,true):result
    ).catch(()=>({ok:false,bytes:0,error:'unavailable'}))
      .finally(()=>neuralBackgroundJobs.delete(cacheKey));
    neuralBackgroundJobs.set(cacheKey,extra);
    return extra;
  }
  if(neuralJobs.has(cacheKey))return neuralJobs.get(cacheKey);
  const next=neuralTail.then(async()=>{
    try{return await fillNeuralPack(id,version)}
    catch{
      // Failed HD never evicts an older verified pack or becomes an upgrade target.
      // A partial legacy v1 remains resumable only when it fits the old slot cap.
      try{
        const keys=(await caches.keys()).filter(key=>key.startsWith(neuralCachePrefix));
        if(version===1&&keys.length>neuralCacheSlots)await caches.delete(cacheKey);
        if(version>1&&await caches.has(cacheKey)){
          const cache=await caches.open(cacheKey);
          if(!await cache.match(neuralCompleteKey(id,version)))await caches.delete(cacheKey);
        }
      }catch{/* Quota and cache backend errors are recoverable online. */}
      return {ok:false,bytes:0,error:'unavailable'};
    }
  }).finally(()=>neuralJobs.delete(cacheKey));
  neuralTail=next;
  neuralJobs.set(cacheKey,next);
  return next;
}

function neuralRange(value,length){
  const match=/^bytes=(\d*)-(\d*)$/.exec(value);
  if(!match||(!match[1]&&!match[2])||length<=0)return null;
  const a=match[1]?Number(match[1]):null,b=match[2]?Number(match[2]):null;
  if((a!==null&&!Number.isSafeInteger(a))||(b!==null&&!Number.isSafeInteger(b)))return null;
  if(a===null)return b>0?[Math.max(0,length-b),length-1]:null;
  if(a>=length||(b!==null&&b<a))return null;
  return [a,Math.min(length-1,b??length-1)];
}

async function neuralCachedResponse(request,id,version=1){
  try{
    const pending=neuralClipJobs.get(request.url);
    if(pending)await pending.catch(()=>{});
    if(await caches.has(neuralCacheName(id,version))){
      const cache=await caches.open(neuralCacheName(id,version));
      const hit=await cache.match(request.url);
      if(hit){
        const range=request.headers.get('range');
        if(!range)return hit;
        const size=Number(hit.headers.get('content-length'));
        const bounds=neuralRange(range,size);
        if(!bounds)return new Response(null,{status:416,headers:{'content-range':'bytes */'+size}});
        const [start,end]=bounds;
        const data=(await hit.blob()).slice(start,end+1,hit.headers.get('content-type'));
        return new Response(data,{status:206,headers:{'content-type':data.type,'accept-ranges':'bytes',
          'content-range':'bytes '+start+'-'+end+'/'+size,'content-length':String(data.size)}});
      }
    }
  }catch{/* Cache eviction/quota failure must not block streaming online. */}
  return fetch(request);
}
