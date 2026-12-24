import {anyPreviewSignal} from './abort-compat.mjs';
// A session may own a single encoded clip (including a pending download).
// Detach synchronously before revoking or replacing; never warm another clip.
export function singleClipLease({fetchBytes,detach,observe=()=>{},native=false,direct=false}){
 let slot=null, work=Promise.resolve(), closed=false;
 const unavailable=()=>new DOMException('Clip unavailable','AbortError');
 const release=s=>{if(!s||s.released)return;s.released=true;s.abort.abort();if(s.url)URL.revokeObjectURL(s.url);s.url=null;s.bytes=null;if(slot===s){slot=null;observe(0);}};
 return {
  acquire(media,signal){
   if(closed||signal?.aborted)return Promise.reject(signal?.reason??unavailable());
   const detached=detach();release(slot);
   const s={abort:new AbortController(),released:false,url:null,bytes:null};slot=s;observe(1);
   const owner=signal?anyPreviewSignal([signal,s.abort.signal]):s.abort.signal;
   const start=work.catch(()=>{}).then(async()=>{
    if(direct&&detached&&typeof detached.then==='function')await detached;
    if(owner.aborted||slot!==s)throw owner.reason??unavailable();
    if(direct){const url=new URL(media.url,location.href);if(url.origin!==location.origin||!url.pathname.includes('/mira-2/')||url.protocol!==location.protocol)throw Error('Unapproved native media URL');return {...media,url:url.href,direct:true,release:()=>release(s)};}
    const bytes=await fetchBytes(media,owner);
    if(owner.aborted||slot!==s)throw owner.reason??unavailable();
    if(native){s.url=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));return {...media,url:s.url,release:()=>release(s)};}
    s.bytes=bytes;return {...media,trackData:bytes,release:()=>release(s)};
   }).catch(error=>{release(s);throw error;});
   // Do not retain the fulfilled clip or its ArrayBuffer in the serial tail.
   work=start.then(()=>{},()=>{});return start;
  },
  close(){closed=true;detach();release(slot);}
 };
}
