import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallVoice, estimateVisemes } from './voice.mjs';

function pcmWav() {
  const b = Buffer.alloc(44 + 16000);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(16000, 40);
  return b;
}

test('estimated visemes use the portable enum, sample-relative milliseconds, and a final rest pose', () => {
  const points = estimateVisemes('Аеіоу, мбп фв!', 1000);
  assert.deepEqual(new Set(points.map(p => p.id)), new Set(['A', 'E', 'I', 'O', 'U', 'MBP', 'FV', 'SIL']));
  assert.equal(points[0].atMs, 0);
  assert.deepEqual(points.at(-1), { atMs: 1000, id: 'SIL' });
  assert(points.every((p, i) => i === 0 || p.atMs > points[i - 1].atMs));
});

test('cloud is explicit, produces WAV plus its own cue clock and chooses the configured speaker', async () => {
  const call = createCallVoice({
    env: { CALL_TTS: 'cloud', CALL_CLOUD_TTS_API_KEY: 'test-key', CALL_CLOUD_MARKO_VOICE: 'ash' },
    async fetchImpl(url, request) {
      assert.equal(url, 'https://api.openai.com/v1/audio/speech');
      assert.equal(request.headers.authorization, 'Bearer test-key');
      assert.deepEqual(JSON.parse(request.body), {
        model: 'gpt-4o-mini-tts', voice: 'ash', input: 'Добрий день!', response_format: 'wav',
      });
      return new Response(pcmWav());
    },
  });
  const result = await call.synthesize({ text: 'Добрий день!', companion: { gender: 'male' } });
  assert.equal(result.engine, 'cloud');
  assert.equal(result.timing, 'estimated');
  assert.equal(result.durationMs, 1000);
  assert.deepEqual(Buffer.from(result.audio.base64, 'base64'), pcmWav());
  assert.deepEqual(result.visemes.at(-1), { atMs: 1000, id: 'SIL' });
});

test('missing Piper and cloud consent, cloud errors, abort, and close preserve browser fallback', async () => {
  const fallback = { engine: 'browser', audio: null, visemes: [], timing: 'none', durationMs: null };
  const noNetwork = async () => assert.fail('Unexpected cloud speech request');
  for (const env of [{}, { CALL_TTS: 'cloud' }, { CALL_TTS: 'browser', CALL_CLOUD_TTS_API_KEY: 'test-key' }]) {
    const call = createCallVoice({ env, fetchImpl: noNetwork });
    assert.equal(await call.warmup(), false);
    assert.deepEqual(await call.synthesize({ text: 'Привіт!' }), fallback);
    call.close();
  }
  let requests = 0;
  const call = createCallVoice({
    env: { CALL_TTS: 'cloud', CALL_CLOUD_TTS_API_KEY: 'test-key' },
    fetchImpl: async () => { requests++; return new Response('unavailable', { status: 503 }); },
  });
  assert.deepEqual(await call.synthesize({ text: 'Привіт!' }), fallback);
  assert.deepEqual(await call.synthesize({ text: 'Привіт!', signal: AbortSignal.abort() }), fallback);
  assert.deepEqual(await call.synthesize({ text: 'Привіт!', localOnly: true }), fallback);
  call.close();
  assert.deepEqual(await call.synthesize({ text: 'Привіт!' }), fallback);
  assert.equal(requests, 1);
});

test('real Piper provides two different voices with cue timing from waveform samples', {
  skip: !process.env.PIPER_MODEL,
}, async t => {
  const call = createCallVoice({ env: { ...process.env, CALL_TTS: 'piper' } });
  t.after(() => call.close());
  assert.equal(await call.warmup(), true);
  const female = await call.synthesize({ text: 'Привіт, як минув день?', companion: { gender: 'female' } });
  const male = await call.synthesize({ text: 'Привіт, як минув день?', companion: { gender: 'male' } });
  for (const result of [female, male]) {
    assert.equal(result.engine, 'piper');
    assert.equal(result.timing, 'aligned');
    assert(result.durationMs > 500);
    assert.equal(result.audio.mimeType, 'audio/wav');
    assert.deepEqual(result.visemes.at(-1), { atMs: result.durationMs, id: 'SIL' });
    assert(result.visemes.some(cue => cue.id === 'MBP'));
  }
  assert.notEqual(female.audio.base64, male.audio.base64);
});
