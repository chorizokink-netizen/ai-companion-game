import test from 'node:test';
import assert from 'node:assert/strict';
import {mediaAbortSignal} from './media-abort-signal.mjs';

test('Chrome 113-compatible signal aborts pending request with original session reason', async t=>{
  const restore=Object.getOwnPropertyDescriptor(AbortSignal,'any');
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined});
  t.after(()=>Object.defineProperty(AbortSignal,'any',restore));
  const parent=new AbortController();
  const reason=new DOMException('Call ended','AbortError');
  const signal=mediaAbortSignal(parent.signal,1000);
  assert.equal(signal.aborted,false);
  parent.abort(reason);
  assert.equal(signal.reason,reason);
  assert.equal(mediaAbortSignal(parent.signal,1000).reason,reason);
  const timed=mediaAbortSignal(new AbortController().signal,5);
  await new Promise(resolve=>timed.addEventListener('abort',resolve,{once:true}));
  assert.equal(timed.reason.name,'TimeoutError');
});

test('native fetch timeout composition remains abortable',()=>{
  const parent=new AbortController();
  const signal=mediaAbortSignal(parent.signal,1000);
  parent.abort();
  assert.equal(signal.aborted,true);
  assert.equal(signal.reason.name,'AbortError');
});
