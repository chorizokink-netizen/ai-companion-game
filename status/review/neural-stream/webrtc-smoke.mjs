import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { chromium, devices, expect, webkit } from '@playwright/test';

const app = process.env.NEURAL_REVIEW_APP || 'http://127.0.0.1:4173/ai-companion-game/';
const endpoint = process.env.NEURAL_REVIEW_ENDPOINT || 'http://127.0.0.1:8765';
const token = process.env.NEURAL_TOKEN;
if (!token) throw new Error('Set NEURAL_TOKEN to the token of the isolated review server');
const url = new URL(app);
url.hash = 'neural=' + Buffer.from(JSON.stringify({ v: 1, url: endpoint, token })).toString('base64url');

const useChromium = process.env.NEURAL_REVIEW_BROWSER === 'chromium';
const browser = await (useChromium ? chromium : webkit).launch();
const page = await browser.newPage({ ...devices['iPhone 13'], locale: 'uk-UA' });
const failures = [];
const trace = { browser: browser.version(), engine: useChromium ? 'chromium' : 'webkit', profile: 'iPhone 13', network: 'local', fallback: null };
const safe = value => String(value).replaceAll(token, '[pairing token]');
page.on('pageerror', error => failures.push(safe(error)));
const signaling = [];
page.on('response', r => {
  if (r.url().startsWith(endpoint + '/api/neural/')) signaling.push([r.request().method(), new URL(r.url()).pathname, r.status()]);
});
page.on('requestfailed', r => {
  if (r.url().startsWith(endpoint + '/api/neural/')) signaling.push([r.method(), new URL(r.url()).pathname, r.failure()?.errorText]);
});
await page.addInitScript(() => {
  // Observe actual negotiated media. No fake tracks, ICE responses, or remote frames.
  const NativeRTC = globalThis.RTCPeerConnection;
  globalThis.__neuralReviewPeers = [];
  globalThis.__neuralReviewEvents = [];
  if (NativeRTC) globalThis.RTCPeerConnection = class extends NativeRTC {
    constructor(...args) {
      super(...args);
      globalThis.__neuralReviewPeers.push(this);
    }
    createDataChannel(...args) {
      const channel = super.createDataChannel(...args);
      if (channel.label === 'neural-events') channel.addEventListener('message', ({ data }) => {
        try {
          const message = JSON.parse(data);
          if (message.type === 'neural:first-frame') globalThis.__neuralReviewEvents.push(message);
        } catch { /* ignore unrelated events */ }
      });
      return channel;
    }
  };
});
async function waitForMedia() {
  await page.waitForFunction(async () => {
    const peer = globalThis.__neuralReviewPeers.at(-1);
    const video = document.querySelector('[data-neural-video]');
    if (!peer || !video?.videoWidth || video.paused || peer.connectionState !== 'connected') return false;
    const inbound = [...(await peer.getStats()).values()].filter(s => s.type === 'inbound-rtp');
    return inbound.some(s => (s.kind ?? s.mediaType) === 'video' && s.bytesReceived > 0) &&
      inbound.some(s => (s.kind ?? s.mediaType) === 'audio' && s.bytesReceived > 0);
  }, null, { timeout: 25000 });
  return page.evaluate(async () => {
    const video = document.querySelector('[data-neural-video]');
    const peer = globalThis.__neuralReviewPeers.at(-1);
    const inbound = [...(await peer.getStats()).values()].filter(s => s.type === 'inbound-rtp');
    const transport = Object.fromEntries(inbound.map(s => [s.kind ?? s.mediaType, { bytes: s.bytesReceived, decodedFrames: s.framesDecoded ?? null }]));
    return { width: video.videoWidth, height: video.videoHeight, transport };
  });
}
async function requestReply(text) {
  const b = name => page.getByRole('button', { name, exact: true });
  const input = page.getByRole('textbox', { name: 'Повідомлення під час дзвінка' });
  if (!(await input.isVisible())) {
    if (!(await b('Написати повідомлення').isVisible())) await b('Керування дзвінком').tap();
    await b('Написати повідомлення').tap();
  }
  await input.fill(text);
  await b('Надіслати повідомлення').tap();
}
try {
  const time = performance.now();
  // Avoid printing the URL/fragment on failure (it holds only a throwaway test token).
  try {
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    if (!response?.ok()) throw Error();
  } catch {
    throw new Error('The review page did not load');
  }
  const main = page.locator('main[data-call-screen=active]');
  await page.getByRole('button', { name: 'Мені є 18', exact: true }).tap();
  await page.getByRole('button', { name: 'Марко', exact: true }).tap();
  await expect(main).toHaveAttribute('data-neural-state', 'ready', { timeout: 30000 });
  await expect(main).toHaveAttribute('data-neural-mode', 'stub');
  if (new URL(page.url()).hash.includes('neural=') || page.url().includes(token)) throw new Error('Pairing fragment still visible');
  trace.media = await waitForMedia();
  trace.readyMsIncludingAgeGate = Math.round(performance.now() - time);

  // The first user gesture may play the greeting. Drain that separate
  // utterance before looking for the marker of the reply being measured.
  const greeting = page.waitForResponse(r => r.ok() && r.url() === endpoint + '/api/neural/speak'
    && r.request().method() === 'POST', { timeout: 3500 }).catch(() => null);
  await page.getByRole('button',{ name:'Керування дзвінком', exact:true }).tap();
  const greetingResponse = await greeting;
  if (greetingResponse) {
    const data = await greetingResponse.json();
    await page.waitForFunction(id => globalThis.__neuralReviewEvents.some(event => event.id === id),
      data.id, { timeout: 5000 });
    await page.waitForTimeout(data.durationMs + 250);
  }
  await page.evaluate(() => {
    const video = document.querySelector('[data-neural-video]');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    globalThis.__neuralMarkerFrames = [];
    const scan = now => {
      if (video.videoWidth) {
        ctx.drawImage(video, 12, 12, 3, 3, 0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        if (r < 90 && g > 180 && b > 140 && globalThis.__neuralMarkerFrames.length < 500) {
          globalThis.__neuralMarkerFrames.push(performance.timeOrigin + now);
        }
      }
      video.requestVideoFrameCallback(scan);
    };
    video.requestVideoFrameCallback(scan);
  });
  const speak = page.waitForResponse(response => {
    const request = response.request();
    if (!response.ok() || response.url() !== endpoint + '/api/neural/speak' || request.method() !== 'POST') return false;
    return /олен/iu.test(String(request.postDataJSON()?.text ?? ''));
  }, { timeout: 15000 });
  await requestReply('Мене звати Олена.');
  const response = await speak;
  if (!response.ok()) throw new Error('Remote utterance not accepted');
  const payload = await response.json();
  if (payload.accepted !== true) throw new Error('Remote utterance not accepted');
  await expect(page.locator('.video-call-caption')).toContainText('Олено', { timeout: 10000 });
  const sentAt = response.request().timing().startTime;
  await page.waitForFunction(({ id, sentAt }) =>
    globalThis.__neuralReviewEvents.some(event => event.id === id) &&
    globalThis.__neuralMarkerFrames.some(time => time >= sentAt),
  { id: payload.id, sentAt }, { timeout: 10000 });
  trace.remoteUtterance = true;
  trace.serverSynthesisToPreparedFrameMs = payload.synthesisToFirstFrameMs ?? null;
  const firstFrame = await page.evaluate(({ id, min }) => ({
    emitted: globalThis.__neuralReviewEvents.find(event => event.id === id)?.synthesisToFirstFrameMs,
    painted: globalThis.__neuralMarkerFrames.find(time => time >= min),
  }), { id: payload.id, min: sentAt });
  trace.serverSynthesisToEmittedFrameMs = firstFrame.emitted;
  const renderedMs = Math.round(firstFrame.painted - sentAt);
  if (renderedMs + 20 < firstFrame.emitted) throw new Error('Marker appeared before the measured utterance was emitted');
  trace.signalingRequestToRenderedMarkerMs = renderedMs;

  // Simulate a lost PC on an existing call without replacing the real initial media path.
  await page.route(endpoint + '/api/neural/speak', route => route.abort('connectionrefused'));
  await requestReply('Як мене звати?');
  await expect(main).toHaveAttribute('data-neural-state', 'offline', { timeout: 15000 });
  await expect(main.locator('.companion-canvas[data-avatar-ready=true] canvas')).toBeVisible({ timeout: 30000 });
  trace.fallback = 'Rocketbox, same call';
  expect(failures).toEqual([]);

  const offline = await browser.newPage({ ...devices['iPhone 13'], locale:'uk-UA' });
  try {
    await offline.route(endpoint + '/api/neural/offer', route => route.abort('connectionrefused'));
    try {
      await offline.goto(url.href, { waitUntil: 'domcontentloaded' });
    } catch { throw new Error('The offline review page did not load'); }
    await offline.getByRole('button', { name:'Мені є 18', exact:true }).tap();
    await offline.getByRole('button', { name:'Марко', exact:true }).tap();
    const scene = offline.locator('main[data-call-screen=active]');
    await expect(scene).toHaveAttribute('data-neural-state','offline',{ timeout:15000 });
    await expect(scene.locator('.companion-canvas[data-avatar-ready=true] canvas')).toBeVisible({ timeout:30000 });
    trace.initiallyOffline = 'Rocketbox, no successful pairing';
  } finally { await offline.close(); }

  const result = process.env.NEURAL_REVIEW_RESULT;
  if (result) {
    await mkdir(dirname(result), { recursive: true });
    await writeFile(result, JSON.stringify(trace, null, 2) + '\n');
  }
  console.log(JSON.stringify(trace));
} catch (error) {
  console.error(safe(error));
  try {
    const rtc = await page.evaluate(() => (globalThis.__neuralReviewPeers ?? []).map(p => ({
      connection: p.connectionState, ice: p.iceConnectionState, gathering: p.iceGatheringState,
      tracks: p.getReceivers().map(r => [r.track.kind, r.track.readyState]),
      localCandidates: p.localDescription?.sdp.match(/a=candidate:[^\r\n]+/g)?.length ?? 0,
    })));
    console.error(JSON.stringify({ signaling, rtc, failures }));
  } catch { /* browser already closed */ }
  process.exitCode = 1;
} finally {
  await browser.close();
}
