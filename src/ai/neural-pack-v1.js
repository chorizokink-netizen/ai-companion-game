const versions={1:{width:360,height:640,limit:10*1024*1024},2:{width:720,height:1280,limit:8_000_000},3:{width:720,height:1280,limit:8_000_000},4:{width:720,height:1280,limit:32_000_000},8:{width:720,height:1280,limit:12_000_000}};
const packPath=version=>'neural-packs/v'+version+'/';
const messageFor=version=>'NEURAL_PACK_PREFETCH_V'+version;
const modes=['listen','think','smile','empathy','greet','farewell'];
const portraitId=/^(?:mira|marko)-[123]$/;
const mediaName=/^[a-z0-9][a-z0-9-]{0,55}\.mp4$/;
const digest=/^[a-f0-9]{64}$/;
export const neuralCacheSlot='tykho:video-cache-v1';
export const neuralPackMessage=messageFor(1);
const safeTag=/^[\p{L}\p{M}][\p{L}\p{M} -]{0,29}$/u;
const pendingPrefetch=new Map();
const manifests=new Map();

export function neuralCacheRequested(search=globalThis.location?.search,storage){
  const mode=new URLSearchParams(search??'').get('video');
  if(mode==='neural')return true;
  if(mode==='3d')return false;
  try{return (storage??globalThis.localStorage)?.getItem(neuralCacheSlot)==='on'}catch{return false;}
}
export function saveNeuralCacheMode(on,storage){
  try{(storage??globalThis.localStorage)?.setItem(neuralCacheSlot,on?'on':'off')}catch{}
}
export function neuralPortraitFor(gender,search=globalThis.location?.search){
  const prefix=gender==='male'?'marko':'mira';
  // An explicit preview can select any candidate. Never saves the owner's choice.
  const override=new URLSearchParams(search??'').get('portrait');
  return override&&portraitId.test(override)&&override.startsWith(prefix+'-')?override:prefix+'-1';
}
export function neuralPackRevision(search=globalThis.location?.search){
  const quality=new URLSearchParams(search??'').get('pack');
  return quality==='sd'?1:quality==='hd'?2:quality==='voice'?3:4;
}
function locationFor(id,version,base=import.meta.env?.BASE_URL??'/',origin=globalThis.location?.href){
  if(!portraitId.test(id)||!Object.hasOwn(versions,version))throw Error('Unknown portrait pack');
  return new URL(packPath(version)+id+'/',new URL(base,origin));
}
const shortText=x=>typeof x==='string'&&x.trim()&&x.length<=160;
function clip(raw,root){
  if(!raw||typeof raw.file!=='string'||!mediaName.test(raw.file)||!Number.isSafeInteger(raw.bytes)||raw.bytes<24||raw.bytes>2*1024*1024||
     typeof raw.sha256!=='string'||!digest.test(raw.sha256))throw Error('Bad neural clip');
  const durationMs=Number.isFinite(raw.durationMs)?raw.durationMs:undefined;
  if(durationMs!==undefined&&(durationMs<100||durationMs>15_000))throw Error('Bad neural duration');
  return {file:raw.file,url:new URL(raw.file,root).href,bytes:raw.bytes,sha256:raw.sha256,durationMs};
}
const v8StateKeys=Object.freeze([...modes,'quiet-laugh','surprise','nod','no','side-glance','yawn','night-listen','night-smile']);
const transitionKeys=['day-to-night','night-to-day'];
function readV8Manifest(data,id,root,manifestBytes,variant){
  const width=variant==='mobile-720'?720:variant==='mobile-540'?540:0;
  if(!width||!data||data.version!==8||!portraitId.test(id)||data.portraitId!==id||
     data.actor!==(id.startsWith('marko')?'mark':'mira')||
     data.width!==width||data.height!==width*16/9||!Array.isArray(data.phrases)||data.phrases.length>53)
    throw Error('Bad V8 neural manifest');
  const extra=transitionKeys.filter(key=>Object.hasOwn(data.assets??{},key));
  if(extra.length===1)throw Error('Incomplete V8 light transitions');
  const states=[...v8StateKeys,...extra];
  if(Object.keys(data.assets??{}).length!==states.length)throw Error('Bad V8 state inventory');
  const assets=Object.fromEntries(states.map(key=>{
    const raw=data.assets[key];
    if(raw?.voiced===true||raw?.audio!==undefined)throw Error('Voiced V8 state');
    const media=clip(raw,root);
    if(media.durationMs===undefined)throw Error('Missing V8 state duration');
    return [key,{...media,id:key,source:'leonid-v8'}];
  }));
  const phrases=data.phrases.map(raw=>{
    const {bytes,sha256}=raw?.audio??{};
    if(typeof raw?.id!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(raw.id)||!shortText(raw.text)||
       !Array.isArray(raw.tags)||raw.tags.length>16||raw.tags.some(tag=>typeof tag!=='string'||!safeTag.test(tag))||
       !Number.isSafeInteger(bytes)||bytes<1024||bytes>2*1024*1024||typeof sha256!=='string'||!digest.test(sha256))
      throw Error('Bad V8 voiced clip');
    const media=clip(raw,root);
    if(media.durationMs===undefined)throw Error('Missing V8 speech duration');
    return {...media,id:raw.id,text:raw.text,tags:raw.tags,revision:'v8',mobile:true,source:'v8-lipsync',
      ...(raw.tier==='background'?{tier:'background'}:{}),
      audio:{url:new URL(media.file.replace(/\.mp4$/,'.m4a'),root).href,bytes,sha256,type:'audio/mp4'}};
  });
  const files=new Map();
  for(const entry of [...Object.values(assets),...phrases]){
    const old=files.get(entry.file);
    if(old){
      if(!['farewell:nod','nod:farewell'].includes(old.id+':'+entry.id)||old.audio||entry.audio||
         old.sha256!==entry.sha256||old.bytes!==entry.bytes||old.durationMs!==entry.durationMs)
        throw Error('Duplicate V8 clip');
    }else files.set(entry.file,entry);
  }
  if(new Set(phrases.map(x=>x.id)).size!==phrases.length||
     [...files.values()].reduce((sum,x)=>sum+x.bytes+(x.audio?.bytes??0),manifestBytes)>12_000_000)
    throw Error('Bad V8 neural pack size');
  return {version:8,portraitId:id,actor:data.actor,width,height:data.height,assets,phrases};
}
export function readNeuralManifest(data,id,root,version=1,manifestBytes=0,variant='standard'){
  if(version===8)return readV8Manifest(data,id,root,manifestBytes,variant);
  const mobile=variant==='mobile-540'||variant==='mobile-720';
  if(variant!=='standard'&&(!mobile||version!==4))throw Error('Unknown neural pack variant');
  const shape=mobile?(variant==='mobile-720'?{width:720,height:1280,limit:12_000_000}:{width:540,height:960,limit:12_000_000}):versions[version];
  if(!Object.hasOwn(versions,version)||!data||data.version!==version||!portraitId.test(id)||data.portraitId!==id||
     data.actor!==(id.startsWith('marko')?'mark':'mira')||
     data.width!==shape.width||data.height!==shape.height||
     !Array.isArray(data.phrases)||data.phrases.length<1||data.phrases.length>(version===4?53:30)||(version===4&&data.phrases.length!==53))throw Error('Bad neural manifest');
  const assets=Object.fromEntries(modes.map(key=>{
    if(version===4&&data.assets?.[key]?.tier!==undefined)throw Error('Bad neural state tier');
    const asset=data.assets?.[key];
    const visual=version===4&&['mira-1','marko-1'].includes(id)&&asset?.source==='leonid-v4'&&asset.voiced===false;
    return [key,{...clip(asset,root),id:key,...(visual?{source:'leonid-v4'}:{})}];
  }));
  const phrases=data.phrases.map((raw,index)=>{
    if(typeof raw?.id!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(raw.id)||!shortText(raw.text)||
       !Array.isArray(raw.tags)||raw.tags.length>16||raw.tags.some(tag=>typeof tag!=='string'||!safeTag.test(tag)))throw Error('Bad neural phrase');
    if(version===4&&((index<23&&raw.tier!==undefined)||(index>=23&&raw.tier!=='background')))
      throw Error('Bad neural phrase tier');
    let audio;
    if(mobile&&(raw.audio!==undefined||variant==='mobile-720')){
      const {bytes,sha256}=raw.audio??{};
      if(!Number.isSafeInteger(bytes)||bytes<1024||bytes>2*1024*1024||typeof sha256!=='string'||!digest.test(sha256))
        throw Error('Bad neural audio');
      audio={url:new URL(String(raw.file).replace(/\.mp4$/,'.m4a'),root).href,bytes,sha256,type:'audio/mp4'};
    }
    return {...clip(raw,root),id:raw.id,text:raw.text,tags:raw.tags,
      ...(mobile?{revision:'v3',mobile:true,...(audio?{audio}:{})}:{}),
      ...(version===4&&raw.tier==='background'?{tier:raw.tier}:{})};
  });
  const list=[...Object.values(assets),...phrases];
  if(new Set(list.map(x=>x.file)).size!==list.length||new Set(phrases.map(x=>x.id)).size!==phrases.length||
     list.reduce((sum,x)=>sum+x.bytes+(x.audio?.bytes??0),version>1?manifestBytes:0)>shape.limit)throw Error('Bad neural pack size');
  if(version===4&&list.filter(x=>x.tier!=='background').reduce((sum,x)=>sum+x.bytes,manifestBytes)>12_000_000)
    throw Error('Bad neural startup pack size');
  return {version,portraitId:id,actor:data.actor,width:data.width,height:data.height,assets,phrases};
}
export function loadNeuralManifest(id,options={}){
  const version=options.version??1;
  const root=locationFor(id,version,options.base,options.origin);
  const key=root.href;
  if(manifests.has(key))return manifests.get(key);
  const task=(async()=>{
    const result=await (options.fetcher??fetch)(new URL('manifest.json',root),{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(4500)});
    if(!result.ok)throw Error('Neural manifest unavailable');
    const data=await result.text();
    const manifestBytes=new TextEncoder().encode(data).length;
    if(manifestBytes>48*1024)throw Error('Neural manifest too large');
    return readNeuralManifest(JSON.parse(data),id,root,version,manifestBytes,options.variant);
  })().catch(error=>{manifests.delete(key);throw error});
  manifests.set(key,task);
  return task;
}
export async function loadBestNeuralManifest(id,options={}){
  const newest=options.version??neuralPackRevision();
  if(!Number.isInteger(newest)||!Object.hasOwn(versions,newest))throw Error('Unknown portrait pack revision');
  for(let version=newest;version>=1;version--){
    try{return await loadNeuralManifest(id,{...options,version});}
    catch(error){if(version===1)throw error;}
  }
}
export function forgetNeuralManifest(id,version=1){
  manifests.delete(locationFor(id,version).href);
}
export function prefetchNeuralPack(id,{version=1,background=false,navigator:nav=globalThis.navigator,Channel=globalThis.MessageChannel,timeoutMs=90_000}={}){
  if(!portraitId.test(id)||!Object.hasOwn(versions,version)||!nav?.serviceWorker||typeof Channel!=='function'||nav.connection?.saveData)return Promise.resolve(false);
  // Each revision has a distinct wire type: an older active worker cannot
  // preload a different revision during a release update.
  if(background&&version!==4)return Promise.resolve(false);
  const type=background?'NEURAL_PACK_PREFETCH_V4_BACKGROUND':messageFor(version),key=type+':'+id;
  if(pendingPrefetch.has(key))return pendingPrefetch.get(key);
  const workers=nav.serviceWorker;
  const task=new Promise(resolve=>{
    let timer,port,done=false;
    const finish=value=>{
      if(done)return;
      done=true;clearTimeout(timer);workers.removeEventListener?.('controllerchange',send);port?.close();resolve(value);
    };
    const send=()=>{
      const worker=workers.controller;
      if(!worker||port||done)return;
      const channel=new Channel();
      port=channel.port1;
      port.onmessage=({data})=>{
        if(data?.type!==type||data.portraitId!==id)return;
        if(data.ok)globalThis.performance?.mark?.(background?'tykho:neural-pack-background-prefetched':'tykho:neural-pack-prefetched',
          {detail:{portraitId:id,version,bytes:data.bytes??0,alreadyCached:!!data.alreadyCached}});
        finish(data.ok===true);
      };
      try{worker.postMessage({type,portraitId:id},[channel.port2]);}
      catch{channel.port2.close();finish(false);}
    };
    timer=setTimeout(()=>finish(false),timeoutMs);
    workers.addEventListener?.('controllerchange',send);
    send();
    // The usual PWA update waits for the first 3D frame. In an explicitly
    // requested cached-video call that frame might never mount, so bootstrap
    // the same controller while ringing (after consent, production web only).
    if(!workers.controller&&import.meta.env?.PROD&&!globalThis.Capacitor?.isNativePlatform?.()){
      const swUrl=new URL('sw.js',new URL(import.meta.env.BASE_URL,globalThis.location.href));
      void workers.getRegistration(swUrl.href).then(registration=>{
        if(!registration&&!done)return workers.register(swUrl.href,{updateViaCache:'none'});
      }).then(send,()=>{});
    }
  }).finally(()=>pendingPrefetch.delete(key));
  pendingPrefetch.set(key,task);
  return task;
}
function normalized(text){
  return typeof text==='string'?text.normalize('NFC').toLocaleLowerCase('uk')
    .replace(/['’ʼ]/gu,'’').replace(/[^\p{L}\p{N}’\s]/gu,' ').trim().replace(/\s+/gu,' '):'';
}
const semantic=[
  ['greet',/(?:^| )(?:привіт|вітаю|здоровенькі|добрий день|доброго ранку|добрий вечір)(?: |$)/u],
  ['empathy',/(?:^| )(?:мені (?:так )?шкода|співчуваю|важкий день|складний день|це важко|тобі важко)(?: |$)/u],
  ['farewell',/(?:^| )(?:до (?:нової )?зустрічі|прощавай|побачимось|побачимося|бувай|надобраніч|на добраніч)(?: |$)/u],
  ['positive',/(?:^| )(?:класно|чудово|супер|як гарно|приємно|радий за тебе|рада за тебе)(?: |$)/u],
];
const stopWords=new Set('а і й я ти це так на у в до за як щоб мене мені тобі тебе ми з зі із та ну просто дуже ще'.split(' '));
const negative=s=>s.split(' ').some(word=>['не','ні','ані','ніколи','нехай'].includes(word));

export function pickNeuralClip(manifest,text,lang,{near=false}={}){
  if(lang!=='uk'||!manifest||!shortText(text))return null;
  const key=normalized(text);
  // A repeated question and a statement are not always interchangeable.
  const question=s=>/\?\s*$/u.test(s);
  for(const entry of manifest.phrases)
    if(key===normalized(entry.text)&&question(text)===question(entry.text))return {clip:entry,exact:true};
  if(!near||negative(key)||question(text))return null;
  const words=new Set(key.split(' ').filter(x=>x.length>2&&!stopWords.has(x)));
  const tone=semantic.find(([,regex])=>regex.test(key))?.[0];
  let best=null,high=0;
  for(const entry of manifest.phrases){
    // Longer authored v4 lines may carry specific facts or intent even when
    // isolated words match. Use them only through the exact match above.
    if(entry.tier==='background')continue;
    const sample=normalized(entry.text);
    if(question(entry.text)||negative(sample))continue;
    const other=new Set(sample.split(' ').filter(x=>x.length>2&&!stopWords.has(x)));
    const common=[...other].filter(word=>words.has(word)).length;
    const tag=tone&&entry.tags.includes(tone);
    const shared=common>=2&&common/Math.max(1,other.size)>=.5;
    if(!shared&&!tag)continue;
    const score=(tag?1:0)+(common/Math.max(words.size,other.size,1));
    if(score>high){high=score;best=entry;}
  }
  return best?{clip:best,exact:false}:null;
}
