// One encoded clip for the decoder, one for its replacement. No queue of
// pending media: abort superseded fetches and free URLs only after detaching.
export function createClipWindow({fetchBytes,makeUrl=bytes=>URL.createObjectURL(new Blob([bytes],{type:'video/mp4'})),revoke=url=>URL.revokeObjectURL(url),prepareNative,keep=()=>false,observe}){
 const slots=new Map();let closed=false;
 const report=()=>observe?.(slots.size);
 const cancelReason=()=>new DOMException('Clip unavailable','AbortError');
 function evict(slot){
  if(slots.get(slot.key)!==slot)return;
  slots.delete(slot.key);
  slot.owner.abort();
  if(slot.url){if(slot.dispose)slot.dispose();else revoke(slot.url);}
  slot.url=null;slot.bytes=null;report();
 }
 function acquire(media,{native=false,signal}={}){
  if(closed||signal?.aborted)return Promise.reject(signal?.reason??cancelReason());
  const key=media.url;let slot=slots.get(key);
  if(!slot){
   if(slots.size===2){
    const spare=[...slots.values()].find(s=>s.refs===0);
    if(!spare)return Promise.reject(Error('Both clip slots are in use'));
    evict(spare);
   }
   const owner=new AbortController();
   slot={key,owner,refs:0,bytes:null,url:null,warm:keep(media)};
   slots.set(key,slot);report();
   slot.ready=Promise.resolve().then(()=>fetchBytes(media,owner.signal)).then(async bytes=>{
    if(owner.signal.aborted)throw owner.signal.reason;
    if(native&&prepareNative){
      const source=await prepareNative(media,bytes,owner.signal);
      if(owner.signal.aborted){source.dispose();throw owner.signal.reason;}
      slot.url=source.url;slot.dispose=source.dispose;
    }else slot.bytes=bytes;
   }).catch(e=>{evict(slot);throw e;});
  }
  slot.refs++;
  return new Promise((resolve,reject)=>{
   let released=false;
   const release=()=>{
    if(released)return;
    released=true;slot.refs--;
    if(!slot.refs&&(closed||(!slot.bytes&&!slot.url)||!slot.warm))evict(slot);
   };
   const abort=()=>{release();reject(signal.reason??cancelReason());};
   signal?.addEventListener('abort',abort,{once:true});
   slot.ready.then(()=>{
    signal?.removeEventListener('abort',abort);
    if(released||closed||signal?.aborted||(!slot.bytes&&!slot.url)){
     release();reject(signal?.reason??cancelReason());return;
    }
    try{
     if(native&&!slot.url){
      slot.url=makeUrl(slot.bytes);
      // The immutable Blob owns its copy; the native session will not switch
      // back to the WASM decoder and no longer needs the source ArrayBuffer.
      slot.bytes=null;
     }
     if(!native&&!slot.bytes)throw Error('Clip is already native');
     resolve({...media,...(native?{url:slot.url}:{trackData:slot.bytes,hotState:!media.text}),release});
    }catch(error){release();reject(error);}
   },error=>{signal?.removeEventListener('abort',abort);release();reject(error);});
  });
 }
 return {acquire,close(){
  closed=true;
  // Callers detach players first; a still-running consumer keeps its lease.
  for(const slot of slots.values())if(slot.refs===0||(!slot.bytes&&!slot.url))evict(slot);
 }};
}
