import { once } from 'node:events';
import { crisisMessage, crisisResources } from '../../shared/crisis.mjs';
import { blockedReply, isCrisis, isSexual } from '../policy.mjs';
import { callContext, healthyBoundary, reinforcingDependency } from './conversation.mjs';
import { configuredProvider, streamReply, streamSentences } from './providers.mjs';

const MAX_SENTENCES = 3;
const BROWSER = {engine:'browser',audio:null,durationMs:null,visemes:[],timing:'none'};
const localeTags = {uk:'uk-UA',pl:'pl-PL',en:'en-GB'};
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const echoCandidates = (lines, language) => {
  const segmenter = new Intl.Segmenter(localeTags[language],{granularity:'sentence'});
  return new Set(lines.flatMap(line=>Array.from(segmenter.segment(line),({segment})=>normalize(segment)))
    .filter(line=>line.split(' ').length>=3));
};

export async function serveCall({req,res,input,message,language,facts,fresh,blocked,crisis,config,voice,fetcher}) {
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
  let count = 0;
  let mode = 'demo';
  let interrupted = false;
  let fallback;
  let queue = Promise.resolve();
  let queueError;
  const companion = input.companion?.gender === 'male' ? 'male' : 'female';
  const sendSentence = async text => {
    const seq = count++;
    await emit({type:'sentence',seq,text});
    queue = queue.then(async () => {
      signal.throwIfAborted();
      let audio;
      try { audio = await voice.synthesize({text,language,companion,signal,localOnly:crisis}); }
      catch { signal.throwIfAborted(); audio = BROWSER; }
      await emit({...audio,type:'audio',seq});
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
      const ctx = callContext(input,message,language,facts,fresh);
      const env = config.callEnv;
      if (ctx.deterministic) {
        mode = 'local';
        await emitLocal(ctx.deterministic);
      } else if (configuredProvider(env) === 'demo') {
        await emitLocal(ctx.local());
      } else {
        // CPU-only Ollama can stall well past the conversational budget.
        // Fall back before speaking any model text; do not splice replies.
        const first = new AbortController();
        const delay = config.callFirstSentenceMs;
        const timer = delay > 0 ? setTimeout(()=>first.abort(),delay) : undefined;
        const upstreamSignal = AbortSignal.any([signal,first.signal]);
        const seen = new Set();
        const echoes = echoCandidates([message,...ctx.messages.filter(x=>x.role==='assistant').slice(-2).map(x=>x.content)],language);
        let questions = 0;
        try {
          const deltas = streamReply({messages:ctx.messages,locale:language,signal:upstreamSignal,env,fetchImpl:fetcher});
          for await (const sentence of streamSentences(deltas,language)) {
            const text = sentence.replace(/[*_`#]/gu,'').replace(/\s+/gu,' ').trim();
            upstreamSignal.throwIfAborted();
            if (language === 'uk' && !/[а-яіїєґ]/iu.test(text)) continue;
            const comparable = normalize(text);
            if (!comparable || seen.has(comparable) || echoes.has(comparable) || (text.includes('?') && questions)) continue;
            if (isSexual(text) || reinforcingDependency(text) || isCrisis(text) ||
                /https?:\/\/|(?:\d[ -]?){3}/u.test(text)) {
              clearTimeout(timer);
              if (count < MAX_SENTENCES) await sendSentence(healthyBoundary(language).split(/(?<=\.)\s/u)[0]);
              break;
            }
            seen.add(comparable);
            if (text.includes('?')) questions++;
            mode = 'live';
            clearTimeout(timer);
            await sendSentence(text);
            if (count >= MAX_SENTENCES) break;
          }
        } catch { signal.throwIfAborted(); interrupted = count>0; }
        finally { clearTimeout(timer); }
        if (!count) {
          fallback = first.signal.aborted ? 'latency' : 'provider';
          await emitLocal(ctx.local());
        }
      }
    }
    await queue;
    if (queueError) throw queueError;
    await emit(interrupted ? {type:'error',code:'CALL_INTERRUPTED'} : {type:'done',mode,sentences:count,...(fallback ? {fallback} : {})});
  } catch {
    if (!signal.aborted) {
      try { await emit({type:'error',code:'CALL_INTERRUPTED'}); } catch { /* disconnected */ }
    }
  } finally {
    if (!res.destroyed) res.end();
    res.removeListener('close',closed);
    stop.abort();
  }
}
