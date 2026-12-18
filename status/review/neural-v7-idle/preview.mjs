import {makeIdleMotion,neutralMotion} from "../../../src/ai/neural-idle-motion.mjs";
import {makeIdleCompositor} from "../../../src/ai/neural-idle-compositor.mjs";
import {makeIdleReactionLayers} from "../../../src/ai/neural-idle-reaction-layers.mjs";
import {makeIdleStatePlayer} from "../../../src/ai/neural-idle-state-player.mjs";
import {fetchGainImage} from "../neural-v6-transitions/night-field.mjs";

const v6="../neural-v6-transitions";
const json=async url=>{const r=await fetch(url);if(!r.ok)throw Error(url);return r.json();};
const [anchors,safe,blinks]=await Promise.all([json("./anchors.json"),json(v6+"/safe-listen-cut-windows.json"),json(v6+"/blink-metrics.json")]);
const qs=new URLSearchParams(location.search);
const portrait=qs.get("who")??"mira-1",night=qs.get("light")==="night",seed0=Number(qs.get("seed")??(qs.has("bench")?17653:crypto.getRandomValues(new Uint32Array(1))[0]));
const seed=[...portrait].reduce((a,c)=>Math.imul(a^c.charCodeAt(0),16777619)>>>0,seed0);
if(!Object.hasOwn(anchors,portrait))throw Error("Unknown portrait");
const lighting=night?"night":"day";
const suffix=night?"night-listen":"listen";
const listenURL=v6+"/listening/"+portrait+"-"+suffix+".mp4";
const videoURLs={listen:listenURL,reaction:night?"../neural-v5c/clips/"+portrait+"-night-smile.mp4":"../neural-v4/clips/"+portrait+"-smile.mp4",speech:"/fixture/speech/"+portrait+"/say-hello.mp4"};
const events=[];
const quality=anchors[portrait].profiles[lighting];
let audioCtx,voiceBuffer;
const gainImage=night?await fetchGainImage(v6+"/gain/"+portrait+".png"):null;
const status=document.querySelector("#status");
const connect=document.querySelector("#connect"),reply=document.querySelector("#reply");
const mount=document.querySelector("#mount");
const hz=25;
function silentVideo(url,loop=false){
 const v=document.createElement("video");v.preload="auto";v.defaultMuted=true;v.muted=true;
 v.playsInline=true;v.loop=loop;v.src=url;
 v.style.cssText="position:fixed;left:0;top:0;width:1px;height:1px;opacity:.001;pointer-events:none";
 document.body.append(v);
 return v;
}
async function videoReady(v) {
 if(v.readyState>=2)return;
 await Promise.race([new Promise((resolve,reject)=>{
  v.addEventListener("loadeddata",resolve,{once:true});v.addEventListener("error",()=>reject(Error("Cannot load "+v.src)),{once:true});
 }),new Promise((_,reject)=>setTimeout(()=>reject(Error("Preload timeout "+v.src)),3500))]);
}
function canvas(w=360,h=640) {
 const c=document.createElement("canvas");c.width=w;c.height=h;return c;
}
async function setupAudio(){
 if(!audioCtx) audioCtx=new AudioContext();
 await audioCtx.resume();
 if(!voiceBuffer) {
  const r=await fetch(videoURLs.speech);if(!r.ok) throw Error("Speech fixture unavailable");
  voiceBuffer=await audioCtx.decodeAudioData(await r.arrayBuffer());
 }
}
function speakForFixture(){
 if(!voiceBuffer||!audioCtx)return;
 const node=audioCtx.createBufferSource();node.buffer=voiceBuffer;
 node.connect(audioCtx.destination);node.start();
}
async function rig(enableMotion,label,{bench=false}={}){
 const videos={listen:silentVideo(videoURLs.listen,true),reaction:silentVideo(videoURLs.reaction),speech:silentVideo(videoURLs.speech)};
 await Promise.all(Object.values(videos).map(videoReady));
 const fastReaction=!qs.has("legacy");
 const c=canvas(),stage=document.createElement("div");
 stage.style.cssText="position:absolute;inset:0;isolation:isolate";
 stage.append(c);
 const compositor=fastReaction?(()=>{
  // Keep the exact preloaded/decoded video element in the display pipeline.
  // Its opacity changes only after the state player observes a ready frame.
  const b=videos.reaction, talk=canvas();stage.append(b,talk);
  b.style.cssText="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;pointer-events:none";
  talk.style.cssText="position:absolute;inset:0;pointer-events:none;opacity:0";
  return makeIdleReactionLayers(c,b,quality,gainImage,undefined,{speechCanvas:talk,speechVideo:videos.speech});
 })():makeIdleCompositor(c,quality,gainImage);
 if(!compositor)throw Error("WebGL2 required for tested compositor");
 const windows=safe.variants[portrait+"/"+lighting].inclusiveSafeFrameRanges;
 const closures=blinks.clips[portrait+"-"+suffix+".mp4"].measuredClosureFrameIndices;
 const player=makeIdleStatePlayer({videos,compositor,seed,ranges:windows,closures,night,enableMotion,fastReaction,
  setState(kind){
   if(label==="v7")status.textContent=({listen:"Слухає",reaction:"Реакція",speech:"Говорить"})[kind];
   if(kind==="speech"&&!bench)speakForFixture();
  },
  onPaint(e){events.push({label,portrait,lighting,...e});}
 });
 return {stage, player, videos,close(){player.stop();compositor.close();for(const video of Object.values(videos))video.remove();}};
}

let call=null, callJob=null;
connect.onclick=async()=>{
 connect.disabled=true;const called=performance.now();
 try{
  if(!qs.has("bench"))await setupAudio();
  call=await rig(true,"v7",{bench:qs.has("bench")});mount.replaceChildren(call.stage);
  await call.player.start(called);reply.disabled=false;
 }catch(e){window.__error=String(e);connect.disabled=false;status.textContent=String(e);}
};
reply.onclick=()=>{
 reply.disabled=true;
 callJob=call.player.reply().catch(e=>{window.__error=String(e);throw e;}).finally(()=>reply.disabled=false);
};
async function seek(v,t){
 await videoReady(v);if(Math.abs(v.currentTime-t)<.01)return;
 await new Promise(resolve=>{v.addEventListener("seeked",resolve,{once:true});v.currentTime=t;});
}
window.preview={
 events, ready:true,
 async phase(t){
  const v=call.videos.listen;
  if(!qs.has("framePhase"))return seek(v,t);
  // WPE occasionally never sends seeked for a short jump while a second
  // (priming) decoder is starting. Let short jumps play naturally first.
  if(t>v.currentTime&&t-v.currentTime<2.2){
   while(v.currentTime<t)await new Promise(r=>requestAnimationFrame(r));
   return;
  }
  v.pause();
  await seek(v,t);
  await v.play();
 },
 async waitReply(){return callJob;},
 async sheet(){
  const v=silentVideo(listenURL);
  await videoReady(v);
  const c=canvas(), out=canvas(720,640);
  const render=makeIdleCompositor(c,quality,gainImage), ctx=out.getContext("2d");
  let best={motion:neutralMotion,t:0}, rank=-1;
  const motion=makeIdleMotion(seed);
  const windows=safe.variants[portrait+"/"+lighting].inclusiveSafeFrameRanges;
  for(let n=100;n<750;n++){
   const t=n/hz,m=motion(t);
   if(!windows.some(([a,b])=>n>=a&&n<=b))continue;
   const score=Math.abs(m.gazeX)*.3+Math.abs(m.rollDeg)+Math.abs(m.shoulderY)*.18;
   if(score>rank){rank=score;best={motion:m,t};}
  }
  await seek(v,best.t);
  render.draw(v,neutralMotion);ctx.drawImage(c,0,0);
  render.draw(v,best.motion);ctx.drawImage(c,360,0);
  for(const [x,txt] of [[0,"V6"],[360,"V7"]]){
   ctx.fillStyle="#151922";ctx.fillRect(x,0,360,32);ctx.font="bold 20px system-ui";ctx.fillStyle="white";ctx.fillText(txt+" / "+portrait,x+10,23);
  }
  v.remove();render.close();return {image:out.toDataURL("image/png").split(",")[1],time:best.t,motion:best.motion};
 }
};
