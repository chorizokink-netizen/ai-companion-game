import {spawn} from 'node:child_process';
const origin='http://127.0.0.1:4173/ai-companion-game/';
function node(file,env){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[file],{env:{...process.env,...env,REVIEW_URL:origin},stdio:'inherit'});
  child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(file+' failed ('+code+')')));
 });
}
const server=spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'});
try{
 for(let i=0;;i++){
   if(await fetch(origin).then(r=>r.ok,()=>false))break;
   if(i===79||server.exitCode!==null)throw Error('No production preview');
   await new Promise(resolve=>setTimeout(resolve,150));
 }
 // Visible WebGL call FPS is already enforced in ci-webkit-call for both profiles.
 await node('scripts/review-cold-start.mjs',{REVIEW_COLD_MAX_MS:'4000',REVIEW_COLD_AVATAR_GUARD_MS:'4000',REVIEW_SAMPLES:'3'});
 await node('scripts/review-startup-order.mjs',{});
}finally{server.kill()}
