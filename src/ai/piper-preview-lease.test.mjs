import assert from 'node:assert/strict';
import test from 'node:test';
import {createPreviewPiperLease} from './piper-preview-lease.mjs';
class FakeWorker extends EventTarget{
  constructor(all,events){super();assert.ok(all.every(x=>x.terminated),'only one live Worker');all.push(this);this.events=events;this.calls=[];}
  postMessage(message){this.calls.push(message);}
  terminate(){assert.ok(!this.terminated);this.terminated=true;this.events.push('terminate');}
  done(bytes){const {id}=this.calls.findLast(x=>x.type==='synthesize');this.dispatchEvent(new MessageEvent('message',{data:{id,ok:true,heapBytes:bytes}}));}
}
function sandbox({every=12,threshold=40_000_000}={}){
 const controller=new AbortController(),all=[],calls=[],events=[];let online=true;
 const lease=createPreviewPiperLease({makeWorker:()=>new FakeWorker(all,calls),signal:controller.signal,isOnline:()=>online,policy:{every,heapGrowthBytes:threshold},onEvent:v=>events.push(v)});
 const start=(signal)=>lease.synthesize({text:'Привіт!',gender:'female',baseUrl:'https://example.test/video-mode/',signal,chunk(){}});
 const run=async(bytes)=>{const promise=start();all.at(-1).done(bytes);return promise;};
 return {lease,all,calls,events,controller,start,run,offline:()=>online=false,online:()=>online=true};
}
test('one prepare/graph request per Worker; the interval is applied only after playback',async()=>{
 const x=sandbox({every:2});x.lease.prepare('https://example.test/video-mode/');x.lease.prepare('https://example.test/video-mode/');
 assert.equal(x.all[0].calls.filter(x=>x.type==='prepare').length,1);
 x.lease.afterPlayback(await x.run(104_000_000));const r=await x.run(105_000_000);
 assert.equal(x.all.length,1);x.lease.afterPlayback(r);assert.equal(x.all.length,2);
 assert.equal(x.all[0].terminated,true);assert.equal(x.all[1].calls.length,0);
 x.lease.afterPlayback(r);assert.equal(x.all.length,2);x.controller.abort();assert.equal(x.all[1].terminated,true);
});
test('growth >40 MB from the first observed completed reply rotates, exactly 40 does not',async()=>{
 const x=sandbox();x.lease.afterPlayback(await x.run(90_000_000));x.lease.afterPlayback(await x.run(130_000_000));assert.equal(x.all.length,1);
 const p=await x.run(130_000_001);assert.equal(x.all.length,1);x.lease.afterPlayback(p);assert.equal(x.all.length,2);
 assert.equal(x.events.find(x=>x.type==='retired').reason,'heap');x.controller.abort();
});
test('an already working offline Worker is not killed until an online playback boundary',async()=>{
 const x=sandbox({every:1});x.offline();x.lease.afterPlayback(await x.run(null));assert.equal(x.all.length,1);assert.equal(x.events.at(-1).reason,'offline');
 x.online();x.lease.afterPlayback(await x.run(null));assert.equal(x.all.length,2);x.controller.abort();
});
test('abort hard-disposes that call and rejects pending work',async()=>{
 const x=sandbox();const p=x.start();x.controller.abort();await assert.rejects(p,{name:'AbortError'});assert.equal(x.all[0].terminated,true);await assert.rejects(x.start(),{name:'AbortError'});
});
test('afterPlayback never terminates a Worker with another active synth or counts a duplicate token',async()=>{
 const x=sandbox({every:1});const r=await x.run(100);const later=x.start();x.lease.afterPlayback(r);x.lease.afterPlayback(r);assert.equal(x.all.length,1);x.all[0].done(102);x.lease.afterPlayback(await later);assert.equal(x.all.length,2);x.controller.abort();
});
