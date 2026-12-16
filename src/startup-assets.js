// The production HTML inlines its bootstrap, so the lazy renderer can have a
// separate module instance. A document-scoped cache shares the in-flight bytes.
const slot=Symbol.for('tykho.startupAssets');
function key(path){return new URL(path,document.baseURI).href}
function read(url){
  return fetch(url,{priority:"high"}).then(response=>{
    if(!response.ok)throw Error('Could not load '+new URL(url).pathname);
    return response.arrayBuffer();
  });
}
export function warmStartupAsset(path){
  const pool=globalThis[slot]??=new Map();
  const url=key(path);
  if(pool.has(url))return;
  const pending=read(url);
  pool.set(url,pending);
  pending.catch(()=>{if(pool.get(url)===pending)pool.delete(url)});
}
export function readStartupAsset(path){
  const pool=globalThis[slot],url=key(path),pending=pool?.get(url);
  if(pending)pool.delete(url);
  return pending??read(url);
}
