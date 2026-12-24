import test from 'node:test';import assert from 'node:assert/strict';import {prepareNativeRecordedPair} from './native-recorded-pair.mjs';
test('matching AAC prepares before acquiring the only native video source',async()=>{
 let resolve,clipCalls=0;const audio=new Promise(r=>resolve=r);const signal=new AbortController().signal;
 const p=prepareNativeRecordedPair({audio:()=>audio,clip:async()=>{clipCalls++;return 'clip';},signal});
 await Promise.resolve();assert.equal(clipCalls,0);resolve('ready AAC');assert.deepEqual(await p,['clip','ready AAC']);assert.equal(clipCalls,1);
});
test('failed or aborted AAC never detaches listening video',async()=>{
 let clipCalls=0;const clip=async()=>{clipCalls++;};
 await assert.rejects(prepareNativeRecordedPair({audio:async()=>{throw Error('AAC invalid');},clip}),/AAC invalid/);
 const ac=new AbortController();let resolve;const audio=new Promise(r=>resolve=r),p=prepareNativeRecordedPair({audio:()=>audio,clip,signal:ac.signal});
 ac.abort();resolve('too late');await assert.rejects(p,{name:'AbortError'});assert.equal(clipCalls,0);
});
