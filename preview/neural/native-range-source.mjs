// Expose only already-verified bytes as a short-lived same-origin media URL.
// WebKit's native pipeline otherwise creates another Blob-backed resource for
// every clip switch. CacheStorage owns the encoded data, never the JS player.
export const verifiedVideoPath='__verified-v8-video/';
export function verifiedVideoCache(root){return 'tykho-preview:verified-native-v8:'+new URL(root).pathname;}
export function createNativeRangeSource({base,workers,caches,register,makeId=()=>crypto.randomUUID(),createObjectURL=b=>URL.createObjectURL(b),revokeObjectURL=u=>URL.revokeObjectURL(u)}){
 const cacheName=verifiedVideoCache(base);
 let ready;
 function controlled(){
  if(!workers||!caches)return Promise.resolve(false);
  return ready??=(async()=>{
   try{
    await register();
    if(!workers.controller)await new Promise(resolve=>{
     let timer;
     const finish=()=>{clearTimeout(timer);workers.removeEventListener('controllerchange',finish);resolve();};
     workers.addEventListener('controllerchange',finish,{once:true});timer=setTimeout(finish,1500);
     if(workers.controller)finish();
    });
    if(!workers.controller)return false;
    // Do not hand a virtual URL to a client still controlled by an older worker.
    if(typeof MessageChannel!=='function')return false;
    return await new Promise(resolve=>{
     const channel=new MessageChannel();
     const done=value=>{clearTimeout(timer);channel.port1.close();resolve(value);};
     const timer=setTimeout(()=>done(false),600);
     channel.port1.onmessage=event=>done(event.data==='V8_NATIVE_RANGE_V1');
     try{workers.controller.postMessage('V8_NATIVE_RANGE_V1',[channel.port2]);}catch{channel.port2.close();done(false);}
    });
   }catch{return false;}
  })();
 }
 return async(media,bytes,signal)=>{
  const fallback=()=>{const url=createObjectURL(new Blob([bytes],{type:'video/mp4'}));return {url,dispose:()=>revokeObjectURL(url)};};
  if(signal.aborted)throw signal.reason;
  if(!await controlled()){if(signal.aborted)throw signal.reason;return fallback();}
  let store,url;
  try{
   store=await caches.open(cacheName);
   url=new URL(verifiedVideoPath+makeId()+'.mp4',base).href;
   await store.put(url,new Response(bytes,{headers:{'content-type':'video/mp4'}}));
   if(signal.aborted){await store.delete(url);throw signal.reason;}
   return {url,dispose:()=>{void store.delete(url).catch(()=>{});}};
  }catch(error){if(store&&url)void store.delete(url).catch(()=>{});if(signal.aborted)throw signal.reason;return fallback();}
 };
}
