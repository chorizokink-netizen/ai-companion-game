import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {anyPreviewSignal} from './abort-compat.mjs';

test('legacy WebKit combined deadline preserves first abort and detaches both sources',()=>{
  const saved=AbortSignal.any;
  try {
    AbortSignal.any=undefined;
    const call=new AbortController(),deadline=new AbortController(),reason=new Error('deadline');
    const signal=anyPreviewSignal([call.signal,deadline.signal]);
    assert.equal(signal.aborted,false);
    assert.equal(getEventListeners(call.signal,'abort').length,1);
    deadline.abort(reason);
    assert.equal(signal.reason,reason);
    assert.equal(getEventListeners(call.signal,'abort').length,0);
    assert.equal(getEventListeners(deadline.signal,'abort').length,0);
    call.abort(new Error('late'));
    assert.equal(signal.reason,reason);
  } finally { AbortSignal.any=saved; }
});
test('legacy composition respects an already-aborted call and installs no listeners',()=>{
  const saved=AbortSignal.any;
  try{
    AbortSignal.any=undefined;
    const call=new AbortController(),deadline=new AbortController(),reason=new Error('ended');
    call.abort(reason);
    const signal=anyPreviewSignal([deadline.signal,call.signal]);
    assert.equal(signal.reason,reason);
    assert.equal(getEventListeners(deadline.signal,'abort').length,0);
  }finally{AbortSignal.any=saved;}
});
