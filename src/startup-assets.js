// The production HTML inlines its bootstrap, so the lazy renderer can have a
// separate module instance. A document-scoped cache shares the in-flight bytes.
const slot=Symbol.for('tykho.startupAssets');
function key(path){return new URL(path,document.baseURI).href}
async function read(url,{reload=false}={}){
  const rocketbox=/-rb\.glb\?v=[a-f0-9]+$/u.test(url);
  if(rocketbox&&!reload){
    performance.mark('tykho:rocketbox-warm-start');
    // The exact URL contains the GLB checksum. Reading the worker's cached
    // body directly avoids delaying a warm face behind revalidating scripts.
    if(navigator.serviceWorker?.controller&&globalThis.caches){
      try{
        const hit=await caches.match(url);
        if(hit?.ok)return await hit.arrayBuffer();
      }catch{ /* Cache Storage unavailable: try the network. */ }
    }
  }
  const response=await fetch(url,{priority:"high",cache:reload?"reload":"default",signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Could not load '+new URL(url).pathname);
  return response.arrayBuffer();
}
export function warmStartupAsset(path){
  const pool=globalThis[slot]??=new Map();
  const url=key(path);
  if(pool.has(url))return;
  const pending=read(url);
  pool.set(url,pending);
  // Preserve a failed warm attempt until the renderer consumes it; its next
  // request is then the one retry, not a second speculative download.
  void pending.catch(()=>{});
}
export function readStartupAsset(path,{reload=false}={}){
  const pool=globalThis[slot],url=key(path),pending=pool?.get(url);
  if(pending)pool.delete(url);
  return !reload&&pending ? pending : read(url,{reload});
}
