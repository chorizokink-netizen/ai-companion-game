const idle = Object.freeze({source: 'idle', level: 0})
const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x))
const now = () => performance.now() / 1000
const vowels = /[aeiouyąęóіяєиїаеоуью]+/giu

/** Synthesizers without PCM: use audible start, real boundaries when supplied,
 * and text-derived syllable timing where the OS emits no word callbacks. */
export function pronunciationEstimate(text, clock = now) {
  const spans = []
  let time = 0, spoken = 0, active = false, offset = 0, index = 0
  for (const m of String(text).matchAll(/[\p{L}\p{N}]+(?:[’'][\p{L}]+)?|[.,!?;:—]/gu)) {
    const word = m[0]
    const syllables = word.match(vowels)?.length ?? 0
    const duration = syllables ? clamp(.11 + syllables * .105 + word.length * .012, .145, .84) :
      /[.,!?;:—]/u.test(word) ? (/[.!?]/.test(word) ? .21 : .12) : .24
    spans.push({time, duration, index: m.index, syllables: syllables || (/[^.,!?;:—]/u.test(word) ? 1 : 0), spoken})
    if (syllables) spoken += syllables
    time += duration + .043
  }
  const sample = {source: 'estimated', level: 0}
  return {
    start(){active = true; offset = clock(); index = 0},
    boundary(charIndex) {
      if (!active || !Number.isInteger(charIndex)) return
      const next = spans.findIndex(word => word.index === charIndex && word.syllables)
      if (next >= 0) {index = next; offset = clock() - spans[next].time}
    },
    stop(){active = false},
    read() {
      if (!active) return idle
      const t = Math.max(0, clock() - offset)
      while (index < spans.length - 1 && spans[index + 1].time <= t) index++
      const word = spans[index]
      if (!word || !word.syllables || t - word.time > word.duration) {sample.level = 0; return sample}
      const q = ((t - word.time) * word.syllables / word.duration) % 1
      const gate = clamp(q / .24) * (1 - clamp((q - .54) / .46))
      sample.level = gate * (.49 + .14 * Math.sin(word.spoken * 1.37 + t * 9.4))
      return sample
    },
  }
}

export function voiceRms(samples) {
  let total = 0
  for (let i = 0; i < samples.length; i++) total += samples[i] * samples[i]
  return samples.length ? Math.sqrt(total / samples.length) : 0
}

export function pcmSpeechLevel(samples) {
  const rms = voiceRms(samples)
  return clamp((rms - .010) / .162)
}

/** The configured chat endpoint may optionally return a short inline WAV.
 * We never fetch a secondary URL, request the microphone, or send audio out. */
export function replyWave(audio, host = globalThis.window) {
  const pcm = audio?.base64
  if (audio?.mimeType !== 'audio/wav' || typeof pcm !== 'string' || pcm.length > 2_500_000 ||
      !/^UklGR[A-Za-z0-9+/]+={0,2}$/.test(pcm) || !host?.atob) return undefined
  try {
    const decoded = host.atob(pcm)
    if (decoded.slice(8,12) !== 'WAVE' || decoded.length < 44) return undefined
    return Uint8Array.from(decoded, value => value.charCodeAt(0)).buffer
  } catch { return undefined }
}

let context
let contextHost
export function voiceContext(host = globalThis.window) {
  const Audio = host?.AudioContext || host?.webkitAudioContext
  if (!Audio) return undefined
  if (contextHost !== host || context?.state === 'closed') context = undefined
  if (!context) {context = new Audio(); contextHost = host}
  return context
}

export function releaseVoiceContext(host=globalThis.window) {
  if(contextHost!==host||!context)return;
  const previous=context;
  context=undefined;contextHost=undefined;
  if(previous.state!=='closed')try{void previous.close().catch(()=>{});}catch{}
}

export function primeVoiceContext() {
  try {
    const ctx = voiceContext()
    if (ctx?.state !== 'running') ctx?.resume().catch(()=>{})
  } catch {}
}

export {idle as idleSpeech}
