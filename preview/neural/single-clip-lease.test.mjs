import test from 'node:test';import assert from 'node:assert/strict';import {singleClipLease} from './single-clip-lease.mjs';
test('no next fetch until old fetch settles; detach and release before replacement',async()=>{
 const states=[],calls=[];let finish;
 const window=singleClipLease({observe:n=>states.push(n),detach:()=>calls.push('detach'),fetchBytes:(media,signal)=>{calls.push(media.url);return media.url==='a'?new Promise(r=>finish=r):Promise.resolve(new ArrayBuffer(16));}});
 const a=window.acquire({url:'a'});const rejected=assert.rejects(a,{name:'AbortError'});await new Promise(r=>setImmediate(r));
 const b=window.acquire({url:'b'});await new Promise(r=>setImmediate(r));assert.deepEqual(calls,['detach','a','detach']);finish(new ArrayBuffer(16));await rejected;const clip=await b;assert.equal(clip.trackData.byteLength,16);assert.equal(calls.at(-1),'b');clip.release();window.close();assert(Math.max(...states)===1);assert.equal(states.at(-1),0);
});
