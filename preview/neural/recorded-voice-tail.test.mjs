import test from 'node:test';
import assert from 'node:assert/strict';
import {waitRecordedVoiceEnd} from './recorded-voice-tail.mjs';

test('a visual end before the signed voice end keeps the reply active',async()=>{
  let end;const voice=new Promise(r=>end=r),call=new AbortController();
  let finished=false;const tail=waitRecordedVoiceEnd(voice,call.signal,100).then(()=>finished=true);
  await Promise.resolve();assert.equal(finished,false);
  end();await tail;assert.equal(finished,true);
});
test('a suspended or stalled voice tail has a finite deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let finished=false;
  const tail=waitRecordedVoiceEnd(new Promise(()=>{}),new AbortController().signal,40).then(()=>finished=true);
  t.mock.timers.tick(289);await Promise.resolve();assert.equal(finished,false);
  t.mock.timers.tick(1);await tail;assert.equal(finished,true);
});
test('hang-up releases the tail immediately',async()=>{
  const call=new AbortController(),tail=waitRecordedVoiceEnd(new Promise(()=>{}),call.signal,5000);
  call.abort();await tail;assert.equal(call.signal.aborted,true);
});
