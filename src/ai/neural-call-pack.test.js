import {test} from 'node:test';
import assert from 'node:assert/strict';
import {neuralClipFor,neuralStateMs,localNeuralPhase} from './neural-call-pack.js';

test('local lipsync only matches speech recorded for this identity and language',()=>{
 assert.equal(neuralClipFor('Привіт!', 'male','uk'),'hello');
 assert.equal(neuralClipFor('Привіт! Як до тебе звертатися?', 'female','uk'),'day');
 assert.equal(neuralClipFor('Не спиться? Я Марко, а тебе як звати?', 'male','uk'),'night');
 assert.equal(neuralClipFor('Ага.', 'male','uk'),'aha');
 assert.equal(neuralClipFor('Розумію.', 'female','uk'),'understand');
 assert.equal(neuralClipFor('До зустрічі!', 'female','uk'),'bye');
 assert.equal(neuralClipFor('Було тепло з тобою поговорити.', 'female','uk'),'farewell');
 assert.equal(neuralClipFor('Ще почуємось, бережи себе.', 'male','uk'),'farewell');
 for(const [text,cast,lang] of [
   ['Ага?', 'female','uk'],['Привіт, Олеже!', 'male','uk'],
   ['Розумію, чому тобі важко.', 'female','uk'],['До зустрічі!', 'female','en'],
   ['Ще почуємось, бережи себе.', 'female','uk'],
   ['Привіт!', '__proto__','uk'],
 ])assert.equal(neuralClipFor(text,cast,lang),null);
});
test('layer priority gives actual speech and 3D fallback the correct surface',()=>{
 const base={active:true,ready:true};
 assert.equal(localNeuralPhase(base),'listen');
 assert.equal(localNeuralPhase({...base,thinking:true}),'think');
 assert.equal(localNeuralPhase({...base,playing:true,remote:true}),'speak');
 assert.equal(localNeuralPhase({...base,remote:true}),'stream');
 assert.equal(localNeuralPhase({...base,fallback:true}),'3d');
 assert.equal(localNeuralPhase({...base,active:false}),'off');
 assert.equal(localNeuralPhase({active:false,playing:true}),'speak'); // farewell
 assert.equal(localNeuralPhase({active:true}),'3d'); // absent or failed pack
 assert.ok(neuralStateMs>=150&&neuralStateMs<=250);
});
