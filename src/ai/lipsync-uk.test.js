import test from 'node:test';
import assert from 'node:assert/strict';
import {browserMouth,LipsyncUk} from './lipsync-uk.mjs';

test('browser clock waits until speech starts and can realign at a word boundary',()=>{
 const clock=browserMouth('Мамо, привіт!');
 assert.equal(clock.sample(2000).to,'sil');
 clock.start(1000);
 assert.equal(clock.sample(1030).to,'PP');
 clock.boundary(6,2250);
 assert.equal(clock.sample(2275).to,'PP');
});

test('browser-only Ukrainian estimator keeps a viseme and timing per span',()=>{
 const result=new LipsyncUk().wordsToVisemes('Мама й тато.');
 assert(result.visemes.includes('PP'));
 assert.equal(result.visemes.length,result.durations.length);
 assert.equal(result.visemes.length,result.times.length);
});
