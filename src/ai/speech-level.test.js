import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pcmSpeechLevel,pronunciationEstimate,releaseVoiceContext,replyWave,voiceContext,voiceRms} from './speech-level.js'

test('RMS tracks actual audio, and silence remains closed',()=>{
  const samples=new Float32Array(512)
  assert.equal(pcmSpeechLevel(samples),0)
  for(let i=0;i<samples.length;i++)samples[i]=.15*Math.sin(i*Math.PI/8)
  assert.ok(Math.abs(voiceRms(samples)-.15/Math.sqrt(2))<1e-6)
  assert.ok(pcmSpeechLevel(samples)>.53)
  assert.equal(pcmSpeechLevel(samples.fill(.5)),1)
})

test('platform synthesis exposes marked estimated timing, can resync at a word and stops cleanly',()=>{
  let t=10
  const estimate=pronunciationEstimate('Привіт світе. Я тут.',()=>t)
  assert.deepEqual(estimate.read(),{source:'idle',level:0})
  estimate.start()
  t+=.1
  assert.ok(estimate.read().level>.2)
  assert.equal(estimate.read().source,'estimated')
  t+=1.2
  estimate.boundary(7)
  assert.ok(estimate.read().level<.04)
  t+=.07
  assert.ok(estimate.read().level>.2)
  estimate.stop()
  assert.deepEqual(estimate.read(),{source:'idle',level:0})
})

test('embedded response upload accepts a bounded WAV, not URLs or mismatched content',()=>{
  const data=Buffer.alloc(44)
  data.write('RIFF',0);data.write('WAVE',8)
  const base64=data.toString('base64')
  const host={atob}
  assert.equal(replyWave({mimeType:'audio/wav',base64},host).byteLength,44)
  for(const entry of [{mimeType:'audio/mp3',base64},{mimeType:'audio/wav',base64:'https://example.test/x.wav'}, {mimeType:'audio/wav',base64:'UklGR'+'A'.repeat(2_500_001)}])assert.equal(replyWave(entry,host),undefined)
})

test('embedded handoff closes only its owned audio context and can create a fresh one',()=>{
  let closes=0;
  const host={AudioContext:class{
    state='running'
    async close(){this.state='closed';closes++}
  }};
  const before=voiceContext(host);
  releaseVoiceContext({});
  assert.equal(voiceContext(host),before);
  releaseVoiceContext(host);
  releaseVoiceContext(host);
  assert.equal(closes,1);
  assert.equal(before.state,'closed');
  assert.notEqual(voiceContext(host),before);
  releaseVoiceContext(host);
});
