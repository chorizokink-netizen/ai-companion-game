import test from 'node:test';
import assert from 'node:assert/strict';
import {recordedStart,recordedStartBudgetMs} from './recorded-start.mjs';

test('a stalled media prepare cannot commit after the recorded start budget',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const session=new AbortController(), gate=recordedStart(session.signal);
  let deliver;
  const late=new Promise(resolve=>{deliver=resolve;});
  const pending=assert.rejects(gate.wait(late),{name:'AbortError'});
  t.mock.timers.tick(recordedStartBudgetMs);
  deliver('late media');
  await pending;
  assert.equal(gate.signal.aborted,true);
  assert.equal(session.signal.aborted,false);
  gate.stop();
});

test('a ready recorder keeps playing past the startup budget but not after hang-up',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const session=new AbortController(), gate=recordedStart(session.signal);
  assert.equal(await gate.wait(Promise.resolve('ready media')),'ready media');
  gate.started();
  t.mock.timers.tick(recordedStartBudgetMs*10);
  assert.equal(gate.signal.aborted,false);
  session.abort();
  assert.equal(gate.signal.aborted,true);
  gate.stop();
});

test('an already ended call never accepts ready media',async ()=>{
  const session=new AbortController();
  session.abort();
  const gate=recordedStart(session.signal);
  await assert.rejects(gate.wait(Promise.resolve('ready media')),{name:'AbortError'});
  gate.stop();
});

test('disposing a budget after the first frame does not abort visible media',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const session=new AbortController(), gate=recordedStart(session.signal,2200);
  gate.started();gate.dispose();
  t.mock.timers.tick(2201);
  assert.equal(gate.signal.aborted,false);
});


test('a never-resolving optional silent reaction releases the 2200ms gate without ending the call',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const session=new AbortController(), gate=recordedStart(session.signal,2200);
  const stalled=assert.rejects(gate.wait(new Promise(()=>{})),{name:'AbortError'});
  t.mock.timers.tick(2200);
  await stalled;
  assert.equal(gate.signal.aborted,true);
  assert.equal(session.signal.aborted,false);
  gate.stop();
  const next=recordedStart(session.signal,2200);
  assert.equal(await next.wait(Promise.resolve('next turn')),'next turn');
  next.dispose();
});
