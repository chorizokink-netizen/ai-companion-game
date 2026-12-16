import test from 'node:test';
import assert from 'node:assert/strict';
import {browserMouth,serverMouth,serverTiming,LipsyncUk} from './lipsync-uk.mjs';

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

test('server track is authoritative, with compatible older API fallback',()=>{
 const track={visemes:['viseme_aa','viseme_PP','viseme_O'],vtimes:[0,120,240],vdurations:[120,120,160]};
 const legacy=[{id:'A',atMs:0},{id:'MBP',atMs:120},{id:'O',atMs:240}];
 assert.deepEqual(serverTiming(track,legacy,400,'Привіт').visemes,['aa','PP','O']);
 assert.deepEqual(serverTiming(null,legacy,400,'Привіт').visemes,['aa','PP','O']);
 assert.deepEqual(serverTiming({...track,vtimes:[0,999,1]},legacy,400,'Привіт').visemes,['aa','PP','O']);
 let seconds=.17;
 const head=serverMouth(track,legacy,()=>seconds,400,'Мамо!');
 assert.equal(head.sample().to,'PP');
 seconds=.29;
 assert.equal(head.sample().to,'O');
 seconds=1;
 assert.equal(head.sample().to,'sil');
});
