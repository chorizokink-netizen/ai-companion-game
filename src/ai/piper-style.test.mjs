import {test} from 'node:test';
import {equal,ok} from 'node:assert/strict';
import {choosePiperStyle,piperStyle,trimPiperLead} from './piper-style.mjs';

test('speech chooses warm greeting, soft sadness, quicker joy and questions',()=>{
  equal(choosePiperStyle('Привіт! Як можна до тебе звернутися?'),'warm');
  equal(choosePiperStyle('Мені шкода, що тобі зараз важко!'),'sad');
  equal(choosePiperStyle('Чудово, що в тебе вийшло!'),'happy');
  equal(choosePiperStyle('Про що ти сьогодні думала?'),'question');
  ok(piperStyle('sad').gain<piperStyle('neutral').gain);
  ok(piperStyle('sad').speed<piperStyle('happy').speed);
  for(const style of ['neutral','warm','sad','happy','question'])
    ok(piperStyle(style).gap>=150&&piperStyle(style).gap<=300);
});

test('trim keeps a quiet leading consonant and the PCM used by the face',()=>{
  const audio=new Float32Array(1500);
  audio.fill(.001,400,430); // faint onset followed by louder voice
  audio.fill(.4,490,800);
  const clipped=trimPiperLead(audio,1000);
  equal(clipped.buffer,audio.buffer);
  equal(clipped.byteOffset,360*4);
  equal(trimPiperLead(new Float32Array(1000),1000).length,1000);
  const noPadding=audio.subarray(400);
  equal(trimPiperLead(noPadding,1000),noPadding);
});

test('trim removes an occasional two-second silent model lead-in',()=>{
  const audio=new Float32Array(3000);
  audio.fill(.25,1950,2470);
  const clipped=trimPiperLead(audio,1000);
  equal(clipped.byteOffset,1910*4);
  equal(clipped.length,1090);
});
