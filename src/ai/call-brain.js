import {endpoint,session} from './server.js';
import {replyWave} from './speech-level.js';
import {speakLine,stopSpeech,unlockSpeech} from './voice.js';

/**
 * Call this synchronously in the Start Call / unmute gesture. The screen owns
 * microphone recognition and calls runCallTurn once per final transcript.
 */
export const unlockCallVoice = unlockSpeech;

const SIL = 'SIL';
const MAX_LINE = 2_500_000;
const CALL_TIMEOUT = 90_000;

/** One ID per physical call, shared by every turn. Never use as a memory key. */
export function newCallId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}

/** Abort the active audio turn first. This request owns its own timeout. */
export async function finishCall(config,callId,{fetchImpl=fetch}={}) {
  if (config.remember!==true) return {remembered:0};
  const res=await fetchImpl(endpoint(config.url,'/api/call/end'),{
    method:'POST',cache:'no-store',credentials:'omit',redirect:'error',keepalive:true,
    signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json','X-Memory-Key':session(),
      ...(config.token ? {Authorization:'Bearer '+config.token} : {})},
    body:JSON.stringify({callId}),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('Call summary unavailable');
  }
  return res.json();
}

export async function* callEvents(config,body,{signal,fetchImpl=fetch}={}) {
  const requestSignal = signal ? AbortSignal.any([signal,AbortSignal.timeout(CALL_TIMEOUT)]) : AbortSignal.timeout(CALL_TIMEOUT);
  const response = await fetchImpl(endpoint(config.url,'/api/call/turn'), {
    method:'POST',cache:'no-store',credentials:'omit',redirect:'error',signal:requestSignal,
    headers:{
      'Content-Type':'application/json',
      ...(config.token ? {Authorization:'Bearer '+config.token} : {}),
      ...(config.remember===true ? {'X-Memory-Key':session()} : {})
    },
    body:JSON.stringify(body)
  });
  if (!response.ok || !response.body ||
      !response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    await response.body?.cancel();
    throw new Error('Call API unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let complete = false;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value,{stream:true});
      let nl;
      while ((nl=buffer.indexOf('\n'))!==-1) {
        if (nl>MAX_LINE) throw new Error('Call event too large');
        const line=buffer.slice(0,nl);
        buffer=buffer.slice(nl+1);
        if (!line) continue;
        const event=JSON.parse(line);
        if (event.type==='error') throw new Error('Call interrupted');
        yield event;
        if (event.type==='done') { complete=true; return; }
      }
      if (buffer.length > MAX_LINE) throw new Error('Call event too large');
    }
    if (!complete) throw new Error('Call interrupted');
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export function visemeAt(cues,elapsedMs) {
  let result=SIL;
  for (const {atMs,id} of cues) {
    if (atMs>elapsedMs) break;
    result=id;
  }
  return result;
}

/**
 * Streams captions immediately and queues audio by sequence without waiting
 * for done. Abort the current turn before starting another, or on hang-up.
 */
export async function runCallTurn(config,body,{
  signal,fetchImpl,onEvent=()=>{},onViseme,onAudioTimeline=()=>{},onSpeaking=()=>{},
  speak=speakLine,stop=stopSpeech,onPlaybackFallback=()=>{},raf=globalThis.requestAnimationFrame,
  caf=globalThis.cancelAnimationFrame
}={}) {
  const internal = new AbortController();
  const active = signal ? AbortSignal.any([signal,internal.signal]) : internal.signal;
  const sentences = new Map();
  let language='uk', nextText=0, nextAudio=0, started=false, result;
  let queue=Promise.resolve();
  let playbackError;
  const play=(text,event)=>new Promise(resolve=>{
    if (active.aborted) { resolve(); return; }
    const wave=replyWave(event.audio);
    const visemes=Array.isArray(event.visemes) ? event.visemes : [];
    let frame,timer;
    let ended=false;
    const finish=()=>{
      if (ended) return;
      ended=true;
      clearTimeout(timer);
      active.removeEventListener('abort',cancel);
      if (frame!==undefined) caf?.(frame);
      onAudioTimeline(null);
      onViseme?.(SIL);
      onSpeaking(false,event.seq);
      resolve();
    };
    const cancel=()=>{
      try {stop();} finally {finish();}
    };
    const tick=(audioTime)=>{
      if (ended) return;
      onViseme(visemeAt(visemes,audioTime()*1000));
      frame=raf?.(()=>tick(audioTime));
    };
    active.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(cancel,35_000);
    try {
      if (!speak(text,language,{
        wave,onStart:()=>onSpeaking(true,event.seq),onEnd:finish,onError:finish,
        onFallback:()=>onPlaybackFallback(event.seq),
        onAudioClock:audioTime=>{
          if(visemes.length){
            onAudioTimeline(()=>visemeAt(visemes,audioTime()*1000));
            if(onViseme)tick(audioTime);
          }
        }
      })) finish();
    } catch { finish(); }
  });

  try {
    for await (const event of callEvents(config,body,{signal:active,fetchImpl})) {
      if (event.type==='start') {
        if (started || event.version!==1) throw new Error('Unsupported call protocol');
        started=true;
        language=event.language;
      } else if (!started) throw new Error('Unsupported call protocol');
      if (event.type==='sentence') {
        if (event.seq!==nextText++ || typeof event.text!=='string') throw new Error('Invalid sentence order');
        sentences.set(event.seq,event.text);
      }
      if (event.type==='audio') {
        if (event.seq!==nextAudio++ || !sentences.has(event.seq)) throw new Error('Invalid audio order');
        const text=sentences.get(event.seq);
        sentences.delete(event.seq);
        queue=queue.then(()=>play(text,event)).catch(error=>{playbackError=error;internal.abort();});
      }
      if (event.type==='done') {
        if (!started || sentences.size || event.sentences!==nextText) throw new Error('Incomplete call turn');
        result=event;
      }
      onEvent(event);
    }
    await queue;
    if (playbackError) throw playbackError;
    active.throwIfAborted();
    return result;
  } finally {
    internal.abort();
    await queue;
  }
}
