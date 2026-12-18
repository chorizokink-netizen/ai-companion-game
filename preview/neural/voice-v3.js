import {streamLocalPiper} from '../../src/ai/local-piper.js';
import {voiceContext} from '../../src/ai/speech-level.js';
import {startNeuralVoice} from '../../src/ai/neural-voice-clock.js';
import {createPreviewPiperLease} from '../../src/ai/piper-preview-lease.mjs';
import {playPreviewBrowserVoice,previewBrowserVoiceAvailable,previewVoiceStartGate,whileVoiceActive} from './browser-voice.mjs';

const callLeases=new WeakMap();
function leaseFor(signal){
  if(!signal||signal.aborted)return null;
  let lease=callLeases.get(signal);
  if(!lease){
    lease=createPreviewPiperLease({signal,isOnline:()=>navigator.onLine!==false,
      makeWorker:()=>new Worker(new URL('./local-piper.worker.js',import.meta.url),{type:'module'})});
    callLeases.set(signal,lease);
  }
  return lease;
}

const files=['uk_UA-ukrainian_tts-medium-q8.onnx','uk_UA-ukrainian_tts-medium.onnx.json','ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs'];
let readiness;
let voiceFilesReady=false;
export async function preparePreviewVoice(base,signal,{until=signal}={}){
  if(!readiness)readiness=(async()=>{
    const store=await caches.open('tykho-preview:voice-v3:'+base.pathname);
    await Promise.all(files.map(async file=>{
      const url=new URL('voice/'+file,base);
      if(await store.match(url))return;
      const response=await fetch(url,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(90_000)});
      if(!response.ok||(response.headers.get('Content-Type')??'').includes('text/html'))throw Error('Missing local voice asset');
      await store.put(url,response);
    }));
    voiceFilesReady=true;return true;
  })().catch(error=>{readiness=null;voiceFilesReady=false;throw error;});
  await readiness;
  if(signal?.aborted||until?.aborted)return false;
  leaseFor(signal)?.prepare(base.href);
  return true;
}

const points={'mira-1':[87,122,19,10],'mira-2':[91,112,19,11],'mira-3':[90,111,19,10],'marko-1':[94,120,19,10],'marko-2':[91,120,19,10],'marko-3':[89,115,19,10]};
export function mouthLayer(canvas,getVideo,id,sample,signal){
  if(!canvas||!points[id]||matchMedia('(prefers-reduced-motion: reduce)').matches)return ()=>{};
  const ctx=canvas.getContext('2d');
  if(!ctx)return ()=>{};
  let frame=0,stopped=false,level=0,last=0;
  const [x,y,rx,ry]=points[id];
  function draw(now){
    if(stopped||signal.aborted)return;
    frame=requestAnimationFrame(draw);
    if(now-last<33)return;last=now;
    const v=getVideo(),a=sample();
    if(!v||!v.videoWidth||!a||!v.clientWidth){canvas.hidden=true;level=0;return;}
    const source=v.videoWidth/180,scale=Math.max(v.clientWidth/v.videoWidth,v.clientHeight/v.videoHeight);
    const w=2*rx*source*scale,h=2*ry*source*scale;
    const left=(v.clientWidth-v.videoWidth*scale)/2+(x-rx)*source*scale;
    const top=(v.clientHeight-v.videoHeight*scale)/2+(y-ry)*source*scale;
    canvas.style.cssText='left:'+left+'px;top:'+top+'px;width:'+w+'px;height:'+h+'px';
    const dpr=Math.min(2,devicePixelRatio||1),width=Math.ceil(w*dpr),height=Math.ceil(h*dpr);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    level+=.38*(a-level);
    if(level<.018){canvas.hidden=true;return;}
    ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,width,height);
    // Expand only a feathered patch around the lips, never synthesize phonemes.
    const delta=height*Math.min(.10,level*.095);
    try{ctx.drawImage(v,(x-rx)*source,(y-ry)*source,rx*2*source,ry*2*source,0,-delta,width,height+2*delta);}
    catch{canvas.hidden=true;return;}
    ctx.globalCompositeOperation='destination-in';
    ctx.save();ctx.translate(width/2,height/2);ctx.scale(width/2,height/2);
    const g=ctx.createRadialGradient(0,0,.26,0,0,1);g.addColorStop(0,'#000');g.addColorStop(1,'#0000');ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
    canvas.hidden=false;canvas.dataset.level=String(level.toFixed(2));
  }
  frame=requestAnimationFrame(draw);
  const close=()=>{stopped=true;cancelAnimationFrame(frame);canvas.hidden=true;delete canvas.dataset.level;};
  signal.addEventListener('abort',close,{once:true});
  return ()=>{signal.removeEventListener('abort',close);close();};
}

function wait(ms,signal){
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
    const timer=setTimeout(finish,ms);signal.addEventListener('abort',finish,{once:true});
  });
}
export async function playPreviewPiper({text,cast,voiceStyle,signal,base,level,think,listen,caption,canvas,getVideo,portrait,onGain,onVoice}){
  let pending=[],wake,done=false,current,buffer,receipt,closeMouth=()=>{};
  const lease=leaseFor(signal),turnAbort=new AbortController();
  const activeSignal=AbortSignal.any([signal,turnAbort.signal]);
  const thinkAbort=new AbortController();
  const thinkSignal=AbortSignal.any([signal,thinkAbort.signal]);
  const restVisual=()=>{thinkAbort.abort();if(!signal.aborted)void Promise.resolve(listen()).catch(()=>{});};
  const ping=()=>{wake?.();wake=null;};
  const cleanup=()=>{pending.length=0;current?.cancel();ping();};
  activeSignal.addEventListener('abort',cleanup,{once:true});
  const gate=previewVoiceStartGate({signal,grace:2500,
    canWaitForPiper:()=>voiceFilesReady&&level().volume>0&&!previewBrowserVoiceAvailable(),
    onGrace:()=>caption(text,{force:true}),stopPiper:()=>{turnAbort.abort();closeMouth();restVisual();},
    playBrowser:()=>{
      // Keep listening steady; native speech has no audio clock for mouth motion.
      caption(text,{force:true});
      return playPreviewBrowserVoice(text,{signal,level,onStart:()=>onVoice('browser'),onLevel:onGain});
    }});
  const synth=(async()=>{
    if(!await preparePreviewVoice(base,signal,{until:activeSignal})||activeSignal.aborted)return;
    receipt=await streamLocalPiper(text,cast,activeSignal,packet=>{if(!activeSignal.aborted)pending.push(packet);ping();},
      {voiceStyle,previewLease:lease});
  })().catch(()=>{}).finally(()=>{done=true;ping();});
  // Keep the normal thinking visual, but disown any late clip before either
  // voice output begins.
  if(!signal.aborted)void Promise.resolve(think(thinkSignal)).catch(()=>{});
  let piper=false;
  try{
    while(!activeSignal.aborted){
      if(!pending.length){if(done)break;await new Promise(r=>wake=r);continue;}
      const packet=pending.shift();
      const decoded=voiceContext().decodeAudioData(packet.wave);
      packet.wave=null;
      buffer=await whileVoiceActive(decoded,activeSignal);
      if(!buffer||activeSignal.aborted)break;
      const played=await new Promise(resolve=>{
        const begin=()=>startNeuralVoice(buffer,{...level(),onEnd:()=>resolve(!!current),onLevel:onGain,clearSourceBuffer:!!lease});
        current=piper?begin():gate.startPiper(begin);
        if(!current){resolve(false);return;}
        if(!piper){
          piper=true;restVisual();caption(text);onVoice('piper');
          closeMouth=mouthLayer(canvas,getVideo,portrait,()=>{
            if(!current||!buffer||!level().volume)return 0;
            const pcm=buffer.getChannelData(0),start=Math.floor(current.clock()*buffer.sampleRate);
            let sum=0,n=0;
            for(let i=start;i<Math.min(pcm.length,start+720);i+=12){sum+=pcm[i]*pcm[i];n++;}
            return Math.max(0,Math.min(1,(Math.sqrt(sum/(n||1))-.013)*5));
          },signal);
        }
      });
      current=null;buffer=null;if(piper)onGain(null);
      if(!played){if(piper)turnAbort.abort();break;}
      if(packet.gap>0&&pending.length)await wait(packet.gap,activeSignal);
    }
    if(piper){if(!activeSignal.aborted)await synth;return true;}
    return (await gate.outcome).finished;
  }catch(error){
    if(piper)throw error;
    return (await gate.outcome).finished;
  }finally{
    gate.close();turnAbort.abort();thinkAbort.abort();pending.length=0;
    closeMouth();activeSignal.removeEventListener('abort',cleanup);current?.cancel();current=null;buffer=null;onGain(null);
    if(piper&&!signal.aborted)lease?.afterPlayback(receipt);
  }
}
