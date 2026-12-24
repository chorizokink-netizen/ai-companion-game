import test from 'node:test';import assert from 'node:assert/strict';import {singleClipLease} from './single-clip-lease.mjs';
test('direct URL lease detaches prior source, rejects another portrait and never fetches a whole video or allocates a Blob',async()=>{
 Object.defineProperty(globalThis,'location',{configurable:true,value:new URL('https://game.test/v8.html')});
 let detached=0,fetches=0;const counts=[];
 const lease=singleClipLease({direct:true,native:true,detach:()=>detached++,observe:n=>counts.push(n),fetchBytes:()=>{fetches++;throw Error('unexpected fetch')}});
 const a=await lease.acquire({url:'https://game.test/pack/mira-2/listen.mp4'});assert.equal(a.direct,true);assert.equal(a.url,'https://game.test/pack/mira-2/listen.mp4');
 const b=await lease.acquire({url:'https://game.test/pack/mira-2/smile.mp4'});a.release();assert.equal(b.direct,true);assert.equal(fetches,0);b.release();lease.close();assert.equal(Math.max(...counts),1);assert.equal(counts.at(-1),0);assert(detached>=3);
 const other=singleClipLease({direct:true,detach:()=>{}});
 await assert.rejects(other.acquire({url:'https://game.test/pack/mira-1/listen.mp4'}));await assert.rejects(other.acquire({url:'https://evil.test/mira-2/listen.mp4'}));other.close();
 delete globalThis.location;
});

test('direct lease does not acquire replacement URL until release barrier completes',async()=>{
 Object.defineProperty(globalThis,'location',{configurable:true,value:new URL('https://game.test/v8.html')});
 let done;let blocked=false,detaches=0;
 const lease=singleClipLease({direct:true,native:true,detach:()=>{detaches++;if(detaches===2)return new Promise(r=>done=r);}});
 const a=await lease.acquire({url:'https://game.test/pack/mira-2/listen.mp4'});
 const next=lease.acquire({url:'https://game.test/pack/mira-2/smile.mp4'}).then(x=>{blocked=true;return x});
 await Promise.resolve();await Promise.resolve();assert.equal(blocked,false);done();
 const b=await next;assert.equal(b.direct,true);a.release();b.release();lease.close();delete globalThis.location;
});
