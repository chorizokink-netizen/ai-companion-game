import {endpoint,session} from './server.js';

export const CALL_SILENCE_MS=600;
const RATE=16000, BLOCK_MS=20, PRE=12, END=CALL_SILENCE_MS/BLOCK_MS, MAX=600, TAIL=9, MIN_VOICED=3;
export function callWav(frames,sourceRate){
  const count=frames.reduce((n,f)=>n+f.length,0);
  const samples=new Float32Array(count);
  for(let i=0,at=0;i<frames.length;at+=frames[i++].length)samples.set(frames[i],at);
  const length=Math.floor(count*RATE/sourceRate), wave=new ArrayBuffer(44+length*2), view=new DataView(wave);
  const tag=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
  tag(0,'RIFF');view.setUint32(4,wave.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,RATE,true);view.setUint32(28,RATE*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,length*2,true);
  for(let i=0;i<length;i++){
    const position=i*sourceRate/RATE, first=Math.floor(position), last=Math.min(count-1,Math.ceil((i+1)*sourceRate/RATE)-1);
    let sum=0;
    for(let j=first;j<=last;j++)sum+=samples[j];
    const value=Math.min(1,Math.max(-1,sum/(last-first+1)));
    view.setInt16(44+2*i,Math.round(value*(value<0?32768:32767)),true);
  }
  return wave;
}

export function callVoiceGate({onStart,onEnd,onQuiet=()=>{},isPlaying=()=>false}){
  let noise=.002, lead=[], speech=null, attack=0, release=0, voiced=0;
  return {push(frame){
    let energy=0;for(let i=0;i<frame.length;i++)energy+=frame[i]*frame[i];
    const level=Math.sqrt(energy/frame.length);
    const loud=level>Math.max(isPlaying()?.022:.012,noise*(isPlaying()?4.5:3.2));
    if(!speech){
      if(!loud&&!isPlaying())noise=Math.min(.025,noise*.96+level*.04);
      lead.push(frame);if(lead.length>PRE)lead.shift();
      attack=loud?attack+1:0;
      if(attack>=2){speech=lead;lead=[];release=0;voiced=attack;onStart();}
      return;
    }
    speech.push(frame);if(loud)voiced++;release=loud?0:release+1;
    if(release>=END||speech.length>=MAX){
      const quietMs=release*BLOCK_MS, audible=voiced>=MIN_VOICED;
      const ended=release>TAIL?speech.slice(0,-(release-TAIL)):speech;
      speech=null;lead=[];attack=0;release=0;voiced=0;
      // Stop playback at speech onset, but don't upload an isolated click.
      // Wait out the pause while keeping only a short tail in the uploaded WAV.
      if(audible)onEnd(ended,quietMs);else onQuiet();
    }
  }};
}

export async function transcribeCallWav(config,wave,{signal,fetchImpl=fetch}={}){
  const deadline=AbortSignal.timeout(18000);
  const response=await fetchImpl(endpoint(config.url,'/api/call/transcribe'),{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    signal:signal?AbortSignal.any([signal,deadline]):deadline,
    headers:{'Content-Type':'audio/wav',...(config.token?{Authorization:'Bearer '+config.token}:{}),
      ...(config.remember===true?{'X-Memory-Key':session()}:{})},
    body:wave,
  });
  if(!response.ok){await response.body?.cancel();throw Error('Transcription unavailable')}
  const data=await response.json();
  if(typeof data.transcript!=='string')throw Error('Invalid transcription');
  return data.transcript.trim().slice(0,800);
}

// Keep the same 20 ms frames on browsers that never finish loading AudioWorklet.
export function callPcmFrames(size,onFrame){
  let frame=new Float32Array(size),offset=0;
  return input=>{
    for(let i=0;i<input.length;){
      const count=Math.min(size-offset,input.length-i);
      frame.set(input.subarray(i,i+count),offset);
      offset+=count;i+=count;
      if(offset===size){const ready=frame;frame=new Float32Array(size);offset=0;onFrame(ready)}
    }
  };
}

export async function openCallMic(host,{signal,onStart,onAudio,onQuiet,isPlaying}){
  const AudioContext=host?.AudioContext||host?.webkitAudioContext;
  const WorkletNode=host?.AudioWorkletNode;
  if(!AudioContext||!host.navigator?.mediaDevices?.getUserMedia)throw Error('Microphone capture unavailable');
  const ctx=new AudioContext();
  let stream,source,node,quiet,detachInput=()=>{},closed=false;
  const cleanup=()=>{
    if(closed)return;
    closed=true;signal.removeEventListener('abort',cleanup);
    detachInput();
    node?.disconnect();source?.disconnect();quiet?.disconnect();
    stream?.getTracks().forEach(track=>track.stop());
    void ctx.close().catch(()=>{});
  };
  signal.addEventListener('abort',cleanup,{once:true});
  async function loadWorklet(){
    if(!ctx.audioWorklet||!WorkletNode)return false;
    const abort=()=>signal.throwIfAborted();
    let timer;
    try{
      return await Promise.race([
        ctx.audioWorklet.addModule(new URL('call-pcm-worklet.js',host.document.baseURI)).then(()=>true,()=>false),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1500)}),
      ]);
    }catch{abort();return false}
    finally{clearTimeout(timer)}
  }
  try{
    signal.throwIfAborted();
    // Initiate permission and resume from the unmute gesture, before the first await.
    const input=host.navigator.mediaDevices.getUserMedia({video:false,audio:{
      channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true,
    }}).then(value=>{if(closed)value.getTracks().forEach(track=>track.stop());else stream=value;return value});
    const [,,worklet]=await Promise.all([input,ctx.resume(),loadWorklet()]);
    signal.throwIfAborted();
    source=ctx.createMediaStreamSource(stream);
    const size=Math.round(ctx.sampleRate*BLOCK_MS/1000);
    const gate=callVoiceGate({onStart,onQuiet,onEnd:(frames,quietMs)=>onAudio(callWav(frames,ctx.sampleRate),{speechEndedAt:performance.now()-quietMs}),isPlaying});
    const feed=frame=>{if(!closed)gate.push(frame)};
    if(worklet){
      try{
        node=new WorkletNode(ctx,'call-pcm',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],
          processorOptions:{size}});
      }catch{ /* Try the local capture fallback; do not request the mic twice. */ }
    }
    if(node){
      node.port.onmessage=event=>feed(new Float32Array(event.data));
      detachInput=()=>{node.port.onmessage=null};
    }else{
      if(!ctx.createScriptProcessor)throw Error('Microphone capture unavailable');
      node=ctx.createScriptProcessor(1024,1,1);
      const frames=callPcmFrames(size,feed);
      node.onaudioprocess=event=>frames(event.inputBuffer.getChannelData(0));
      detachInput=()=>{node.onaudioprocess=null};
    }
    quiet=ctx.createGain();quiet.gain.value=0;
    source.connect(node).connect(quiet).connect(ctx.destination);
    return cleanup;
  }catch(error){cleanup();throw error}
}
