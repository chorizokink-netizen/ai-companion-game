// Original procedural sound design, dedicated to the public domain (CC0 1.0).
// No music, recordings, network requests, or audio files are used.
// https://creativecommons.org/publicdomain/zero/1.0/

const DURATION = 12;
const TAU = 2 * Math.PI;
const SCENES = {
  room: [0.19, 0.26, 0, 0],
  movie: [0.08, 0.11, 0, 0.24],
  cook: [0.10, 0.20, 0, 0],
  paint: [0.15, 0.23, 0, 0],
  game: [0.17, 0.17, 0, 0],
  tea: [0.12, 0.32, 0.24, 0],
};

function makeLoop(context, layer) {
  const hz = Math.min(24_000, context.sampleRate);
  const buffer = context.createBuffer(1, hz * DURATION, hz);
  const samples = buffer.getChannelData(0);
  let seed = 55249 ^ (layer * 193);
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  if (layer === 0) {
    for (let second = 0; second < DURATION; second++) {
      const t0 = Math.floor(hz * (second + 0.25));
      const pitch = second % 2 ? 760 : 940;
      for (let i = 0; i < hz * 0.027; i++) {
        const t = i / hz;
        const envelope = Math.min(1, t * 1700) * Math.exp(-t * 210);
        samples[t0 + i] = envelope * (0.28 * Math.sin(TAU * pitch * t) + 0.13 * (2 * random() - 1));
      }
    }
  } else {
    let low = 0, mids = 0;
    const slow = 1 - Math.exp(-TAU * 130 / hz);
    const fast = 1 - Math.exp(-TAU * (layer === 1 ? 440 : 1800) / hz);
    for (let i = 0; i < samples.length; i++) {
      const white = 2 * random() - 1;
      const t = i / hz;
      low += slow * (white - low);
      mids += fast * (white - mids);
      // A tiny tapered seam makes the loop boundary silent and click-free.
      const seam = Math.min(1, t * 6, (DURATION - t) * 6);
      if (layer === 1) {
        const pass = Math.exp(-Math.pow((t - 5.3) / 2.4, 2));
        samples[i] = seam * (low * (0.20 + 0.54 * pass) + (mids - low) * 0.05);
      } else if (layer === 2) {
        const steam = 0.20 + 0.30 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.87), 4);
        samples[i] = seam * ((mids - low) * steam + low * 0.17);
      } else {
        const pulse = 0.65 + 0.30 * Math.sin(t * 0.71);
        samples[i] = seam * low * 0.43 * pulse;
      }
    }

    if (layer > 1) {
      // Tea bubbles and irregular embers have different durations and spectra.
      const count = layer === 2 ? 32 : 29;
      for (let event = 0; event < count; event++) {
        const start = Math.floor(hz * (0.14 + random() * (DURATION - 0.34)));
        const tone = 460 + random() * 620;
        const size = 0.03 + random() * (layer === 2 ? 0.14 : 0.21);
        const length = Math.floor(hz * (layer === 2 ? 0.075 : 0.022));
        for (let i = 0; i < length; i++) {
          const t = i / hz;
          const kick = layer === 2
            ? Math.sin(TAU * (tone + 1900 * t) * t) * Math.sin(Math.PI * i / length)
            : (2 * random() - 1) * Math.min(1, t * 1300) * Math.exp(-t * 340);
          samples[start + i] += size * kick;
        }
      }
    }
  }
  return buffer;
}

// Call setEnabled(true) directly in a user gesture to unlock audio on iOS.
export function createAmbience() {
  let activity = 'room';
  let enabled = false;
  let disposed = false;
  let context, master, sources = [], tracks = [];
  let stopTimer;
  const browser = typeof window !== 'undefined' ? window : null;
  const doc = browser?.document;

  function initialize() {
    const Audio = browser?.AudioContext || browser?.webkitAudioContext;
    if (!Audio) return false;
    try {
      context = new Audio();
      master = context.createGain();
      master.gain.value = 0;
      master.connect(context.destination);
      for (let i = 0; i < 4; i++) {
        const source = context.createBufferSource();
        const track = context.createGain();
        track.gain.value = 0;
        source.buffer = makeLoop(context, i);
        source.loop = true;
        source.connect(track).connect(master);
        sources.push(source);
        tracks.push(track);
        source.start();
      }
      return true;
    } catch {
      closeContext();
      return false;
    }
  }

  function closeContext() {
    for (const source of sources) {
      try { source.stop(); source.disconnect(); } catch { /* not started or already stopped */ }
    }
    for (const track of tracks) track.disconnect();
    master?.disconnect();
    try { context?.close().catch(() => {}); } catch { /* no native audio */ }
    context = master = undefined;
    sources = [];
    tracks = [];
  }

  function fade(node, value, time = 0.25) {
    const param = node.gain;
    const now = context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, time);
  }

  function mix() {
    if (!context) return;
    const volumes = SCENES[activity] || SCENES.room;
    tracks.forEach((track, i) => fade(track, volumes[i]));
  }

  function updatePlayback() {
    clearTimeout(stopTimer);
    if (!context) return Promise.resolve();
    if (enabled && !doc?.hidden) {
      mix();
      fade(master, 0.67, 0.10);
      // Invoke resume synchronously so Safari still sees the click activation.
      try { return context.resume().catch(() => {}); } catch { return Promise.resolve(); }
    }
    fade(master, 0, 0.045);
    const activeContext = context;
    const suspend = () => {
      if (activeContext === context && (!enabled || doc?.hidden)) {
        try { activeContext.suspend().catch(() => {}); } catch { /* already stopped */ }
      }
    };
    if (doc?.hidden) suspend();
    else stopTimer = setTimeout(suspend, 275);
    return Promise.resolve();
  }

  const visibility = () => { void updatePlayback(); };
  doc?.addEventListener('visibilitychange', visibility);
  return {
    setEnabled(value) {
      if (disposed) return Promise.resolve();
      enabled = Boolean(value);
      if (enabled && !context && !initialize()) return Promise.resolve();
      return updatePlayback();
    },
    setActivity(value) {
      if (disposed) return;
      activity = Object.hasOwn(SCENES, value) ? value : 'room';
      mix();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(stopTimer);
      doc?.removeEventListener('visibilitychange', visibility);
      closeContext();
    },
  };
}
