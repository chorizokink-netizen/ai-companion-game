const root=new URL('./',location.href), key='tykho-preview:shell:'+root.pathname+':__BUILD__';
const files=__SHELL__;
const urls=new Set(files.map(x=>new URL(x,root).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('tykho-preview:shell:'+root.pathname+':')&&name!==key)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
  u.search='';u.hash='';
  const url=req.mode==='navigate'&&[root.pathname,root.pathname+'index.html'].includes(u.pathname)?root.href+'index.html':u.href;
  if(urls.has(url))event.respondWith(caches.open(key).then(cache=>cache.match(url)).then(response=>response??fetch(req)));
});
