import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listeningBytes} from './listening-bytes.mjs';
test('only one compressed idle state is retained and cleared on pack/session change',async()=>{
 const slot=listeningBytes();let calls=0;const load=()=>{calls++;return new ArrayBuffer(16);};
 const a=await slot.get('a',load);assert.equal(await slot.get('a',load),a);
 assert.notEqual(await slot.get('b',load),a);assert.equal(calls,2);
 slot.clear();assert.notEqual(await slot.get('b',load),a);assert.equal(calls,3);
});
test('failed idle fetch can retry, and retired pending failures cannot evict current bytes',async()=>{
 const slot=listeningBytes();let reject;const old=slot.get('a',()=>new Promise((_,no)=>reject=no));
 await Promise.resolve();slot.clear();const bytes=new ArrayBuffer(1);const next=slot.get('b',()=>bytes);
 reject(Error('ended'));await assert.rejects(old);assert.equal(await next,bytes);assert.equal(await slot.get('b',()=>{throw Error('wrong');}),bytes);
 await assert.rejects(slot.get('c',()=>{throw Error('gone');}));assert.equal(await slot.get('c',()=>bytes),bytes);
});
