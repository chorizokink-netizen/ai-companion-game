const root=new URL('./',location.href), key='tykho-preview:shell:'+root.pathname+':__BUILD__';
const files=__SHELL__;
const urls=new Set(files.map(x=>new URL(x,root).href));
const voice='tykho-preview:voice-v3:'+root.pathname;
const voiceFiles=new Set(['uk_UA-ukrainian_tts-medium-q8.onnx','uk_UA-ukrainian_tts-medium.onnx.json','ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs'].map(x=>new URL('voice/'+x,root).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('tykho-preview:shell:'+root.pathname+':')&&name!==key)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('message',event=>{
  if(event.data==='V8_NATIVE_RANGE_V1')event.ports[0]?.postMessage('V8_NATIVE_RANGE_V1');
});
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(!['GET','HEAD'].includes(req.method)||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
  u.search='';u.hash='';
  const url=req.mode==='navigate'&&[root.pathname,root.pathname+'index.html'].includes(u.pathname)?root.href+'index.html':u.href;
  const verified=new URL('__verified-v8-video/',root);
  if(u.pathname.startsWith(verified.pathname)&&/^[a-f0-9-]+\.mp4$/.test(u.pathname.slice(verified.pathname.length))){
    event.respondWith((async()=>{
      const store=await caches.open('tykho-preview:verified-native-v8:'+root.pathname);
      const response=await store.match(url);
      if(!response)return new Response(null,{status:404});
      const blob=await response.blob(),size=blob.size;
      const headers={'content-type':'video/mp4','accept-ranges':'bytes','cache-control':'no-store'};
      const range=req.headers.get('range');
      if(!range)return new Response(req.method==='HEAD'?null:blob,{headers:{...headers,'content-length':String(size)}});
      const match=/^bytes=(\d*)-(\d*)$/.exec(range);
      const a=match?.[1]?Number(match[1]):Math.max(0,size-Number(match?.[2]));
      const b=match?.[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
      if(!match||(!match[1]&&!match[2])||!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||a>b||a>=size)
        return new Response(null,{status:416,headers:{...headers,'content-range':'bytes */'+size}});
      return new Response(req.method==='HEAD'?null:blob.slice(a,b+1,'video/mp4'),{status:206,headers:{...headers,'content-length':String(b-a+1),'content-range':'bytes '+a+'-'+b+'/'+size}});
    })());
  }
  else if(req.method!=='GET')return;
  else if(voiceFiles.has(url))event.respondWith(caches.open(voice).then(cache=>cache.match(url)).then(response=>response??fetch(req)));
  else if(urls.has(url))event.respondWith(caches.open(key).then(cache=>cache.match(url)).then(response=>response??fetch(req)));
});
