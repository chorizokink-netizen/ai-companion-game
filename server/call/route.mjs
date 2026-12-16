import { callReaction } from '../../shared/call-life.mjs';
import { once } from 'node:events';
import { crisisMessage, crisisResources } from '../../shared/crisis.mjs';
import { blockedReply, isCrisis, isSexual } from '../policy.mjs';
import { callContext, healthyBoundary, reinforcingDependency } from './conversation.mjs';
import { configuredProviders, streamReply, streamSentences } from './providers.mjs';

const MAX_SENTENCES = 3;
const BROWSER = {engine:'browser',audio:null,durationMs:null,visemes:[],timing:'none'};
const localeTags = {uk:'uk-UA',pl:'pl-PL',en:'en-GB'};
const inventedSharedPast = /пам[’'ʼ]?ятаєш,? як ми (?:завжди|колись)|ми завжди разом|remember when we used to|pamiętasz,? jak zawsze razem/iu;
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const echoCandidates = (lines, language) => {
  const segmenter = new Intl.Segmenter(localeTags[language],{granularity:'sentence'});
  return new Set(lines.flatMap(line=>Array.from(segmenter.segment(line),({segment})=>normalize(segment)))
    .filter(line=>line.split(' ').length>=3));
};

export async function serveCall({req,res,input,message,language,facts,fresh,memoryCue,blocked,crisis,config,voice,fetcher}) {
  const stop = new AbortController();
  const signal = stop.signal;
  const closed = () => stop.abort();
  res.once('close',closed);
  const origin = req.headers.origin;
  res.writeHead(200, {
    'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store, no-transform',
    'x-accel-buffering':'no','x-content-type-options':'nosniff','vary':'Origin',
    ...(origin && config.origins.has(origin) ? {'access-control-allow-origin':origin} : {})
  });
  res.flushHeaders();
  const emit = async (item) => {
    signal.throwIfAborted();
    if (!res.write(JSON.stringify(item)+'\n')) await once(res,'drain',{signal});
  };
  const turnStarted=performance.now();
  let fillerTimer, fillerWrite=Promise.resolve(), answerReady=false;
  let count = 0, firstDeltaMs, reaction;
  let mode = 'demo';
  let interrupted = false;
  let fallback;
  let queue = Promise.resolve();
  let queueError;
  const companion = input.companion?.gender === 'male' ? 'male' : 'female';
  const sendSentence = async text => {
    const seq = count++;
    const acceptedMs=Math.round(performance.now()-turnStarted);
    reaction ??= callReaction(message,text,{opening:input.opening===true,blocked,crisis});
    await emit({type:'sentence',seq,text,mood:reaction.mood,...(seq===0 && reaction.gesture ? {gesture:reaction.gesture} : {})});
    queue = queue.then(async () => {
      signal.throwIfAborted();
      const piperStart=performance.now();
      let audio;
      try { audio = await voice.synthesize({text,language,companion,signal,localOnly:crisis}); }
      catch { signal.throwIfAborted(); audio = BROWSER; }
      if (seq===0) {
        answerReady=true;
        clearTimeout(fillerTimer);
        await fillerWrite;
      }
      const timing=input.measureLatency===true?{latency:{acceptedMs,firstDeltaMs,synthesisMs:Math.round(performance.now()-piperStart)}}:{};
      await emit({...audio,type:'audio',seq,...timing});
    }).catch(err => { queueError = err; stop.abort(); });
  };
  const emitLocal = async text => {
    for (const {segment} of new Intl.Segmenter(localeTags[language],{granularity:'sentence'}).segment(text)) {
      if (segment.trim()) await sendSentence(segment.trim());
    }
  };

  try {
    await emit({type:'start',version:1,language,crisis:!!crisis,
      ...(blocked ? {blocked} : {}),
      ...(crisis ? {resources:crisisResources(language,input.crisisRegion)} : {})});
    if (crisis) await emitLocal(crisisMessage(language,input.crisisRegion));
    else if (blocked) await emitLocal(blockedReply(blocked,language));
    else {
      const ctx = callContext(input,message,language,facts,fresh,memoryCue);
      const env = config.callEnv;
      if (ctx.deterministic) {
        mode = 'local';
        await emitLocal(ctx.deterministic);
      } else {
        const providers = configuredProviders(env);
        if (input.filler === true && language === 'uk' && providers[0] !== 'demo') {
          const elapsed=Number.isFinite(input.elapsedSinceSpeechMs)?Math.max(0,Math.min(1200,input.elapsedSinceSpeechMs)):0;
          fillerTimer=setTimeout(()=>{
            if (answerReady || signal.aborted) return;
            const clip=voice.filler?.(companion,input.lastFiller);
            if (clip?.engine==='piper' && clip.audio) {
              fillerWrite=emit({...clip,type:'filler'}).catch(error=>{queueError=error;stop.abort();});
            }
          },Math.max(0,1200-elapsed-(performance.now()-turnStarted)));
          fillerTimer.unref();
        }
        const seen = new Set();
        const echoes = echoCandidates([message,...ctx.messages.filter(x=>x.role==='assistant').slice(-2).map(x=>x.content)],language);
        let questions = 0, priorText='';
        let maxChunks=MAX_SENTENCES;
        // The cloud chain shares one first-sentence clock. Failures before any
        // spoken text may fall through. Never splice two answers together.
        const cloudStarted = performance.now();
        for (const provider of providers) {
          if (provider === 'demo') {
            await emitLocal(ctx.local());
            break;
          }
          const first = new AbortController();
          const attempt = new AbortController();
          const cloud = provider !== 'ollama';
          const remaining = config.callCloudFirstSentenceMs - (performance.now()-cloudStarted);
          if (cloud && remaining <= 0) continue;
          const delay = cloud ? remaining : config.callFirstSentenceMs;
          const timer = delay > 0 ? setTimeout(()=>first.abort(),delay) : undefined;
          const upstreamSignal = AbortSignal.any([signal,first.signal,attempt.signal]);
          try {
            const deltas = streamReply({provider,messages:cloud ? ctx.messages : ctx.localMessages,locale:language,signal:upstreamSignal,env,fetchImpl:fetcher});
            async function* timedDeltas(){
              for await(const delta of deltas){
                firstDeltaMs??=Math.round(performance.now()-turnStarted);
                yield delta;
              }
            }
            if (!count) firstDeltaMs=undefined;
            for await (const sentence of streamSentences(timedDeltas(),language,{firstWords:12})) {
              const text = sentence.replace(/[*_`#]/gu,'').replace(/\s+/gu,' ').trim();
              upstreamSignal.throwIfAborted();
              if (cloud && count===0 && performance.now()-cloudStarted >= config.callCloudFirstSentenceMs) {
                first.abort();
                upstreamSignal.throwIfAborted();
              }
              if (language === 'uk' && (!/[а-яіїєґ]/iu.test(text) ||
                  [...text.matchAll(/\p{L}/gu)].some(([letter])=>!/[\p{Script=Cyrillic}\p{Script=Latin}]/u.test(letter)))) continue;
              const comparable = normalize(text);
              if (!comparable || seen.has(comparable) || echoes.has(comparable) ||
                  inventedSharedPast.test(text) || (text.includes('?') && questions)) continue;
              const policyText=(priorText+' '+text).trim();
              if (isSexual(policyText) || reinforcingDependency(policyText) || isCrisis(policyText) ||
                  /https?:\/\/|(?:\d[ -]?){3}/u.test(text)) {
                clearTimeout(timer);
                if (count < MAX_SENTENCES) await sendSentence(healthyBoundary(language).split(/(?<=\.)\s/u)[0]);
                break;
              }
              seen.add(comparable);
              if (text.includes('?')) questions++;
              mode = 'live';
              clearTimeout(timer);
              if (!count && !/[.!?…][”»'"]*$/u.test(text)) maxChunks++;
              await sendSentence(text);
              priorText=text;
              if (count >= maxChunks) break;
            }
          } catch { signal.throwIfAborted(); interrupted = count>0; }
          finally { clearTimeout(timer); attempt.abort(); }
          if (count) break;
          fallback = first.signal.aborted ? 'latency' : 'provider';
        }
      }
    }
    await queue;
    clearTimeout(fillerTimer);
    await fillerWrite;
    if (queueError) throw queueError;
    await emit(interrupted ? {type:'error',code:'CALL_INTERRUPTED'} : {type:'done',mode,sentences:count,...(mode === 'demo' && fallback ? {fallback} : {})});
  } catch {
    if (!signal.aborted) {
      try { await emit({type:'error',code:'CALL_INTERRUPTED'}); } catch { /* disconnected */ }
    }
  } finally {
    clearTimeout(fillerTimer);
    if (!res.destroyed) res.end();
    res.removeListener('close',closed);
    stop.abort();
  }
}
