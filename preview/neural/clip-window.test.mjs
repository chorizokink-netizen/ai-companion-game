import test from 'node:test';
import assert from 'node:assert/strict';
import {createClipWindow} from './clip-window.mjs';
const m=url=>({url,id:url});
test('never retains a third clip and does not revoke a leased player source',async()=>{
 const get=[],revoked=[],counts=[];
 const w=createClipWindow({fetchBytes:async media=>{get.push(media.id);return new ArrayBuffer(16);},
   makeUrl:()=>`blob:${get.at(-1)}`,revoke:v=>revoked.push(v),keep:clip=>clip.id==='listen',observe:n=>counts.push(n)});
 const a=await w.acquire(m('listen'),{native:true});
 const b=await w.acquire(m('smile'),{native:true});
 await assert.rejects(w.acquire(m('think')),/Both clip slots/);
 b.release();b.release();
 const c=await w.acquire(m('think'),{native:true});
 assert.deepEqual(revoked,['blob:smile']);
 const aa=await w.acquire(m('listen'),{native:true});
 assert.equal(aa.url,a.url);assert.deepEqual(get,['listen','smile','think']);
 aa.release();c.release();w.close();
 assert.deepEqual(revoked,['blob:smile','blob:think']);
 a.release();
 assert.deepEqual(revoked,['blob:smile','blob:think','blob:listen']);
 assert.equal(Math.max(...counts),2);
});
test('the last canceled waiter aborts its fetch and a late response never allocates a URL',async()=>{
 let respond,signal;
 const w=createClipWindow({fetchBytes:(media,owner)=>{signal=owner;return new Promise(r=>respond=r);},
   makeUrl:()=>{throw Error('An aborted load created a Blob URL');}});
 const abort=new AbortController();
 const pending=w.acquire(m('listen'),{native:true,signal:abort.signal});
 await Promise.resolve();
 abort.abort();
 await assert.rejects(pending,/AbortError/);
 assert.equal(signal.aborted,true);
 respond(new ArrayBuffer(16));
});
