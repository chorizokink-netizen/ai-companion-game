import {spawn} from 'node:child_process';
const origin='http://127.0.0.1:4173/ai-companion-game/';
function node(file,env){
  return new Promise((resolve,reject)=>{
    const processNode=spawn(process.execPath,[file],{env:{...process.env,...env,REVIEW_URL:origin},stdio:'inherit'});
    processNode.once('error',reject);
    processNode.once('exit',code=>code===0?resolve():reject(Error(file+' failed ('+code+')')));
  });
}
const server=spawn(process.execPath,['scripts/review-server.mjs'],{stdio:'inherit'});
try{
  for(let i=0;;i++){
    if(await fetch(origin).then(r=>r.ok,()=>false))break;
    if(i===79||server.exitCode!==null)throw Error('No production preview');
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  await node('scripts/review-cold-start.mjs',{REVIEW_COLD_MAX_MS:'4000',REVIEW_SAMPLES:'3'});
  for(const [device,label] of [['iPhone 13','13'],['iPhone SE','se']]){
    await node('scripts/review-web-fps.mjs',{REVIEW_FPS_DEVICE:device,REVIEW_FPS_VIEWPORT:'browser',
      REVIEW_FPS_ENFORCE:'1',REVIEW_FPS_WARMUP_MS:'5000',REVIEW_FPS_SAMPLE_MS:'6000',
      REVIEW_FPS_OUT:`artifacts/fps-iphone-${label}.json`});
  }
  await node('scripts/review-startup-order.mjs',{});
}finally{server.kill()}
