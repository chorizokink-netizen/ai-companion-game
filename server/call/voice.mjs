import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { companionFamily, MARKO_ENABLED } from '../../shared/companion-roster.mjs';

const fillerLines = ['Хм…', 'Зараз подумаю.'];
const workerPath = fileURLToPath(new URL('./voice_worker.py', import.meta.url));
const browser = () => ({ engine: 'browser', audio: null, durationMs: null, visemes: [], timing: 'none' });
const idFor = value => {
  const symbol = value?.toLowerCase().normalize('NFC') || '';
  if (/[ааяɑɐæ]/u.test(symbol) || symbol === 'a') return 'A';
  if (/[еєɛəɜ]/u.test(symbol) || symbol === 'e') return 'E';
  if (/[иіїɪɨ]/u.test(symbol) || /^[iy]$/u.test(symbol)) return 'I';
  if (/[оɔ]/u.test(symbol) || symbol === 'o') return 'O';
  if (/[уюʊ]/u.test(symbol) || symbol === 'u') return 'U';
  if (/[мбп]/u.test(symbol) || /^[mbp]$/u.test(symbol)) return 'MBP';
  if (/[фвʋ]/u.test(symbol) || /^[fv]$/u.test(symbol)) return 'FV';
  return 'SIL';
};


// Wire names are avatar morph keys. TalkingHead strips no prefix itself;
// callers pass the corresponding short IDs to speakAudio (it prefixes them).
const legacyOculus = {A:'aa',E:'E',I:'I',O:'O',U:'U',MBP:'PP',FV:'FF',SIL:'sil'};
function oculusId(phone) {
  const clean=String(phone??'').normalize('NFD').toLowerCase()
    .replace(/[\p{M}ːˑˈˌʲʷ]/gu,'');
  if (['tʃ','dʒ','tɕ','dʑ','ʃ','ʒ','ɕ','ʑ','ч','ш','щ','ж'].includes(clean)) return 'CH';
  if (['ts','dz','s','z','ц','с','з'].includes(clean)) return 'SS';
  if (['t','d','л','l','ɫ','ʎ','т','д'].includes(clean)) return 'DD';
  if (['k','g','ɡ','x','ɣ','ɦ','h','q','к','х','ґ','г'].includes(clean)) return 'kk';
  if (['n','ɲ','ŋ','н'].includes(clean)) return 'nn';
  if (['r','ɾ','ɹ','р'].includes(clean)) return 'RR';
  if (['θ','ð'].includes(clean)) return 'TH';
  if (clean==='ʋ') return 'FF';
  if (['j','й','ɪ','ɨ'].includes(clean)) return 'I';
  if (['ə','ɐ','ɑ','æ','ʌ'].includes(clean)) return 'aa';
  if (['ɛ','ɘ','ɜ'].includes(clean)) return 'E';
  if (['ɔ','ɒ'].includes(clean)) return 'O';
  if (['ʊ','ʉ','w'].includes(clean)) return 'U';
  return legacyOculus[idFor(clean)]??'sil';
}

/** The visual timeline covers the entire sentence WAV, including leading and
 * trailing silence. Its start and duration arrays are integer milliseconds. */
export function talkingHeadTimeline(points,durationMs) {
  const poses=[];
  for(const {atMs,id} of points){
    const t=Math.max(0,Math.min(durationMs,Math.round(atMs)));
    if(t>=durationMs)continue;
    const prev=poses.at(-1);
    if(prev&&t<prev.t)continue;
    if(prev?.t===t)poses.pop();
    if(poses.at(-1)?.id!==id)poses.push({t,id});
  }
  if(!poses.length||poses[0].t>0)poses.unshift({t:0,id:'sil'});
  return {
    visemes:poses.map(p=>'viseme_'+p.id),
    vtimes:poses.map(p=>p.t),
    vdurations:poses.map((p,i)=>(poses[i+1]?.t??durationMs)-p.t),
  };
}

function compact(points, durationMs) {
  const result = [];
  for (const point of [{ atMs: 0, id: 'SIL' }, ...points, { atMs: durationMs, id: 'SIL' }]) {
    const last = result.at(-1);
    if (point.atMs > durationMs || (last && last.atMs > point.atMs)) continue;
    if (last?.atMs === point.atMs) result.pop();
    if (result.at(-1)?.id !== point.id || point.atMs === durationMs) result.push(point);
  }
  return result;
}

export function estimateVisemes(text, durationMs) {
  const symbols = [...text.normalize('NFC')].filter(s => !/\p{M}/u.test(s));
  const weight = s => /\s/u.test(s) ? 0.3 : /[,.!?;:—]/u.test(s) ? 1.1 : 1;
  const total = symbols.reduce((sum, s) => sum + weight(s), 0);
  let progress = 0;
  return compact(symbols.map(symbol => {
    const atMs = Math.round(progress * durationMs / total);
    progress += weight(symbol);
    return { atMs, id: idFor(symbol) };
  }), durationMs);
}

function wavDuration(wav) {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Unsupported voice audio');
  }
  let rate = 0;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const name = wav.toString('ascii', offset, offset + 4);
    const length = wav.readUInt32LE(offset + 4);
    if (name === 'fmt ' && length >= 16 && offset + 24 <= wav.length) rate = wav.readUInt32LE(offset + 16);
    if (name === 'data' && rate) {
      const ms = Math.round(1000 * Math.min(length, wav.length - offset - 8) / rate);
      if (ms > 0) return ms;
    }
    offset += 8 + length + (length % 2);
  }
  throw new Error('No voice audio');
}

function payload(engine, text, base64, alignment, sampleRate) {
  const durationMs = wavDuration(Buffer.from(base64, 'base64'));
  const aligned = Array.isArray(alignment) && alignment.length > 0 && sampleRate > 0;
  return {
    engine, audio: { mimeType: 'audio/wav', base64 }, durationMs,
    visemes: aligned
      ? compact(alignment.map(([symbol, sample]) => ({
        atMs: Math.round(sample * 1000 / sampleRate), id: idFor(symbol),
      })), durationMs)
      : estimateVisemes(text, durationMs),
    talkingHead: talkingHeadTimeline(aligned
      ? alignment.filter(([,sample])=>Number.isFinite(sample)&&sample>=0).map(([phone,sample])=>({
          atMs:sample*1000/sampleRate,id:oculusId(phone),
        }))
      : estimateVisemes(text,durationMs).map(({atMs,id})=>({atMs,id:legacyOculus[id]})),durationMs),
    timing: aligned ? 'aligned' : 'estimated',
  };
}

function worker({ env }) {
  const python = env.PIPER_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const childEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|LOCALAPPDATA|LD_LIBRARY_PATH)$/i.test(key))
  );
  const child = spawn(python, ['-u', workerPath, env.PIPER_MODEL], {
    stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: childEnv,
  });
  const reader = createInterface({ input: child.stdout });
  const pending = new Map();
  let resolveReady;
  let active = true;
  let loaded = false;
  let sequence = 0;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const initTimer = setTimeout(() => terminate(), 25_000);
  initTimer.unref();
  function terminate() {
    if (!active) return;
    active = false;
    clearTimeout(initTimer);
    resolveReady(false);
    reader.close();
    child.stdin.destroy();
    child.kill();
    for (const resolve of pending.values()) resolve(null);
    pending.clear();
  }
  child.on('error', terminate);
  child.stdin.on('error', terminate);
  child.on('exit', terminate);
  reader.on('line', line => {
    let output;
    try { output = JSON.parse(line); } catch { return terminate(); }
    if (output.ready) {
      loaded = true;
      clearTimeout(initTimer);
      resolveReady(true);
    } else {
      pending.get(output.id)?.(output.error ? null : output);
    }
  });
  return {
    ready, close: terminate,
    get active() { return active; },
    get usable() { return active && loaded; },
    run(text, speaker, signal) {
      if (!active || signal.aborted || pending.size >= 4) return Promise.resolve(null);
      return new Promise(resolve => {
        const id = ++sequence;
        const abort = () => { resolve(null); };
        const timeout = setTimeout(terminate, 3500);
        timeout.unref();
        function complete(output) {
          clearTimeout(timeout);
          pending.delete(id);
          signal.removeEventListener('abort', abort);
          resolve(output);
        }
        pending.set(id, complete);
        signal.addEventListener('abort', abort, { once: true });
        child.stdin.write(JSON.stringify({ id, text, speaker }) + '\n');
      });
    },
  };
}

export function createCallVoice({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const mode = env.CALL_TTS || 'piper';
  let piper;
  let closed = false;
  let restartAfter = 0;
  let clips = new Map(), warmedWorker, warming;
  function getPiper() {
    if (closed || !['piper', 'cloud'].includes(mode) || !env.PIPER_MODEL) return null;
    if (!piper?.active && Date.now() >= restartAfter) {
      piper = worker({ env });
      clips = new Map();
      restartAfter = Date.now() + 5000;
    }
    return piper;
  }
  const speakerFor = marko => Number((marko ? env.PIPER_MARKO_SPEAKER : env.PIPER_MIRA_SPEAKER) ?? (marko ? 1 : 0));
  return {
    warmup() {
      const local = getPiper();
      if (!local) return Promise.resolve(false);
      if (warmedWorker === local) return warming;
      warmedWorker = local;
      const cache = clips;
      warming = (async () => {
        if (!await local.ready) return false;
        // A phoneme-free run is not valid Piper input. Use a short private
        // discard run only for enabled speakers, then cache their dialogue fillers.
        for (const marko of MARKO_ENABLED ? [false,true] : [false]) {
          const speaker = speakerFor(marko);
          if (!await local.run('А.',speaker,AbortSignal.timeout(6000))) return false;
          for (const [id,text] of fillerLines.entries()) {
            const output = await local.run(text,speaker,AbortSignal.timeout(6000));
            if (!output) return false;
            cache.set(`${marko}:${id}`,{id,text,...payload('piper',text,output.base64,output.alignment,output.sampleRate)});
          }
        }
        return true;
      })().catch(()=>false);
      return warming;
    },
    filler(companion, previous) {
      return clips.get(`${MARKO_ENABLED && companionFamily(companion)==='marko'}:${previous===0?1:0}`);
    },
    close() { closed = true; piper?.close(); },
    async synthesize({ text, language = 'uk', companion, signal, localOnly = false }) {
      if (closed || signal?.aborted || typeof text !== 'string' || !text.trim() || text.length > 800) return browser();
      const marko = MARKO_ENABLED && [companion, companion?.gender, companion?.type, companion?.id]
        .some(value => companionFamily(value) === 'marko');
      try {
        if (mode === 'cloud' && !localOnly && env.CALL_CLOUD_TTS_API_KEY) {
          const deadline = AbortSignal.timeout(2200);
          const response = await fetchImpl('https://api.openai.com/v1/audio/speech', {
            method: 'POST', redirect:'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
            headers: { authorization: `Bearer ${env.CALL_CLOUD_TTS_API_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: env.CALL_CLOUD_TTS_MODEL || 'gpt-4o-mini-tts', input: text, response_format: 'wav',
              voice: (marko ? env.CALL_CLOUD_MARKO_VOICE : env.CALL_CLOUD_MIRA_VOICE) || (marko ? 'onyx' : 'nova'),
            }),
          });
          if (response.ok && response.body) {
            const chunks = [];
            let size = 0;
            for await (const chunk of response.body) {
              size += chunk.length;
              if (size > 1_850_000) throw new Error('Voice audio too large');
              chunks.push(chunk);
            }
            return payload('cloud', text, Buffer.concat(chunks).toString('base64'));
          }
          await response.body?.cancel();
        }
        if ((mode === 'piper' || localOnly) && /^uk(?:[-_]|$)/i.test(language)) {
          const local = getPiper();
          // Do not block the first turn on a cold model. Browser speech handles
          // this sentence while warmup finishes for the next turn.
          if (local?.usable) {
            const speaker = speakerFor(marko);
            const deadline = AbortSignal.timeout(1350);
            const output = await local.run(text, speaker, signal ? AbortSignal.any([signal, deadline]) : deadline);
            if (output) return payload('piper', text, output.base64, output.alignment, output.sampleRate);
          }
        }
      } catch {
        // A missing model, keys or service must not interrupt captions/the turn.
      }
      return browser();
    },
  };
}
