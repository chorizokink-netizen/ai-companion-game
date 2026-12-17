import { availableParallelism } from 'node:os';

const KEY = {openai:'OPENAI_API_KEY', claude:'ANTHROPIC_API_KEY', gemini:'GEMINI_API_KEY'};
const MAX_LINE = 128 * 1024;
const MAX_TOKENS = 180;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

const DEFAULT_MODEL = {claude:'claude-haiku-4-5-20251001',gemini:'gemini-3.5-flash-lite',openai:'gpt-6-luna',ollama:'gemma3:1b'};
const MODEL_VAR = {claude:'CALL_CLAUDE_MODEL',gemini:'CALL_GEMINI_MODEL',openai:'CALL_OPENAI_MODEL',ollama:'CALL_OLLAMA_MODEL'};
const hasKey = (name, env) => Boolean(env[KEY[name]]?.trim());

export function configuredProviders(env = process.env) {
  const name = env.CALL_PROVIDER?.trim() || env.LLM_PROVIDER?.trim() || 'auto';
  const clouds = Object.keys(KEY);
  if (!['auto','demo','ollama',...clouds].includes(name)) throw new Error('Unsupported CALL_PROVIDER');
  if (name === 'demo') return ['demo'];
  const order = (env.CALL_CLOUD_ORDER ?? 'claude,gemini,openai').split(',').map(x=>x.trim());
  if (!order.length || new Set(order).size !== order.length || order.some(x=>!clouds.includes(x))) {
    throw new Error('CALL_CLOUD_ORDER must list distinct cloud providers');
  }
  const enabled = name === 'auto' ? order.filter(p=>hasKey(p,env)) : clouds.includes(name) && hasKey(name,env) ? [name] : [];
  return [...enabled,'ollama','demo'];
}

export const configuredProvider = env => configuredProviders(env)[0];

function modelFor(provider, env) {
  return env[MODEL_VAR[provider]]?.trim() ||
    ((env.CALL_PROVIDER === provider || (provider === 'ollama' && (!env.CALL_PROVIDER || env.CALL_PROVIDER==='auto'))) && env.CALL_MODEL?.trim()) ||
    (env.PROVIDER === provider && env.CALL_PROVIDER === provider && env.MODEL?.trim()) || DEFAULT_MODEL[provider];
}

function requestFor(provider, env, messages) {
  const model = modelFor(provider,env);
  if (!/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(model) || model.length > 120 || model.split('/').some(s => s === '.' || s === '..')) {
    throw new Error('Set a valid CALL_MODEL or MODEL');
  }
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const dialogue = messages.filter(m => m.role !== 'system');
  const secret = KEY[provider] && env[KEY[provider]].trim();
  switch (provider) {
    case 'ollama': {
      const url = new URL(env.OLLAMA_URL || 'http://127.0.0.1:11434');
      if (!['http:', 'https:'].includes(url.protocol) || !LOCAL.has(url.hostname) ||
          url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('OLLAMA_URL must be a loopback origin');
      }
      return [url.origin + '/api/chat', {}, {
        model, messages, stream: true, keep_alive: '10m', think: false, options: {num_predict: 90, num_ctx: 2048, num_thread:Math.min(6,availableParallelism()), temperature:.35},
      }];
    }
    case 'openai':
      return ['https://api.openai.com/v1/chat/completions', {authorization: 'Bearer ' + secret}, {
        model, messages, stream: true, max_completion_tokens: MAX_TOKENS,
        ...(/^gpt-6-luna(?:-|$)/u.test(model) ? {reasoning_effort:'none'} : {}),
      }];
    case 'claude':
      return ['https://api.anthropic.com/v1/messages', {'x-api-key': secret, 'anthropic-version': '2023-06-01'}, {
        model, ...(system ? {system} : {}), messages: dialogue, stream: true, max_tokens: MAX_TOKENS,
      }];
    case 'gemini':
      return ['https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model.replace(/^models\//, '')) + ':streamGenerateContent?alt=sse', {'x-goog-api-key': secret}, {
        ...(system ? {systemInstruction: {parts: [{text: system}]}} : {}),
        contents: dialogue.map(m => ({role: m.role === 'assistant' ? 'model' : 'user', parts: [{text: m.content}]})),
        generationConfig: {maxOutputTokens: MAX_TOKENS, ...(/^gemini-2\.5-flash/u.test(model) ? {thinkingConfig:{thinkingBudget:0}} : {})},
      }];
    default: throw new Error('Unsupported call provider');
  }
}

// Incremental UTF-8 decode preserves letters split across transport chunks.
async function* lines(body, signal) {
  const reader = body.getReader();
  const utf8 = new TextDecoder();
  let buffer = '';
  let eof = false;
  try {
    for (;;) {
      signal.throwIfAborted();
      const {value, done} = await reader.read();
      signal.throwIfAborted();
      eof = done;
      buffer += done ? utf8.decode() : utf8.decode(value, {stream: true});
      let i;
      while ((i = buffer.search(/[\r\n]/)) !== -1) {
        if (i > MAX_LINE) throw new Error('Call provider frame too large');
        if (!done && i === buffer.length - 1 && buffer[i] === '\r') break;
        const line = buffer.slice(0, i);
        const width = buffer[i] === '\r' && buffer[i + 1] === '\n' ? 2 : 1;
        buffer = buffer.slice(i + width);
        yield line;
      }
      if (buffer.length > MAX_LINE + 1) throw new Error('Call provider frame too large');
      if (done) break;
    }
    if (buffer) yield buffer;
  } finally {
    if (!eof) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function* frames(body, mode, signal) {
  let payload = '';
  for await (const line of lines(body, signal)) {
    if (mode === 'ollama') {
      if (line.trim()) yield line;
    } else if (line === '') {
      if (payload) yield payload;
      payload = '';
    } else if (line === 'data' || line.startsWith('data:')) {
      const field = line.slice(5).replace(/^ /, '');
      payload = payload ? payload + '\n' + field : field;
      if (payload.length > MAX_LINE) throw new Error('Call provider frame too large');
    }
  }
  if (payload) yield payload;
}

function readDelta(provider, data) {
  if (data.error || data.type === 'error') throw new Error('Call provider stream failed');
  if (provider === 'ollama') return [data.message?.content, data.done === true];
  if (provider === 'openai') return [data.choices?.[0]?.delta?.content, false];
  if (provider === 'claude') return [
    data.type === 'content_block_delta' && data.delta?.type === 'text_delta' ? data.delta.text
      : data.type === 'content_block_start' && data.content_block?.type === 'text' ? data.content_block.text
      : undefined,
    data.type === 'message_stop',
  ];
  const candidate = data.candidates?.[0];
  return [
    candidate?.content?.parts?.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join(''),
    Boolean(candidate?.finishReason),
  ];
}

const DEMO = {
  uk: {
    identity:['Я цифровий компаньйон, а не людина. ', 'Якщо хочеш, можемо поговорити.'],
    hello:['Привіт, добре, що ти тут. ', 'Як проходить твій день?'],
    low:['Схоже, сьогодні було непросто. ', 'Хочеш розповісти, що найбільше виснажило?'],
    happy:['Звучить так, ніби це принесло тобі радість. ', 'Яка мить тобі особливо запам’яталася?'],
    bored:['Можемо придумати щось просте на кілька хвилин. ', 'Хочеться поговорити чи трохи відволіктися?'],
    generic:['Я слухаю. ', 'Про що тобі зараз хочеться поговорити?'],
  },
  en: {
    identity:['I’m a digital companion, not a person. ', 'We can talk if you’d like.'],
    hello:['Hi, it’s good to see you. ', 'How’s your day going?'],
    low:['That sounds like a rough day. ', 'Want to tell me what took the most out of you?'],
    happy:['That sounds like something worth enjoying. ', 'What was the best part?'],
    bored:['We could try something simple for a few minutes. ', 'Would you rather talk or take your mind off things?'],
    generic:['I’m listening. ', 'What’s on your mind right now?'],
  },
  pl: {
    identity:['Jestem cyfrowym towarzyszem, nie człowiekiem. ', 'Jeśli chcesz, możemy porozmawiać.'],
    hello:['Cześć, miło, że tu jesteś. ', 'Jak mija ci dzień?'],
    low:['Brzmi, jakby to był trudny dzień. ', 'Chcesz opowiedzieć, co najbardziej cię zmęczyło?'],
    happy:['Brzmi, jakby to dało ci sporo radości. ', 'Która chwila była najlepsza?'],
    bored:['Możemy znaleźć coś prostego na kilka minut. ', 'Wolisz porozmawiać czy zająć czymś myśli?'],
    generic:['Słucham. ', 'O czym masz ochotę teraz porozmawiać?'],
  },
};

function demoChunks(messages, locale) {
  const language = locale.toLowerCase().split(/[-_]/u)[0];
  const text = messages.findLast(m => m.role === 'user')?.content.toLowerCase() || '';
  const theme = /ти справжн|ти людина|ти ші|хто ти|are you (?:real|(?:a )?(?:human|person|bot|ai))|who are you|czy jesteś (?:prawdziw|człowiek|bot)|kim jesteś/u.test(text) ? 'identity'
    : /сумно|поганий день|важкий день|втомився|втомилася|sad|bad day|tired|smutno|zły dzień|zmęcz/.test(text) ? 'low'
    : /нудно|засумував|bored|nudz/.test(text) ? 'bored'
    : /радію|щаслив|вдалося|happy|excited|cieszę|udało/.test(text) ? 'happy'
    : /^(привіт|добрий день|доброго дня|hello|hi\b|cześć|dzień dobry)/.test(text.trim()) ? 'hello'
    : 'generic';
  return (DEMO[language] || DEMO.uk)[theme];
}

/** Selects a provider explicitly, then yields only assistant-visible text deltas. */
export async function* streamReply({messages, locale = 'uk', signal, env = process.env, provider = configuredProvider(env), fetchImpl = fetch}) {
  signal?.throwIfAborted();
  if (provider === 'demo') {
    for (const text of demoChunks(messages, locale)) {
      signal?.throwIfAborted();
      yield text;
    }
    return;
  }
  const [url, keys, data] = requestFor(provider, env, messages);
  const number = Number(env.CALL_PROVIDER_TIMEOUT_MS || env.PROVIDER_TIMEOUT_MS);
  const milliseconds = Number.isFinite(number) ? Math.min(90_000, Math.max(50, Math.trunc(number))) : 20_000;
  const timeout = AbortSignal.timeout(milliseconds);
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetchImpl(url, {
    method: 'POST', headers: {'content-type': 'application/json', ...keys}, body: JSON.stringify(data),
    signal: abort, redirect: 'error',
  });
  if (!res.ok || !res.body) {
    if (res.body) void res.body.cancel().catch(() => {});
    throw new Error('Call provider unavailable');
  }
  let hasText = false;
  let completed = false;
  for await (const frame of frames(res.body, provider, abort)) {
    if (frame === '[DONE]') { completed = true; break; }
    let parsed;
    try { parsed = JSON.parse(frame); }
    catch { throw new Error('Invalid call provider frame'); }
    const [text, done] = readDelta(provider, parsed);
    if (typeof text === 'string' && text) {
      hasText ||= Boolean(text.trim());
      yield text;
    }
    if (done) { completed = true; break; }
  }
  abort.throwIfAborted();
  if (!completed) throw new Error('Incomplete call provider stream');
  if (!hasText) throw new Error('Call provider returned no text');
}

// Optional loopback-only preload. No user text or credentials; never keep startup waiting.
export async function warmCallModel(env, fetchImpl = fetch) {
  if (env.CALL_OLLAMA_WARMUP === '0' || !configuredProviders(env).includes('ollama')) return;
  const [url,,data] = requestFor('ollama',env,[]);
  const res = await fetchImpl(url,{
    method:'POST',headers:{'content-type':'application/json'},redirect:'error',
    body:JSON.stringify({...data,stream:false}),signal:AbortSignal.timeout(90_000)
  });
  if (!res.ok) { await res.body?.cancel(); throw Error('Model preload failed'); }
  await res.json();
}

export const MAX_SENTENCE_LENGTH = 240;
const BOUNDARY_WAIT_MS = 45;
const TITLES = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e',
  'пан', 'проф', 'ім', 'вул', 'млн', 'тис', 'р', 'ст', 'напр', 'тощо',
  'mgr', 'inż', 'ul', 'np', 'itd', 'itp', 'godz', 'tzn', 'św',
]);

function firstSentence(buffer, complete = false) {
  for (const match of buffer.matchAll(/([.!?…]+)(?:["'’”»\])}]+)?/gu)) {
    const end = match.index + match[0].length;
    const next = buffer[end];
    if (!next && !complete) continue; // wait briefly for adjacent punctuation / a closing quote
    if (next && !/\s|\p{Lu}/u.test(next)) continue;
    if (match[1] === '.') {
      const prefix = buffer.slice(0, match.index);
      const word = prefix.match(/(?:[\p{L}]+\.)*[\p{L}]+$/u)?.[0];
      if (word && (TITLES.has(word.toLowerCase()) ||
          /^[\p{Lu}]$/u.test(word) || /^(?:[\p{L}]\.)+[\p{L}]$/u.test(word))) continue;
      if (!next && /\d$/u.test(prefix)) continue;
    }
    return end;
  }
  return 0;
}

function forcedCut(buffer) {
  const punctuationSafe = buffer.slice(0, MAX_SENTENCE_LENGTH);
  const lastSpace = punctuationSafe.search(/\s\S*$/u);
  if (lastSpace >= MAX_SENTENCE_LENGTH / 2) return lastSpace + 1;
  return /[\uD800-\uDBFF]$/u.test(punctuationSafe) ? MAX_SENTENCE_LENGTH - 1 : MAX_SENTENCE_LENGTH;
}

/** Bounded buffers, preserving decimals/initials and silently spaced sentence boundaries. */
export async function* streamSentences(chunks, locale = 'uk', { firstWords = 0 } = {}) {
  // Supported locales share Latin/Cyrillic punctuation; locale remains part of the call contract.
  void locale;
  const source = chunks[Symbol.asyncIterator]?.() || chunks[Symbol.iterator]();
  let pending;
  let buffer = '';
  let finished = false;
  let first = firstWords;
  // Wait for the next separator so a token split cannot cut a word in half.
  const earlyBoundary = () => {
    if (!first) return 0;
    const words = [...buffer.matchAll(/\S+(?=\s)/gu)];
    const natural = words.slice(7, first).find(w=>/[,;:—]$/.test(w[0]));
    const end = natural ?? words[first - 1];
    return end ? end.index + end[0].length : 0;
  };
  const boundary = (complete = false) => {
    const sentence=firstSentence(buffer, complete), early=earlyBoundary();
    return sentence && early ? Math.min(sentence, early) : sentence || early;
  };
  try {
    for (;;) {
      let cut;
      while ((cut = boundary()) || buffer.length > MAX_SENTENCE_LENGTH) {
        if (!cut || cut > MAX_SENTENCE_LENGTH) cut = forcedCut(buffer);
        const sentence = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut).trimStart();
        if (sentence) { first = 0; yield sentence; }
      }
      pending ??= Promise.resolve().then(() => source.next());
      let timer;
      const waitCut = boundary(true);
      let result;
      try {
        result = waitCut ? await Promise.race([
          pending, new Promise(resolve => { timer = setTimeout(() => resolve(null), BOUNDARY_WAIT_MS); }),
        ]) : await pending;
      } finally {
        clearTimeout(timer);
      }
      if (!result) {
        const sentence = buffer.slice(0, waitCut).trim();
        buffer = buffer.slice(waitCut).trimStart();
        if (sentence) { first = 0; yield sentence; }
        continue;
      }
      pending = undefined;
      if (result.done) {
        finished = true;
        const tail = buffer.trim();
        if (tail) yield tail;
        return;
      }
      buffer += result.value;
    }
  } finally {
    if (!finished && source.return) {
      // If a reader is still in-flight after the sentence timer fired, don't hold
      // the caller in cleanup; its AbortSignal is responsible for closing the fetch.
      if (pending) void Promise.resolve(source.return()).catch(() => {});
      else await source.return();
    }
  }
}
