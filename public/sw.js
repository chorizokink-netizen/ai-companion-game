// Vite injects this metadata into dist/sw.js after building the release.
const release = /* RELEASE */ null;
const root = new URL('./', self.location.href);
const prefix = 'tykho-release:' + root.pathname + ':';
const cacheName = prefix + release.id;
const voicePrefix='tykho-voice:'+root.pathname+':';
const voiceCacheName=release.voiceId?voicePrefix+release.voiceId:null;

const avatarKey = new URL('.pwa-saved-avatar', root).href;
const migrationKey = new URL('.pwa-legacy-migrated', root).href;
const manifestUrl = new URL(release.manifestUrl, root).href;
const paths = ['index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'privacy.html', 'models/call-background.webp'];
const absolute = file => new URL(file, root).href;
const scripts = new Set(release.buildAssets.filter(path => path.endsWith('.js')));
const posters = new Set(Object.values(release.callPosters??{}));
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
  if(!avatar)return [];
  const models=avatar.rocketbox!==false&&release.rocketboxModels||release.callModels;
  if(models)return [models[avatar.gender==='male'?'male':'female']];
  const c=release.avatars[avatar.gender==='male'?'man':'woman'];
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
      if(response){avatar=await response.json();break}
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
  if(voiceCacheName){
    for(const key of await caches.keys())if(key!==voiceCacheName&&key.startsWith(voicePrefix))await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if(event.data?.type==='TYKHO_AVATAR'){
    const avatar=event.data.avatar;
    event.waitUntil((async()=>{
      const cache=await caches.open(cacheName);
      if(!avatar){await cache.delete(avatarKey);return}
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
  const model = isModel(url), background = backgrounds.has(path), poster = posters.has(path+url.search);
  const splash = !url.search && /^splash\/iphone-(?:13|se|se-1)\.png$/.test(path);
  const script = !url.search && scripts.has(path);
  if (url.href !== manifestUrl && !model && !poster && !splash && !script && !path.startsWith('assets/') && !paths.includes(path)) return;
  const rocketboxHash=release.rocketboxHashes?.[path+url.search];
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
    if ((model || background || poster || splash) && response.ok) {
      // Hand back the response without waiting on the disk write.
      const copy=response.clone();
      const write=(async()=>{
        if(rocketboxHash&&await digest(copy)!==rocketboxHash)return;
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
