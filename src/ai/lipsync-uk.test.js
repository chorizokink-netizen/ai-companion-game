import test from 'node:test';
import assert from 'node:assert/strict';
import {oculus,oculusAudio,browserMouth,LipsyncUk} from './lipsync-uk.mjs';

test('maps all eight server shapes to Oculus IDs and preserves millisecond timing',()=>{
 assert.deepEqual(Object.values(oculus),['aa','E','I','O','U','PP','FF','sil','sil']);
 assert.deepEqual(oculusAudio([{atMs:0,id:'A'},{atMs:150,id:'MBP'},{atMs:220,id:'SIL'},{atMs:500,id:'U'}],700),{
   visemes:['aa','PP','U'],vtimes:[0,150,500],vdurations:[150,70,200],
 });
});
test('rejects invalid cues and estimates Ukrainian consonants and vowels',()=>{
 const estimated=oculusAudio([{atMs:-5,id:'A'},{atMs:0,id:'wrong'}],950,'Мамо, привіт!');
 assert(estimated.visemes.includes('PP'));
 assert(estimated.visemes.includes('aa'));
 assert(estimated.visemes.includes('I'));
 assert(estimated.vtimes.every((t,i)=>t+estimated.vdurations[i]<=950.00001));
 const module=new LipsyncUk();
 assert(module.wordsToVisemes('Вітаю!').visemes.includes('FF'));
});
test('browser clock waits until speech starts and can realign at a word boundary',()=>{
 const clock=browserMouth('Мамо, привіт!');
 assert.equal(clock.sample(2000).to,'sil');
 clock.start(1000);
 assert.equal(clock.sample(1030).to,'PP');
 clock.boundary(6,2250);
 assert.equal(clock.sample(2275).to,'PP');
});
