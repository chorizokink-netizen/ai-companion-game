const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x))
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const blend = (from, to, elapsed, speed) => from + (to - from) * (1 - Math.exp(-elapsed / speed))
const pulse = (t, up, hold, down) => smooth(0, up, t) * (1 - smooth(hold, down, t))

// [jaw multiplier, width ratio, rounding ratio]. Server timings shape the
// existing blendshapes; analysed PCM still controls the amount of movement.
const visemeMouth = new Map([
  ['SIL',[0,0,0]], ['A',[1,.16,.08]], ['E',[.74,.47,.03]], ['I',[.64,.52,.025]],
  ['O',[.93,.085,.48]], ['U',[.68,.04,.62]], ['MBP',[.09,.18,.04]], ['FV',[.24,.32,.055]]
])

/** Ambient micro-motions layered over the authored skeleton. All angles are radians. */
export function createFaceMotion(random = Math.random) {
  const state = {
    blinkLeft: 0, blinkRight: 0, gazeX: 0, gazeY: 0, breath: 0,
    smile: 0, open: 0, wide: 0, round: 0, source: 'idle', level: 0, nod: 0, tilt: 0,
  }
  let t = 0, nextBlink = 3 + random() * 3, blinkAt = -1, blinkWasClosed = true
  let nextGaze = 0.8 + random() * 1.4, lookX = 0, lookY = 0
  let greetingAt = -10, speakingAt = 0, lastSource = 'idle'
  let callPhase, callPhaseStarted = 0, callExpression = 0
  function step(elapsed, speech, reduced = false, call = null) {
    const dt = clamp(Number(elapsed) || 0, 0, .25)
    t += dt
    if (t >= nextBlink) {
      blinkAt = nextBlink
      blinkWasClosed = false
      nextBlink += 3 + random() * 3
    }
    const blinkAge = t - blinkAt
    let blink = pulse(blinkAge, .074, .146, .268)
    // Keep one actually closed frame when a low-FPS frame skips the plateau.
    // Normal 30/60fps closure keeps its usual curve and does not gain a delay.
    if (!blinkWasClosed && blinkAge > .146) blink = 1
    blinkWasClosed ||= blink >= .999
    state.blinkLeft = blink
    state.blinkRight = blink
    if (t >= nextGaze) {
      lookX = (.5 - random()) * .089
      lookY = (.55 - random()) * .059
      nextGaze = t + .92 + random() * 2.45
    }
    // Keep eyes predominantly on the call lens without freezing micro-saccades.
    const gazeRange = call ? .24 : 1
    state.gazeX = blend(state.gazeX, reduced ? 0 : lookX * gazeRange * (1 - state.blinkLeft), dt, .085)
    state.gazeY = blend(state.gazeY, reduced ? 0 : lookY * gazeRange * (1 - state.blinkLeft), dt, .093)
    state.breath = reduced ? 0 : .5 - .5 * Math.cos(Math.PI * 2 * t / 4.65)
    const source = speech?.source ?? 'idle'
    const level = clamp(Number(speech?.level) || 0)
    if (source !== 'idle' && lastSource === 'idle') speakingAt = t
    state.level = level
    state.source = source
    lastSource = source
    // Attack follows the waveform; the slightly slower release prevents chatter.
    const shape = source==='pcm' && call?.readViseme ? visemeMouth.get(call.readViseme()) : null
    const expected = level > .009 ? Math.pow(level, .80) * .49 * (shape?.[0] ?? 1) : 0
    state.open = blend(state.open, expected, dt, expected > state.open ? .039 : .093)
    const vowel = Math.sin((t - speakingAt) * 13.4 + Math.sin((t - speakingAt) * 7.3) * .91)
    state.wide = state.open * (shape?.[1] ?? (.15 + .22 * smooth(-.75, .8, vowel)))
    state.round = state.open * (shape?.[2] ?? (.080 + .26 * smooth(-.8, .68, -vowel)))
    const phase=call?.phase
    if(phase!==callPhase){callPhase=phase;callPhaseStarted=t}
    const phaseAge=t-callPhaseStarted
    const listening=phase==='listening', talking=phase==='speaking'
    const emotion=call?.emotion
    const smiling=call?(emotion==='happy'?.42:emotion==='warm'?.25:emotion==='concerned'?0:.07)+(listening?.026:0):0
    callExpression=blend(callExpression,smiling,dt,.19)
    state.smile = (.48 * pulse(t - greetingAt, .41, 1.32, 2.14) + callExpression) * (1 - .66 * state.open)
    // A soft acknowledgement at the start of speech and during sustained listening.
    const nodTarget=listening?.084*pulse(phaseAge%3.8,.26,.38,.76):talking?.037*pulse(phaseAge,.15,.25,.56):0
    const tiltTarget=emotion==='concerned'?.038:emotion==='happy'?-.024:0
    state.nod=blend(state.nod,reduced?0:nodTarget,dt,.075)
    state.tilt=blend(state.tilt,reduced?0:tiltTarget,dt,.20)
    return state
  }
  return {state, step, greet(){greetingAt = t}}
}

const channels = {
  Blink_Left: 'blinkLeft', Blink_Right: 'blinkRight',
  Mouth_Open: 'open', Mouth_Wide: 'wide', Mouth_Round: 'round', Smile: 'smile',
}
/** Three's updateMorphTargets() rebuilds aliases from unnamed accessors.
 * Keep the semantic aliases GLTFLoader gathered from extras.targetNames. */
export function replaceFittedSkin(body, fitted, expected = []) {
  const aliases = fitted.morphTargetDictionary
  const authored = body.morphTargetDictionary
  body.geometry = fitted.geometry
  body.updateMorphTargets()
  const n = body.morphTargetInfluences?.length ?? 0
  if (expected.length !== n || !n) return
  const usable = dictionary => expected.every(name =>
    Number.isInteger(dictionary?.[name]) && dictionary[name] >= 0 && dictionary[name] < n)
  body.morphTargetDictionary = usable(aliases) ? {...aliases} : usable(authored) ? {...authored}
    : Object.fromEntries(expected.map((name, i) => [name, i]))
}

export function collectFaceBindings(scene) {
  const bindings = []
  scene.traverse(mesh => {
    if (!mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return
    const keys = Object.entries(channels)
      .filter(([name]) => Number.isInteger(mesh.morphTargetDictionary[name]))
      .map(([name, value]) => [mesh.morphTargetDictionary[name], value])
    if (keys.length) bindings.push([mesh.morphTargetInfluences, keys, keys.map(([i]) => mesh.morphTargetInfluences[i])])
  })
  return bindings
}

export function restoreFaceBindings(bindings) {
  for (const [weights, keys, base] of bindings)
    for (let i=0;i<keys.length;i++) weights[keys[i][0]] = base[i]
}

export function sampleFaceBindings(bindings) {
  for (const [weights, keys, base] of bindings)
    for (let i=0;i<keys.length;i++) base[i] = weights[keys[i][0]]
}

export function applyFaceMotion(bindings, frame, speaking, talkClip, greet, call = false) {
  const speechOwnsMouth = speaking || talkClip || frame.source !== 'idle' || frame.open > .009
  for (const [weights, keys] of bindings) for (const [index, channel] of keys) {
    if (channel === 'blinkLeft' || channel === 'blinkRight') weights[index] = frame[channel]
    else if (channel === 'smile') {
      if (greet || call || speechOwnsMouth) weights[index] = frame.smile
    } else if (speechOwnsMouth) weights[index] = frame[channel]
  }
}
