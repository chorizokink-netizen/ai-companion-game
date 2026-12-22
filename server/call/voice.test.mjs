import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallVoice, estimateVisemes } from './voice.mjs';
import {MARKO_ENABLED} from '../../shared/companion-roster.mjs';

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

test('cloud speech uses the enabled speaker even for a stale Marko request', async () => {
  const call = createCallVoice({
    env: { CALL_TTS: 'cloud', CALL_CLOUD_TTS_API_KEY: 'test-key', CALL_CLOUD_MIRA_VOICE: 'nova', CALL_CLOUD_MARKO_VOICE: 'ash' },
    async fetchImpl(url, request) {
      assert.equal(url, 'https://api.openai.com/v1/audio/speech');
      assert.equal(request.headers.authorization, 'Bearer test-key');
      assert.deepEqual(JSON.parse(request.body), {
        model: 'gpt-4o-mini-tts', voice: MARKO_ENABLED ? 'ash' : 'nova', input: 'Добрий день!', response_format: 'wav',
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

test('real Piper only selects enabled voices and keeps sample-aligned cues', {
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
  if (MARKO_ENABLED) assert.notEqual(female.audio.base64, male.audio.base64);
  // Piper uses stochastic synthesis; bit equality would not prove speaker selection.
});

function inspectWavDuration(base64) {
  const b=Buffer.from(base64,'base64');
  let sampleRate, bytesPerFrame, dataLength;
  for(let offset=12;offset+8<=b.length;){
    const tag=b.toString('ascii',offset,offset+4), size=b.readUInt32LE(offset+4);
    if(tag==='fmt '){sampleRate=b.readUInt32LE(offset+12);bytesPerFrame=b.readUInt16LE(offset+20);}
    if(tag==='data'){dataLength=size;break;}
    offset+=8+size+(size%2);
  }
  assert(sampleRate&&bytesPerFrame&&dataLength);
  return dataLength/bytesPerFrame*1000/sampleRate;
}
const utterances=[
 'Привіт, як минув день?',
 'Мамо, принеси мені води.',
 'Я люблю цей тихий вечір.',
 'Завтра побачимось біля моря.',
 'Дякую, я трохи хвилювалася.',
];
function assertTimeline({visemes,vtimes,vdurations},expectedMs) {
  assert(visemes.length>3);
  assert.equal(visemes.length,vtimes.length);
  assert.equal(visemes.length,vdurations.length);
  assert.equal(vtimes[0],0);
  assert(visemes.every(name=>/^viseme_(?:sil|PP|FF|TH|DD|kk|CH|SS|nn|RR|aa|E|I|O|U)$/.test(name)));
  assert(visemes.some(name=>name!=='viseme_sil'));
  for(let i=0;i<visemes.length;i++){
    assert(Number.isInteger(vtimes[i])&&Number.isInteger(vdurations[i])&&vdurations[i]>0);
    if(i)assert.equal(vtimes[i],vtimes[i-1]+vdurations[i-1]);
  }
  const elapsed=vtimes.at(-1)+vdurations.at(-1);
  assert(Math.abs(elapsed-expectedMs)<=80,'Viseme track differs from WAV by '+(elapsed-expectedMs)+' ms');
}
test('five Ukrainian phrases from both real Piper speakers match the WAV sample clock within 80 ms', {
  skip:!process.env.PIPER_MODEL,
}, async t=>{
  const voice=createCallVoice({env:{...process.env,CALL_TTS:'piper'}});
  t.after(()=>voice.close());assert.equal(await voice.warmup(),true);
  for(const text of utterances){
    const pair=[];
    for(const gender of ['female','male']){
      const response=await voice.synthesize({text,language:'uk',companion:{gender}});
      const name=gender+': '+text;
      assert.equal(response.engine,'piper',name);
      assert.equal(response.timing,'aligned',name);
      assertTimeline(response.talkingHead,inspectWavDuration(response.audio.base64));
      pair.push(response.audio.base64);
    }
    assert.notEqual(...pair);
  }
});
