// Vite injects this metadata into dist/sw.js after building the release.
const release = /* RELEASE */ null;
const root = new URL('./', self.location.href);
const prefix = 'tykho-release:' + root.pathname + ':';
const cacheName = prefix + release.id;
const voicePrefix='tykho-voice:'+root.pathname+':';
const voiceCacheName=release.voiceId?voicePrefix+release.voiceId:null;
const brains=Object.values(release.brainModel??{});
const brainPrefix='tykho-brain:'+root.pathname+':';
const brainCacheName=brain=>brainPrefix+brain.id;
const brainRuntimePrefix='tykho-brain-runtime:'+root.pathname+':';
const brainRuntimeCache=brain=>brainRuntimePrefix+brain.runtimeId;
const brainDownloads=new Map();
const markoEnabled=release.enabledCompanionIds?.includes('marko') ?? true;
const disabledAvatar=avatar=>!markoEnabled && [avatar?.gender,avatar?.id,avatar?.character,avatar?.portrait].some(value=>
  typeof value==='string' && /^(male|man|mark|marko(?:-[1-3])?)$/i.test(value));

const avatarKey = new URL('.pwa-saved-avatar', root).href;
const migrationKey = new URL('.pwa-legacy-migrated', root).href;
const manifestUrl = new URL(release.manifestUrl, root).href;
const paths = ['index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'privacy.html', 'gemma-model-notice.txt', 'models/call-background.webp'];
const absolute = file => new URL(file, root).href;
const scripts = new Set(release.buildAssets.filter(path => path.endsWith('.js')));
const posters = new Set(Object.values(release.callPosters??{}));
const fabrics = new Set(Object.values(release.rocketboxTopTextures??{}));
const backgrounds = new Set(paths.filter(path => path.endsWith('.webp')));
const modelHash = url => {
  const key=url.href.slice(root.href.length);
  return Object.hasOwn(release.modelHashes,key) ? release.modelHashes[key] : undefined;
};
const isModel = url => Boolean(modelHash(url));
const inScope = url => url.origin === root.origin && url.pathname.startsWith(root.pathname);
const digest = async response => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()))].map(x => x.toString(16).padStart(2,'0')).join('');

async function checked(request, hash) {
  const response = await fetch(request, {cache:'reload'});
  if (!response.ok || (hash && await digest(response) !== hash)) throw Error('Incomplete PWA release');
  return response;
}
async function previousModel(keys, request, hash) {
  for (const key of keys) {
    const response = await (await caches.open(key)).match(request);
    if (response?.ok && await digest(response) === hash) return response;
  }
}
function avatarModels(avatar){
  if(!avatar||disabledAvatar(avatar))return [];
  const models=avatar.rocketbox!==false&&release.rocketboxModels||release.callModels;
  if(models)return [models[avatar.gender==='male'?'male':'female']].filter(Boolean);
  const c=release.avatars[avatar.gender==='male'?'man':'woman'];
  if(!c)return [];
  const hair=Object.hasOwn(c.hair,avatar.hair)?c.hair[avatar.hair]:undefined;
  const outfit=Object.hasOwn(c.outfits,avatar.outfit)?c.outfits[avatar.outfit]:c.outfits[c.default.outfit];
  return [c.base,hair,outfit].filter(Boolean);
}
async function cacheModels(cache,prior,paths){
  await Promise.all([...new Set(paths)].map(async path=>{
    const url=absolute(path),hash=release.modelHashes[path];
    if(!hash)throw Error('Missing model checksum');
    if(!await cache.match(url))await cache.put(url,await previousModel(prior,url,hash)||await checked(url,hash));
  }));
}
// The weights never enter the PWA installation transaction. Only a fixed,
// pinned allow-list can be loaded on the explicit local-brain warm path.
const brainPath=(brain,file)=>brain.prefix+brain.model+'/'+file;
async function brainEntriesPresent(cache,paths){
  const keys=new Set((await cache.keys()).map(request=>request.url));
  return paths.every(path=>keys.has(absolute(path)));
}
async function brainReady(brain){
  if(!await caches.has(brainCacheName(brain))||!await caches.has(brainRuntimeCache(brain)))return false;
  const [weights,runtime]=await Promise.all([caches.open(brainCacheName(brain)),caches.open(brainRuntimeCache(brain))]);
  return await brainEntriesPresent(weights,Object.keys(brain.files).map(file=>brainPath(brain,file)))
    &&await brainEntriesPresent(runtime,Object.keys(brain.runtimeAssets));
}
async function cacheBrain(brain,download){
  if(await brainReady(brain))return true;
  if(brainDownloads.has(brain.id))return download?brainDownloads.get(brain.id):false;
  if(!download&&(!await caches.has(brainCacheName(brain))||
     !await brainEntriesPresent(await caches.open(brainCacheName(brain)),Object.keys(brain.files).map(file=>brainPath(brain,file)))))return false;
  if(brainDownloads.has(brain.id))return download?brainDownloads.get(brain.id):false;
  const pending=(async()=>{
    const [weights,runtime]=await Promise.all([caches.open(brainCacheName(brain)),caches.open(brainRuntimeCache(brain))]);
    const deadline=AbortSignal.timeout(480_000);
    // Sequential model files avoid competing with the poster and renderer.
    for(const [file,size] of Object.entries(brain.files)){
      const key=absolute(brainPath(brain,file));
      if(await weights.match(key))continue;
      if(!download)return false;
      const link=new URL(brain.model+'/resolve/'+brain.revision+'/'+file,'https://huggingface.co/');
      const reply=await fetch(link,{mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:deadline});
      if(!reply.ok||reply.status!==200||!reply.body)throw Error('Incomplete local model file');
      // Check the decoded length even when the host changes transfer encoding.
      // Stream into Cache Storage without materializing a second copy in JS.
      let received=0;
      const verified=reply.body.pipeThrough(new TransformStream({
        transform(bytes,output){
          received+=bytes.byteLength;
          if(received>size)throw Error('Unexpected local model length');
          output.enqueue(bytes);
        },
        flush(){if(received!==size)throw Error('Incomplete local model file')},
      }));
      await weights.put(key,new Response(verified,{headers:{
        'content-type':file.endsWith('.json')?'application/json':'application/octet-stream',
        'content-length':String(size),
      }}));
    }
    for(const [path,hash] of Object.entries(brain.runtimeAssets)){
      const key=absolute(path);
      if(await runtime.match(key))continue;
      await runtime.put(key,await checked(key,hash));
    }
    return true;
  })().catch(()=>false).finally(()=>{brainDownloads.delete(brain.id)});
  brainDownloads.set(brain.id,pending);
  return pending;
}

function older(keys) {
  return keys.filter(key => key !== cacheName && (key.startsWith(prefix) || key.startsWith('tykho-shell-')));
}

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  try {
    const prior = older(await caches.keys());
    let avatar;
    for(const key of prior){
      const response=await (await caches.open(key)).match(avatarKey);
      if(response){const saved=await response.json();if(!disabledAvatar(saved))avatar=saved;break}
    }
    const [page, manifest] = await Promise.all([
      checked(absolute('index.html'), release.shellHash),
      checked(manifestUrl, release.manifestHash)
    ]);
    // The build enumerates its assets. Do not scrape HTML: the tiny inline
    // bootstrap contains JavaScript string templates that look like links.
    const shell = [...new Set([...paths.slice(1), ...release.buildAssets].map(absolute))];
    // This cache isn't used until the complete install finishes; model and
    // shell failures leave the previous version working.
    await Promise.all([
      cache.put(root.href, page),
      cache.put(manifestUrl, manifest),
      ...shell.map(async url => cache.put(url, await checked(url))),
      cacheModels(cache,prior,[...release.minimalModels,...avatarModels(avatar)]),
      ...(avatar?[cache.put(avatarKey,new Response(JSON.stringify(avatar)))]:[])
    ]);
    // Do not skipWaiting: a live session keeps its current release.
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  const old = older(await caches.keys());
  // Bring forward previously used hairstyles/outfits which have immutable
  // revisioned URLs. Do not copy an old HTML/manifest or unversioned assets.
  for (const key of old) {
    const prior = await caches.open(key);
    const requests = await prior.keys();
    if (key.startsWith('tykho-shell-') && requests.some(request => inScope(new URL(request.url)))) {
      try { await cache.put(migrationKey, new Response('1')); } catch { /* quota */ }
    }
    for (const request of requests) {
      if (!inScope(new URL(request.url)) || !isModel(new URL(request.url)) || await cache.match(request)) continue;
      const response = await prior.match(request);
      if (response?.ok) { try { await cache.put(request, response); } catch { /* quota */ } }
    }
    await caches.delete(key);
  }
  for(const key of await caches.keys())if(key!==voiceCacheName&&key.startsWith(voicePrefix))await caches.delete(key);
  if(!markoEnabled&&voiceCacheName&&await caches.has(voiceCacheName)){
    const voiceCache=await caches.open(voiceCacheName);
    const allowed=new Set(Object.keys(release.voiceAssets??{}).map(absolute));
    for(const request of await voiceCache.keys())if(!allowed.has(request.url))await voiceCache.delete(request);
  }
  if(!markoEnabled){
    const archived='tykho-preview:neural-media-graded-r5:'+root.pathname+'preview/neural/';
    if(await caches.has(archived))await caches.delete(archived);
    const video='tykho-preview:neural-media-graded-r5:'+root.pathname+'video-mode/';
    if(await caches.has(video)){
      const store=await caches.open(video);
      for(const request of await store.keys()){
        if(/(?:^|[\/-])marko(?=[\/.@-]|$)/i.test(new URL(request.url).pathname))await store.delete(request);
      }
    }
  }
  for(const key of await caches.keys()){
    if((key.startsWith(brainPrefix)&&!brains.some(brain=>key===brainCacheName(brain)))||
       (key.startsWith(brainRuntimePrefix)&&!brains.some(brain=>key===brainRuntimeCache(brain))))await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if(event.data?.type==='TYKHO_BRAIN_CACHE'){
    const port=event.ports[0];
    const brain=brains.find(model=>event.data.revision===model.id);
    if(!port||!brain||!event.source?.url||!inScope(new URL(event.source.url)))return;
    const task=cacheBrain(brain,event.data.download===true);
    event.waitUntil(task.then(ready=>port.postMessage({ready,revision:brain.id}),
      ()=>port.postMessage({ready:false,revision:brain.id})));
    return;
  }
  if(event.data?.type==='TYKHO_AVATAR'){
    const avatar=event.data.avatar;
    event.waitUntil((async()=>{
      const cache=await caches.open(cacheName);
      if(!avatar||disabledAvatar(avatar)){await cache.delete(avatarKey);return}
      // Data stays in this origin's Cache Storage, not on the server.
      await cache.put(avatarKey,new Response(JSON.stringify(avatar)));
      // A regular selection already fetches through this worker. When a new
      // controller takes over, warm the model only if its earlier fetch
      // bypassed this cache.
      if(event.data.warm!==false)await cacheModels(cache,[],avatarModels(avatar));
    })().catch(()=>{}));
    return;
  }
  if (event.data !== 'TYKHO_RELEASE' || !event.ports[0]) return;
  event.waitUntil(caches.open(cacheName).then(cache => cache.match(migrationKey)).then(legacy =>
    event.ports[0].postMessage({id:release.id, migrated:Boolean(legacy)})));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !inScope(url)) return;
  const path = url.pathname.slice(root.pathname.length);
  const brain=brains.find(model=>path.startsWith(model.prefix));
  if(brain&&!url.search){
    // The local engine can only read previously cached files. Never proxy an
    // arbitrary path, prompt, or implicit local miss to the model host.
    const file=path.slice((brain.prefix+brain.model+'/').length);
    const allowed=Object.hasOwn(brain.files,file)&&path===brainPath(brain,file);
    event.respondWith(allowed?caches.open(brainCacheName(brain)).then(cache=>cache.match(url.href))
      .then(reply=>reply??new Response(null,{status:404})):new Response(null,{status:404}));
    return;
  }
  const candidateRuntimes=brains.filter(model=>Object.hasOwn(model.runtimeAssets,path));
  if(!url.search&&candidateRuntimes.length){
    event.respondWith((async()=>{
      for(const model of candidateRuntimes){
        const name=brainRuntimeCache(model);
        if(await caches.has(name)){
          const reply=await (await caches.open(name)).match(url.href);
          if(reply)return reply;
        }
      }
      return new Response(null,{status:404});
    })());
    return;
  }
  if(voiceCacheName&&!url.search&&Object.hasOwn(release.voiceAssets??{},path)&&!event.request.headers.get('range')){
    const load=caches.open(voiceCacheName).then(async cache=>{
      const hit=await cache.match(event.request);
      if(hit)return {response:hit};
      const response=await fetch(event.request,{redirect:'error'});
      const mime=response.headers.get('content-type')||'';
      // Do not cache a hosting error page or a partial response.
      if(response.status===200&&!mime.includes('text/html')){
        return {response,write:cache.put(event.request,response.clone()).catch(()=>{})};
      }
      return {response};
    });
    event.waitUntil(load.then(({write})=>write,()=>{}));
    event.respondWith(load.then(({response})=>response,()=>new Response(null,{status:503})));
    return;
  }

  if (event.request.mode === 'navigate' && (path === '' || path === 'index.html')) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(root.href) || fetch(event.request)));
    return;
  }
  // Serve other cached pages (like privacy.html) as themselves, never the game.
  // Other origin paths and game/server API traffic are never cached.
  const model = isModel(url), background = backgrounds.has(path), poster = posters.has(path+url.search), fabric=fabrics.has(path+url.search);
  const splash = !url.search && /^splash\/iphone-(?:13|se|se-1)\.png$/.test(path);
  const script = !url.search && scripts.has(path);
  if (url.href !== manifestUrl && !model && !poster && !fabric && !splash && !script && !path.startsWith('assets/') && !paths.includes(path)) return;
  const rocketboxHash=release.rocketboxHashes?.[path+url.search];
  const roomHash=release.handheldRoomHashes?.[path+url.search];
  const bypass=Boolean(rocketboxHash&&event.request.cache==='reload');
  const cached = caches.open(cacheName).then(async cache => ({cache, hit:bypass?null:await cache.match(event.request)}));
  if (script) {
    // Only this release's hashed modules may revalidate. Stale JS serves
    // immediately; a failed/redirected refresh never replaces it.
    const refresh = cached.then(async ({cache,hit}) => {
      const response = await fetch(event.request, {cache:hit?'no-cache':'default',redirect:'error'});
      if (response.ok && /(?:java|ecma)script/i.test(response.headers.get('content-type')||'')) {
        try { await cache.put(event.request, response.clone()); } catch { /* quota */ }
      }
      return response;
    });
    event.waitUntil(refresh.then(()=>{},()=>{}));
    event.respondWith(cached.then(({hit}) => hit || refresh));
    return;
  }
  // The cast fallback is inline. Cache a selected wardrobe poster or iOS
  // launch image only after its first request, never prefetch the gallery.
  const lookup = cached.then(async ({cache,hit}) => {
    if (hit) return {response:hit};
    const response = await fetch(event.request);
    if ((model || background || poster || fabric || splash) && response.ok && (!fabric || /image\/webp/i.test(response.headers.get('content-type')||''))) {
      // Hand back the response without waiting on the disk write.
      const copy=response.clone();
      const write=(async()=>{
        const assetHash=rocketboxHash??roomHash;
        if(assetHash&&await digest(copy)!==assetHash)return;
        await cache.put(event.request,copy);
      })().catch(()=>{});
      return {response,write};
    }
    return {response};
  });
  event.waitUntil(lookup.then(({write})=>write,()=>{}));
  event.respondWith(lookup.then(({response})=>response));
});

// Evening reminders are emitted by the running app with opt-in permission.
// Notification taps reopen or focus the app without starting media capture.
self.addEventListener('notificationclick',event=>{
 if(event.notification.data?.kind!=='tykho-evening-call')return;
 event.notification.close();
 event.waitUntil((async()=>{
   const all=await clients.matchAll({type:'window',includeUncontrolled:true});
   const active=all.find(client=>inScope(new URL(client.url)));
   if(active){await active.focus();active.postMessage({type:'TYKHO_INCOMING_CALL'});return}
   const target=new URL('./',root);target.searchParams.set('incoming-call','1');
   await clients.openWindow(target.href);
 })());
});
