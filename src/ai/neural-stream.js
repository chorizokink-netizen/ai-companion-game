import {isCompanionEnabled,resolveCompanionId} from '../../shared/companion-roster.mjs';

const CODE = '[A-Za-z0-9_-]';
const CODE_RE = new RegExp('^'+CODE+'{24,1536}$');
const TOKEN_RE = new RegExp('^'+CODE+'{22,128}$');
const SESSION_RE = new RegExp('^'+CODE+'{8,128}$');
const STUN = {urls:'stun:stun.cloudflare.com:3478'};
const loopback = new Set(['localhost','127.0.0.1','[::1]']);

export function parseNeuralPairing(input) {
  const value=String(input??'').trim();
  if(value.length>1900)return null;
  let code=value;
  if(value.startsWith('#neural='))code=value.slice(8);
  else if(value.includes('://')){
    try{
      const pasted=new URL(value);
      if(!['https:','http:'].includes(pasted.protocol)||!pasted.hash.startsWith('#neural='))return null;
      code=pasted.hash.slice(8);
    }catch{return null;}
  }
  if(!CODE_RE.test(code))return null;
  try {
    const bytes=Uint8Array.from(atob(code.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    const {v,url,token}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(v!==1||typeof token!=='string'||!TOKEN_RE.test(token)||typeof url!=='string'||url.length>300)return null;
    const target=new URL(url);
    if(!(target.protocol==='https:'||(target.protocol==='http:'&&loopback.has(target.hostname)))||
      target.username||target.password||target.search||target.hash||target.pathname!=='/')return null;
    return Object.freeze({url:target.origin,token});
  }catch{return null;}
}

let pairingInThisTab;
export function getNeuralPairing() {
  if(pairingInThisTab!==undefined)return pairingInThisTab;
  const {location,history}=window;
  const pair=location.hash.startsWith('#neural=')?parseNeuralPairing(location.hash):null;
  if(location.hash.startsWith('#neural='))history.replaceState(history.state,'',location.pathname+location.search);
  pairingInThisTab=pair;
  return pair;
}
export function keepNeuralPairing(pair){pairingInThisTab=pair;}

function withDeadline(signal,ms){
  const guard=new AbortController();
  const cancel=()=>guard.abort();
  if(signal?.aborted)cancel();
  else signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,ms);
  return {signal:guard.signal,dispose(){clearTimeout(timer);signal?.removeEventListener('abort',cancel);}};
}
async function post(pair,route,body,signal){
  const response=await fetch(pair.url+'/api/neural/'+route,{
    method:'POST',headers:{Authorization:'Bearer '+pair.token,'Content-Type':'application/json'},
    body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal,
  });
  if(!response.ok){
    await response.body?.cancel();
    throw Object.assign(new Error('Remote video unavailable'),{status:response.status});
  }
  const out=await response.text();
  if(out.length>262144)throw new Error('Invalid remote video response');
  return JSON.parse(out);
}
function awaitState(target,eventNames,ready,signal,rejectState){
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{
      for(const event of eventNames)target.removeEventListener(event,check);
      signal.removeEventListener('abort',abort);
    };
    const abort=()=>{cleanup();reject(new DOMException('Remote video unavailable','AbortError'));};
    const check=()=>{
      if(signal.aborted||rejectState?.())abort();
      else if(ready()){cleanup();resolve();}
    };
    for(const event of eventNames)target.addEventListener(event,check);
    signal.addEventListener('abort',abort,{once:true});
    check();
  });
}

function mediaEvents(peer,stream){
  const target=new EventTarget();
  const notify=()=>target.dispatchEvent(new Event('media-state'));
  peer.addEventListener('connectionstatechange',notify);
  const onTrack=({track})=>{stream.addTrack(track);notify();};
  peer.addEventListener('track',onTrack);
  return {
    target,
    dispose(){
      peer.removeEventListener('connectionstatechange',notify);
      peer.removeEventListener('track',onTrack);
    },
  };
}

export async function connectNeural(pair,character,{signal,timeoutMs=8500,onLost,onFirstFrame,onRenderError}={}){
  if(!isCompanionEnabled(character))throw new Error('Remote companion unavailable');
  character=resolveCompanionId(character)==='marko'?'mark':'mira';
  const deadline=withDeadline(signal,timeoutMs);
  let stream,peer,events,channel,closed=false,key,loss;
  const cleanup=()=>{
    if(closed)return;
    closed=true;
    clearTimeout(loss);
    signal?.removeEventListener('abort',cleanup);
    channel?.removeEventListener('message',onMessage);
    peer?.removeEventListener('connectionstatechange',health);
    events?.dispose();
    try{channel?.close();peer?.close();}finally{for(const track of stream?.getTracks()??[])track.stop();}
  };
  const failed=()=>['failed','closed'].includes(peer.connectionState);
  const reportLoss=()=>{cleanup();onLost?.();};
  function health(){
    clearTimeout(loss);
    if(failed())reportLoss();
    else if(peer.connectionState==='disconnected')loss=setTimeout(reportLoss,2200);
  }
  function onMessage({data}){
    if(typeof data!=='string'||data.length>500)return;
    try{
      const packet=JSON.parse(data);
      if(typeof packet.id!=='string'||!SESSION_RE.test(packet.id))return;
      if(packet.type==='neural:first-frame')onFirstFrame?.(packet);
      else if(packet.type==='neural:error'&&packet.code==='render')onRenderError?.(packet.id);
    }catch{/* Ignore unknown or malformed data-channel messages. */}
  }
  try{
    deadline.signal.throwIfAborted();
    stream=new MediaStream();
    const iceServers=loopback.has(new URL(pair.url).hostname)?[]:[STUN];
    peer=new RTCPeerConnection({iceServers,bundlePolicy:'max-bundle'});
    events=mediaEvents(peer,stream);
    // Receive-only: this peer never adds camera, microphone, or screen tracks.
    peer.addTransceiver('video',{direction:'recvonly'});
    peer.addTransceiver('audio',{direction:'recvonly'});
    channel=peer.createDataChannel('neural-events',{ordered:true});
    channel.addEventListener('message',onMessage);
    const offer=await peer.createOffer();
    await peer.setLocalDescription(offer);
    await awaitState(peer,['icegatheringstatechange'],()=>peer.iceGatheringState==='complete',deadline.signal,failed);
    const answer=await post(pair,'offer',{type:'offer',sdp:peer.localDescription.sdp,character},deadline.signal);
    if(answer.type!=='answer'||typeof answer.sdp!=='string'||!SESSION_RE.test(answer.sessionId))throw new Error('Invalid remote video answer');
    key=answer.sessionId;
    await peer.setRemoteDescription({type:answer.type,sdp:answer.sdp});
    await awaitState(events.target,['media-state'],
      ()=>peer.connectionState==='connected'&&stream.getAudioTracks().length===1&&stream.getVideoTracks().length===1,
      deadline.signal,failed);
    peer.addEventListener('connectionstatechange',health);
    signal?.addEventListener('abort',cleanup,{once:true});
    if(signal?.aborted){cleanup();throw new DOMException('Remote video unavailable','AbortError');}
    return {
      stream,mode:answer.mode==='neural'?'neural':'stub',
      async speak(text,language,{signal:utteranceSignal,utteranceId}={}){
        if(closed)throw new Error('Remote video unavailable');
        const timer=withDeadline(utteranceSignal,5000);
        try{
          let reply;
          for(let attempt=0;;attempt++){
            timer.signal.throwIfAborted();
            try{reply=await post(pair,'speak',{text,character,language,sessionId:key,utteranceId},timer.signal);break;}
            catch(error){
              // A 409 explicitly did not enqueue this line. Retry only that case
              // while the preceding line or cancellation finishes.
              if(error.status!==409||attempt===3)throw error;
              await new Promise(resolve=>setTimeout(resolve,200));
            }
          }
          if(reply.accepted!==true||reply.id!==utteranceId||!Number.isFinite(reply.durationMs)||reply.durationMs<0||reply.durationMs>35_000)throw new Error('Invalid speech response');
          return reply;
        }finally{timer.dispose();}
      },
      async cancel(utteranceId){
        if(closed)return;
        const timer=withDeadline(undefined,1500);
        try{await post(pair,'cancel',{sessionId:key,utteranceId},timer.signal)}finally{timer.dispose()}
      },
      close:cleanup,
    };
  }catch(error){cleanup();throw error;}
  finally{deadline.dispose();}
}

export function neuralCrop({yaw,pitch,zoom}){
  // A single video view can be reframed, not orbited. Start with a small
  // crop-safe margin and translate only within the pixels retained by zoom.
  const scale=Math.max(1.035,Math.min(1.42,1.08+(1-zoom)*1.25));
  const edge=(scale-1)*48;
  return {scale,x:-Math.max(-1,Math.min(1,yaw/60))*edge,y:Math.max(-1,Math.min(1,pitch/20))*edge};
}
