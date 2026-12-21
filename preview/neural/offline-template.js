const root=new URL('./',location.href), key='tykho-preview:shell:'+root.pathname+':__BUILD__';
const files=__SHELL__;
const urls=new Set(files.map(x=>new URL(x,root).href));
const compactShell=root.pathname.endsWith('/video-mode/');
const shellFiles=compactShell?files.filter(x=>x.startsWith('portraits/')||['index.html','preview.css','preview.js','local-piper.worker.js','h264-packed-core.mjs','h264-packed-core.wasm'].includes(x)):files;
const shellUrls=new Set(shellFiles.map(x=>new URL(x,root).href));
const voice='tykho-preview:voice-v3:'+root.pathname;
const voiceFiles=new Set(['uk_UA-ukrainian_tts-medium-q8.onnx','uk_UA-ukrainian_tts-medium.onnx.json','ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs'].map(x=>new URL('voice/'+x,root).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll([...shellUrls].map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('tykho-preview:shell:'+root.pathname+':')&&name!==key)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return;
  u.search='';u.hash='';
  const url=req.mode==='navigate'&&[root.pathname,root.pathname+'index.html'].includes(u.pathname)?root.href+'index.html':u.href;
  if(voiceFiles.has(url))event.respondWith(caches.open(voice).then(cache=>cache.match(url)).then(response=>response??fetch(req)));
  else if(urls.has(url)){
    if(req.headers.has('range'))return;
    if(!compactShell||shellUrls.has(url)){
      event.respondWith(caches.open(key).then(cache=>cache.match(url)).then(response=>response??fetch(req)));
    }else{
      // Photo extras are cached on real use
      // rather than duplicating their buffers during a live call's startup.
      const pending=caches.open(key).then(async cache=>{
        const hit=await cache.match(url);
        if(hit)return {hit};
        const response=await fetch(req,{redirect:'error'});
        const write=response.status===200?cache.put(url,response.clone()).catch(()=>{}):undefined;
        return {hit:response,write};
      });
      event.respondWith(pending.then(({hit})=>hit));
      event.waitUntil(pending.then(({write})=>write,()=>{}));
    }
  }
});
