import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const base = new URL(process.argv[2] ?? 'https://chorizokink-netizen.github.io/ai-companion-game/');
assert.equal(base.protocol, 'https:');
assert(base.pathname.endsWith('/'), 'Pass the deployment root including the trailing slash');
const media = new URL('video-mode/', base);
const proof = JSON.parse(await readFile(new URL('../../../assets-src/neural-video/selfies-v2/checks.json', import.meta.url), 'utf8'));
const entries = Object.entries(proof.files);
assert.equal(entries.length, 24);
const hash = data => createHash('sha256').update(data).digest('hex');
let count = 0, bytes = 0;
async function check(path, entry) {
  assert.match(path, /^selfies-v2\/(?:mira|marko)-[1-3]\/(?:kitchen|window|street|cafe)\.jpg$/u);
  const response = await fetch(new URL(path, media), {signal: AbortSignal.timeout(15000), redirect: 'error'});
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('content-type') ?? '', /^image\/jpeg\b/iu, path);
  const jpg = Buffer.from(await response.arrayBuffer());
  assert.equal(jpg.length, entry.bytes, path);
  assert(jpg.length <= 60_000, path);
  assert.equal(hash(jpg), entry.sha256, path);
  count++;
  bytes += jpg.length;
}
for (let i = 0; i < entries.length; i += 4) {
  await Promise.all(entries.slice(i, i + 4).map(([path, entry]) => check(path, entry)));
}
const gameResponse = await fetch(base, {signal: AbortSignal.timeout(15000)});
assert.equal(gameResponse.status, 200);
assert.doesNotMatch(await gameResponse.text(), /selfies-v2\//u, 'Selfies must not be embedded in the 3D entry');
console.log(JSON.stringify({deployment: base.href, count, bytes, sha256Matches: true}));
