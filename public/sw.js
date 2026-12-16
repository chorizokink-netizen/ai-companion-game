// Vite injects this metadata into dist/sw.js after building the release.
const release = /* RELEASE */ null;
const root = new URL('./', self.location.href);
const prefix = 'tykho-release:' + root.pathname + ':';
const cacheName = prefix + release.id;
const avatarKey = new URL('.pwa-saved-avatar', root).href;
const designKey = new URL('.pwa-room-design', root).href;
const petKey = new URL('.pwa-room-pet', root).href;
const migrationKey = new URL('.pwa-legacy-migrated', root).href;
const manifestUrl = new URL('models/manifest.json?v=24', root).href;
const paths = ['index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'privacy.html'];
const absolute = file => new URL(file, root).href;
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
  const sex=avatar.gender==='male'?'man':'woman';
  const c=release.avatars[sex];
  const hair=Object.hasOwn(c.hair,avatar.hair)?c.hair[avatar.hair]:undefined;
  const outfit=Object.hasOwn(c.outfits,avatar.outfit)?c.outfits[avatar.outfit]:c.outfits[c.default.outfit];
  return [c.base,hair,outfit,c.outfits[release.call?.portraitOutfit],release.call?.details?.[sex],release.call?.expressions?.[sex],release.call?.surfaces?.[sex],sex==='man'?release.call?.browFibres:undefined,...(release.call?.shared??[]),avatar.customFace===true?release.customFace:undefined,avatar.mature===true?release.maleAgeTexture:undefined].filter(Boolean);
}
const knownPet=coat=>['ginger','gray','black-white'].includes(coat);
function petModels(coat){
  return knownPet(coat)?[release.pet,release.roomDecor?.['cat-bed']].filter(Boolean):[];
}
function designModels(design){
  if(!design)return [];
  const styles=release.roomStyles??{}, decor=release.roomDecor??{};
  return [Object.hasOwn(styles,design.style)?styles[design.style]:undefined,
    ...(Array.isArray(design.decor)?design.decor.filter(id=>Object.hasOwn(decor,id)).map(id=>decor[id]):[])].filter(Boolean);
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
    let avatar, design, coat;
    for(const key of prior){
      const priorCache=await caches.open(key);
      const [savedAvatar,savedDesign,savedPet]=await Promise.all([priorCache.match(avatarKey),priorCache.match(designKey),priorCache.match(petKey)]);
      if(!avatar&&savedAvatar)avatar=await savedAvatar.json();
      if(!design&&savedDesign)design=await savedDesign.json();
      if(coat===undefined&&savedPet)coat=await savedPet.json();
      if(avatar&&design&&coat!==undefined)break
    }
    const [page, manifest] = await Promise.all([
      checked(absolute('index.html'), release.shellHash),
      checked(manifestUrl, release.manifestHash)
    ]);
    const html = await page.clone().text();
    const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map(match => new URL(match[1], root)).filter(inScope).map(url => url.href);
    const shell = [...new Set([...files, ...paths.slice(1).map(absolute), ...release.buildAssets.map(absolute)])];
    // This cache isn't used until the complete install finishes; model and
    // shell failures leave the previous version working.
    await Promise.all([
      cache.put(root.href, page),
      cache.put(manifestUrl, manifest),
      ...shell.map(async url => cache.put(url, await checked(url))),
      cacheModels(cache,prior,[...release.minimalModels,...avatarModels(avatar),...(!release.call?[...designModels(design),...petModels(coat)]:[])]),
      ...(avatar?[cache.put(avatarKey,new Response(JSON.stringify(avatar)))]:[]),
      ...(design?[cache.put(designKey,new Response(JSON.stringify(design)))]:[]),
      ...(coat!==undefined?[cache.put(petKey,new Response(JSON.stringify(knownPet(coat)?coat:null)))]:[])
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
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if(event.data?.type==='TYKHO_PET'){
    const coat=event.data.coat;
    // The game, not registration, fetches the cat upon opt-in.
    event.waitUntil(caches.open(cacheName).then(cache=>
      cache.put(petKey,new Response(JSON.stringify(knownPet(coat)?coat:null)))).catch(()=>{}));
    return;
  }
  if(event.data?.type==='TYKHO_ROOM_DESIGN'){
    const design=event.data.roomDesign;
    // The renderer requests only those packs the user actually chooses;
    // the worker just remembers which selected packs to retain on updates.
    event.waitUntil(caches.open(cacheName).then(cache=>design?
      cache.put(designKey,new Response(JSON.stringify(design))):cache.delete(designKey)).catch(()=>{}));
    return;
  }
  if(event.data?.type==='TYKHO_AVATAR'){
    const avatar=event.data.avatar;
    event.waitUntil((async()=>{
      const cache=await caches.open(cacheName);
      if(!avatar){await cache.delete(avatarKey);return}
      // Data stays in this origin's Cache Storage, not on the server.
      await cache.put(avatarKey,new Response(JSON.stringify(avatar)));
      await cacheModels(cache,[],avatarModels(avatar));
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
  if (event.request.mode === 'navigate' && (path === '' || path === 'index.html')) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(root.href) || fetch(event.request)));
    return;
  }
  // Serve other cached pages (like privacy.html) as themselves, never the game.
  // Other origin paths and game/server API traffic are never cached.
  if (url.href !== manifestUrl && !isModel(url) && !path.startsWith('assets/') && !paths.includes(path)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (isModel(url) && response.ok) {
      try { await cache.put(event.request, response.clone()); } catch { /* quota: stay playable online */ }
    }
    return response;
  })());
});
