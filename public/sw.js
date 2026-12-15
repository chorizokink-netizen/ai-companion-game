const CACHE='tykho-shell-v5';
const root=new URL('./',self.location.href);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{
 const page=await fetch(root,{cache:'reload'});if(!page.ok)throw Error('offline app shell');
 const html=await page.clone().text();await c.put(root,page);
 const files=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(a=>new URL(a[1],root)).filter(u=>u.origin===root.origin&&u.pathname.startsWith(root.pathname));
 await c.addAll([...new Set([...files.map(String),...['icon-512.png'].map(x=>new URL(x,root).href)])]);
 await self.skipWaiting();
})));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('tykho-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
 if(e.request.mode==='navigate'&&u.pathname!==root.pathname&&u.pathname!==new URL('index.html',root).pathname)return;
 e.respondWith(caches.open(CACHE).then(async c=>{
  if(e.request.mode==='navigate'){try{return await fetch(e.request)}catch{return await c.match(root)||Response.error()}}
  const hit=await c.match(e.request);
  if(hit)return hit;
  const r=await fetch(e.request);
  if(r.ok)await c.put(e.request,r.clone());
  return r;
 }));
});
