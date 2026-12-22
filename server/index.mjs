import {selectCallFacts,utteranceFacts} from './call/facts.mjs';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { activityOf,clean,compose,demoReply,isRepeatedReply } from './character.mjs';
import { createHmac,randomBytes } from 'node:crypto';
import { createMemory,extractFacts,memoryOwner } from './memory.mjs';
import { isNameQuestion,isProfileKind } from '../shared/profile-facts.mjs';
import { blockedReply,isCrisis,isSexual,isUnderage,languageOf } from './policy.mjs';
import { configuredProviders, warmCallModel } from './call/providers.mjs';
import { createCallVoice } from './call/voice.mjs';
import { callFacts, callCrisis } from './call/conversation.mjs';
import { callSessions, recentCallCue, validCallId } from './call/session.mjs';
import { serveCall } from './call/route.mjs';
import { callTranscriptionRoute, createCallTranscriber } from './call/transcription.mjs';
import {crisisMessage} from '../shared/crisis.mjs';
import {companionFamily, MARKO_ENABLED} from '../shared/companion-roster.mjs';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BODY_BYTES = 16_384;
const MAX_TOKENS = 240;
export const CRISIS_REPLY = crisisMessage('uk');

const integer = (x, fallback, min, max) => {
  const n = Number(x ?? fallback);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error('Invalid numeric configuration');
  return n;
};
const exactOrigin = (value) => {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.origin !== value) {
    throw new Error('ALLOWED_ORIGINS requires exact origins without a path or trailing slash');
  }
  return value;
};
const isLocalOrigin = (origin) => {
  try { return LOOPBACK.has(new URL(origin).hostname); } catch { return false; }
};

export function configFromEnv(env = process.env) {
  let provider = env.PROVIDER || 'ollama';
  if (!['ollama','openai','claude','gemini','demo'].includes(provider)) throw new Error('Unsupported PROVIDER');
  const apiKey = {openai:env.OPENAI_API_KEY,claude:env.ANTHROPIC_API_KEY,gemini:env.GEMINI_API_KEY}[provider]?.trim();
  if (!['ollama','demo'].includes(provider) && !apiKey) provider = 'demo';
  const model = clean(env.MODEL, 120) || (provider === 'ollama' ? 'qwen2.5:3b' : provider === 'demo' ? 'demo' : '');
  if (!model || !/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(model)) throw new Error('Set a valid MODEL');
  const token = env.ACCESS_TOKEN?.trim() || '';
  if (token && !/^[0-9a-f]{64}$/i.test(token)) throw new Error('ACCESS_TOKEN must be 64 hexadecimal characters');
  const callsUseCloud = configuredProviders(env).some(p=>!['ollama','demo'].includes(p));
  const cloudTts = env.CALL_TTS === 'cloud' && env.CALL_CLOUD_TTS_API_KEY?.trim();
  if ((!['ollama','demo'].includes(provider) || callsUseCloud || cloudTts) && !token) {
    throw new Error('Set ACCESS_TOKEN before enabling a cloud provider');
  }
  const ollama = new URL(env.OLLAMA_URL || 'http://127.0.0.1:11434');
  if (!['http:', 'https:'].includes(ollama.protocol) || !LOOPBACK.has(ollama.hostname) || ollama.username || ollama.password || ollama.pathname !== '/' || ollama.search || ollama.hash) {
    throw new Error('OLLAMA_URL must be a loopback origin');
  }
  const origins = new Set((env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => s.trim()).filter(Boolean).map(exactOrigin));
  return {
    provider, model, apiKey, token, origins, ollama: ollama.origin, host: '127.0.0.1',
    callEnv:{...env, OLLAMA_URL:ollama.origin},
    callCloudFirstSentenceMs:integer(env.CALL_CLOUD_FIRST_SENTENCE_MS,1200,100,1200),
    callFirstSentenceMs:integer(env.CALL_FIRST_SENTENCE_MS,4500,0,15000),
    port: integer(env.PORT, 8787, 1, 65535),
    timeout: integer(env.PROVIDER_TIMEOUT_MS, 20000, 1000, 90000),
    perMinute: integer(env.MAX_REQUESTS_PER_MINUTE, 12, 1, 120),
    memoryPath: env.MEMORY_DB || fileURLToPath(new URL('./data/memory.db', import.meta.url))
  };
}

export async function generate(config, context, fetcher = fetch) {
  const { provider, model, apiKey, ollama, timeout } = config;
  const { system, messages } = context;
  const choices = {
    ollama: () => [
      ollama + '/api/chat', {}, {model, messages:[{role:'system', content:system}, ...messages], stream:false, options:{num_predict:MAX_TOKENS}},
      d => d.message?.content
    ],
    openai: () => [
      'https://api.openai.com/v1/chat/completions', {Authorization:'Bearer ' + apiKey},
      {model, messages:[{role:'system', content:system}, ...messages], max_completion_tokens:MAX_TOKENS},
      d => d.choices?.[0]?.message?.content
    ],
    claude: () => [
      'https://api.anthropic.com/v1/messages', {'x-api-key':apiKey, 'anthropic-version':'2023-06-01'},
      {model, system, messages, max_tokens:MAX_TOKENS},
      d => d.content?.filter(x => x.type === 'text').map(x => x.text).join('\n')
    ],
    gemini: () => [
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent',
      {'x-goog-api-key':apiKey},
      {systemInstruction:{parts:[{text:system}]}, contents:messages.map(x => ({role:x.role === 'assistant' ? 'model' : 'user', parts:[{text:x.content}]})), generationConfig:{maxOutputTokens:MAX_TOKENS}},
      d => d.candidates?.[0]?.content?.parts?.filter(x => !x.thought).map(x => x.text || '').join('')
    ]
  };
  const [url, credentials, data, extract] = choices[provider]();
  const res = await fetcher(url, {
    method:'POST', headers:{'content-type':'application/json', ...credentials}, body:JSON.stringify(data),
    redirect:'error', signal:AbortSignal.timeout(timeout)
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('Provider unavailable');
  }
  const content = clean(extract(await res.json()), 1600);
  if (!content) throw new Error('Provider returned no text');
  return content;
}

const equalToken = (auth, token) => {
  if (typeof auth !== 'string' || !/^Bearer [0-9a-f]{64}$/i.test(auth)) return false;
  return timingSafeEqual(Buffer.from(auth.slice(7)), Buffer.from(token));
};

async function readJson(req) {
  const invalid = (status) => Object.assign(new Error('Invalid request'), { status });
  const length = req.headers['content-length'];
  if (length && Number(length) > MAX_BODY_BYTES) {
    req.resume();
    throw invalid(413);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn:false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      req.resume();
      throw invalid(413);
    }
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
    return input;
  } catch { throw invalid(400); }
}

function appWarmup(voice) {
  Promise.resolve().then(() => voice.warmup?.()).catch(() => {});
}

export function createApp(config, fetcher = fetch, {voice = createCallVoice({env:config.callEnv,fetchImpl:fetcher}), transcribe=createCallTranscriber({env:config.callEnv,fetchImpl:fetcher})} = {}) {
  appWarmup(voice);
  let starts = [], inflight = 0;
  let warmStarted=-Infinity, warming=false;
  const warm=()=>{
    appWarmup(voice);
    if(warming||performance.now()-warmStarted<45_000)return;
    warmStarted=performance.now(); warming=true;
    void warmCallModel(config.callEnv,fetcher).catch(()=>{}).finally(()=>{warming=false});
  };
  const memory = createMemory(config.memoryPath);
  // Raw transcripts and facts are only for explicit synthetic, local QA.
  const qaSalt=config.memoryPath===':memory:'&&config.callEnv.CALL_MEMORY_QA==='1'&&config.token ? randomBytes(32) : null;
  const qaTag=value=>value ? createHmac('sha256',qaSalt).update(value).digest('hex').slice(0,12) : null;
  const knownMinors = new Set();
  const serveTranscription=callTranscriptionRoute(transcribe,config.perMinute,req=>{
    const owner=memoryOwner(req.headers['x-memory-key']);
    if(config.callEnv.CALL_WHISPER_HINTS==='0'||!owner||knownMinors.has(owner))return [];
    try { return memory.callFacts(owner); } catch { return []; }
  });
  const pendingWrites = new Map();
  const sessions = callSessions();
  const sweepSessions = setInterval(sessions.sweep,60_000).unref();
  const app = createServer({ headersTimeout:8000, requestTimeout:12000, maxHeaderSize:8192 }, async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, data, extra = {}) => {
      res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store',
        'x-content-type-options':'nosniff', 'vary':'Origin',
        ...(origin && config.origins.has(origin) ? {'access-control-allow-origin':origin} : {}), ...extra});
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (origin && !config.origins.has(origin)) return send(403, {error:'ORIGIN_NOT_ALLOWED'});
    const memoryMatch = /^\/api\/memory(?:\/([1-9]\d{0,14}))?$/.exec(req.url);
    const call = req.url === '/api/call/turn';
    const warmCall = req.url === '/api/call/warm';
    const endCall = req.url === '/api/call/end';
    const transcribing = req.url === '/api/call/transcribe';
    if (!call && !warmCall && !endCall && !transcribing && !memoryMatch && req.url !== '/api/chat' && req.url !== '/api/health') return send(404, {error:'NOT_FOUND'});
    if (req.method === 'OPTIONS') return send(204, undefined, {
      'access-control-allow-methods':'GET, POST, DELETE, OPTIONS', 'access-control-allow-headers':'Content-Type, Authorization, X-Memory-Key',
      'access-control-max-age':'600'
    });
    let localHost = false;
    try { localHost = LOOPBACK.has(new URL('http://' + req.headers.host).hostname); } catch {}
    const proxied = ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','cf-connecting-ip','cf-ray','via']
      .some(header => req.headers[header] !== undefined);
    const localDirect = localHost && !proxied && (!origin || isLocalOrigin(origin));
    if ((config.token && !equalToken(req.headers.authorization, config.token)) || (!config.token && !localDirect)) {
      return send(401, {error:'ACCESS_TOKEN_REQUIRED'});
    }
    if (transcribing) return serveTranscription(req,res,send);
    if (warmCall) {
      if (req.method !== 'POST') return send(405,{error:'METHOD_NOT_ALLOWED'});
      req.resume();
      warm();
      return send(202,{ok:true});
    }
    const owner = memoryOwner(req.headers['x-memory-key']);
    if (req.method === 'GET' && req.url === '/api/health') return send(200, {ok:true,mode:config.provider === 'demo' ? 'demo' : 'live',speechFallback:Boolean(transcribe)});
    if (memoryMatch) {
      if (!owner) return send(401, {error:'MEMORY_KEY_REQUIRED'});
      try {
        if (req.method === 'GET' && !memoryMatch[1]) return send(200, {facts:memory.list(owner)});
        if (req.method === 'DELETE') {
          const deleted = memoryMatch[1] ? memory.remove(owner,Number(memoryMatch[1])) : memory.clear(owner);
          sessions.discard(owner);
          for (const pending of pendingWrites.get(owner) ?? []) pending.cancelled = true;
          return send(200,{deleted});
        }
        return send(405,{error:'METHOD_NOT_ALLOWED'});
      } catch { return send(503,{error:'MEMORY_UNAVAILABLE'}); }
    }
    if (req.method !== 'POST' || (!call && !endCall && req.url !== '/api/chat')) return send(405, {error:'METHOD_NOT_ALLOWED'});
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, {error:'JSON_REQUIRED'});
    try {
      const input = await readJson(req);
      if (endCall) {
        if (!owner) return send(401,{error:'MEMORY_KEY_REQUIRED'});
        if (!validCallId(input.callId)) return send(400,{error:'INVALID_CALL_ID'});
        const summary=sessions.finish(owner,input.callId,facts=>memory.add(owner,facts));
        if (summary.length) {
          for (const pending of pendingWrites.get(owner) ?? []) {
            for (const fact of summary) if (pending.profile.has(fact.kind)) pending.superseded.add(fact.kind);
          }
        }
        return send(200,{remembered:summary.length});
      }
      if (call && input.callId !== undefined && !validCallId(input.callId)) return send(400,{error:'INVALID_CALL_ID'});
      // A stale install or direct client can still send the retired persona.
      // Migrate to Mira before building chat prompts or selecting any voice.
      const legacy = input.companion;
      if (!MARKO_ENABLED && ([
        legacy, legacy?.id, legacy?.gender, legacy?.type, legacy?.name
      ].some(value => companionFamily(value) === 'marko') || /^марко$/iu.test(String(legacy?.name ?? '').trim()))) {
        input.companion = {id:'mira',gender:'female'};
      }
      const message = clean(input.message, 1200);
      if (!message) return send(400, {error:'MESSAGE_REQUIRED'});
      const language = languageOf(message,input.language);
      if (call) {
        const crisis = callCrisis(message);
        const minor = !crisis && (isUnderage(message) || (owner && knownMinors.has(owner)));
        if (minor && owner) {
          sessions.discard(owner);
          if (knownMinors.size < 10000) knownMinors.add(owner);
        }
        if (!crisis && !minor && input.adultConfirmed !== true) return send(403,{error:'ADULT_CONFIRMATION_REQUIRED'});
        const blocked = minor ? 'underage' : (!crisis && isSexual(message) ? 'sexual' : undefined);
        const now = Date.now();
        starts = starts.filter(t => t > now - 60_000);
        // Keep crisis contacts immediately available even when both TTS slots are busy.
        const busy = inflight >= 2 || starts.length >= config.perMinute;
        if (busy && !crisis) return send(429,{error:'TRY_AGAIN_LATER'},{'retry-after':'60'});
        if (!busy) { starts.push(now); inflight++; }
        const turnStarted=performance.now();
        const trace=input.measureLatency===true&&typeof input.traceId==='string'&&/^[a-f0-9]{16}$/u.test(input.traceId)&&config.callEnv.CALL_TRACE==='1'
          ? data=>console.error('CALL_TRACE '+JSON.stringify({id:input.traceId,...data})) : undefined;
        const canRemember=Boolean(!crisis&&!blocked&&owner);
        const active=canRemember&&input.callId?sessions.active(owner,input.callId):null;
        const remember=canRemember&&!input.opening&&(!input.callId||(active&&!active.ended));
        const qa=qaSalt&&localDirect&&LOOPBACK.has(req.socket.remoteAddress)&&trace&&!blocked&&!crisis
          ? event=>trace({stage:'memory-qa',owner:qaTag(owner),call:qaTag(input.callId),...event}) : undefined;
        qa?.({step:'transcript',text:message,language,opening:input.opening===true,active:!!active&&!active.ended,willStore:!!remember});
        const job=remember?{cancelled:false,profile:new Set(),superseded:new Set()}:null;
        if(job){
          if(!pendingWrites.has(owner))pendingWrites.set(owner,new Set());
          pendingWrites.get(owner).add(job);
        }
        try {
          const searchStart=performance.now();
          const stored=canRemember?memory.callFacts(owner):[];
          const memoryCue=active&&!active.ended&&!active.greeted?recentCallCue(message,stored,language):undefined;
          if(active&&!active.ended)active.greeted=true;
          const facts=selectCallFacts([],stored,message);
          qa?.({step:'lookup',found:facts.map(({kind,text})=>({kind,text}))});
          trace?.({stage:'lookup',atMs:searchStart-turnStarted,durationMs:performance.now()-searchStart,serverTime:performance.timeOrigin+searchStart});
          const callVoice=busy?{synthesize:async()=>({engine:'browser',audio:null,durationMs:null,visemes:[],timing:'none'})}:voice;
          return await serveCall({req,res,input,message,language,facts,fresh:[],memoryCue,blocked,crisis,config,voice:callVoice,fetcher,turnStarted,qa});
        } finally {
          if(!busy)inflight--;
          if(!job)qa?.({step:'write',saved:[],skipped:true});
          if(job)setImmediate(()=>{
            const start=performance.now();
            try {
              if(job.cancelled||knownMinors.has(owner)){qa?.({step:'write',saved:[],skipped:true});return;}
              const fresh=[...callFacts(message),...utteranceFacts(message,language)].map(f=>({...f,updatedAt:now}));
              trace?.({stage:'extract',atMs:start-turnStarted,durationMs:performance.now()-start});
              if(fresh.length)memory.add(owner,fresh);
              if(qa){
                const after=memory.list(owner);
                qa({step:'write',saved:fresh.filter(f=>after.some(x=>x.kind===f.kind&&x.text===f.text&&x.updatedAt===f.updatedAt)).map(({kind,text})=>({kind,text}))});
              }
              if(!fresh.length)return;
              if(active&&!active.ended)sessions.add(active,fresh);
              for(const pending of pendingWrites.get(owner)??[]){
                for(const fact of fresh)if(pending.profile.has(fact.kind))pending.superseded.add(fact.kind);
              }
            } catch { trace?.({stage:'write-failed'}); qa?.({step:'write',saved:[],error:true}); }
            finally {
              const writes=pendingWrites.get(owner);
              writes?.delete(job);
              if(!writes?.size)pendingWrites.delete(owner);
            }
          }).unref();
        }
      }
      const mode = config.provider === 'demo' ? 'demo' : 'live';
      if (isCrisis(message)) return send(200, {reply:crisisMessage(language,input.crisisRegion),mode,language,crisis:true});
      if (isUnderage(message) || (owner && knownMinors.has(owner))) {
        if (owner && knownMinors.size < 10000) knownMinors.add(owner);
        return send(200,{reply:blockedReply('underage',language),mode,language,blocked:'underage'});
      }
      if (input.adultConfirmed !== true) return send(403,{error:'ADULT_CONFIRMATION_REQUIRED'});
      if (isSexual(message)) return send(200,{reply:blockedReply('sexual',language),mode,language,blocked:'sexual'});
      const now = Date.now();
      starts = starts.filter(t => t > now - 60_000);
      if (inflight >= 2 || starts.length >= config.perMinute) return send(429, {error:'TRY_AGAIN_LATER'}, {'retry-after':'60'});
      starts.push(now);
      if (isNameQuestion(message)) {
        return send(200,{reply:demoReply(message,language,activityOf(input),[],[{kind:'name',text:memory.name(owner)}],input),mode,language});
      }
      inflight++;
      const extracted = extractFacts(message);
      const profile = new Set(extracted.filter(f=>isProfileKind(f.kind)).map(f=>f.kind));
      const pending = {cancelled:false,profile,superseded:new Set()};
      if (owner) {
        if (!pendingWrites.has(owner)) pendingWrites.set(owner,new Set());
        pendingWrites.get(owner).add(pending);
      }
      try {
        const activity = activityOf(input);
        const facts = memory.relevant(owner,message,activity.id + ' ' + activity.scene);
        const mergedFacts = [...extracted.filter(f=>profile.has(f.kind)),...facts.filter(f=>!profile.has(f.kind))];
        let reply;
        let replyMode = mode;
        if (mode === 'live') {
          try {
            reply = await generate(config,compose(input,message,mergedFacts,activity,language),fetcher);
            if (isRepeatedReply(reply,input)) { reply = ''; replyMode = 'demo'; }
          }
          catch { replyMode = 'demo'; }
        }
        if (!reply) reply = demoReply(message,language,activity,extracted,facts,input);
        if (isSexual(reply) && replyMode === 'live') return send(200,
          {reply:blockedReply('sexual',language),mode:replyMode,language,blocked:'sexual'});
        if (!pending.cancelled) {
          const writable = extracted.filter(f=>!pending.superseded.has(f.kind));
          memory.add(owner,writable);
          // A slow older reply must not revert a newer successful update.
          for (const earlier of pendingWrites.get(owner) ?? []) {
            if (earlier === pending) break;
            for (const f of writable) if (earlier.profile.has(f.kind)) earlier.superseded.add(f.kind);
          }
        }
        return send(200,{reply,mode:replyMode,language});
      } finally {
        if (owner) {
          const writes = pendingWrites.get(owner);
          writes.delete(pending);
          if (!writes.size) pendingWrites.delete(owner);
        }
        inflight--;
      }
    } catch (e) {
      const code = e.status === 413 ? 413 : e.status === 400 ? 400 : 503;
      return send(code, {error:code === 413 ? 'BODY_TOO_LARGE' : code === 400 ? 'INVALID_JSON' : 'PROVIDER_UNAVAILABLE'});
    }
  });
  app.on('callWarmup',warm);
  app.once('close', () => { clearInterval(sweepSessions); memory.close(); voice.close?.(); });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = configFromEnv();
    const app = createApp(config);
    app.on('error', () => { console.error('Cannot open server port'); process.exitCode = 1; });
    app.listen(config.port, config.host, () => {
      console.log('Companion API: http://' + config.host + ':' + config.port);
      app.emit('callWarmup');
    });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
