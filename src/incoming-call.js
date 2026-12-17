import {voiceContext} from './ai/speech-level.js';

export const incomingDelayMs=1500;

export function isIPhoneHomeScreen(host=globalThis.window){
 const nav=host?.navigator;
 if(!nav||!(/\biPhone\b/i.test(nav.userAgent??'')))return false;
 return nav.standalone===true||host.matchMedia?.('(display-mode: standalone)')?.matches===true;
}

// Original two-note ring, synthesized in the existing call audio context.
export function startIncomingRing(host=globalThis.window){
 let stopped=false;
 const oscillators=[];
 const stop=()=>{
   stopped=true;
   oscillators.splice(0).forEach(node=>{try{node.stop();node.disconnect()}catch{}});
 };
 try{
   const ctx=voiceContext(host);
   if(!ctx)return stop;
   const play=()=>{
     if(stopped||ctx.state!=='running')return;
     const start=ctx.currentTime+.015;
     for(const [offset,hz] of [[0,510],[.19,680],[.74,510],[.93,680]]){
       const at=start+offset;
       const note=ctx.createOscillator(),gain=ctx.createGain();
       note.type='sine';note.frequency.setValueAtTime(hz,at);
       gain.gain.setValueAtTime(0,at);
       gain.gain.linearRampToValueAtTime(.035,at+.034);
       gain.gain.exponentialRampToValueAtTime(.0001,at+.16);
       note.connect(gain);gain.connect(ctx.destination);
       note.onended=()=>{note.disconnect();gain.disconnect()};
       oscillators.push(note);note.start(at);note.stop(at+.17);
     }
   };
   if(ctx.state==='running')play();
   else void Promise.resolve(ctx.resume()).then(play,()=>{});
 }catch{}
 return stop;
}

export const declineLine={uk:"Добре, наберу пізніше.",pl:"Dobrze, zadzwonię później.",en:"Okay, I’ll call back later."};
