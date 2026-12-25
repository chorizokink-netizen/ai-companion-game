import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fetchPhoneAAC,startPhoneAAC} from './phone-aac.mjs';
test('validates exact signed AAC and rejects different hashes',async()=>{
 const b=new Uint8Array([1,2,3]);const d={bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
 const r=()=>new Response(b,{headers:{'content-type':'audio/mp4'}});
 const blob=await fetchPhoneAAC(r(),d);assert.equal(blob.size,3);
 await assert.rejects(fetchPhoneAAC(r(),{...d,sha256:'0'.repeat(64)}),/checksum/);
});
class Audio extends EventTarget{
 constructor(){super();this.currentTime=0;}
 play(){return Promise.resolve();}
 pause(){this.paused=true;}
 removeAttribute(k){delete this[k];}
 load(){this.loaded=true;}
}
test('only signed blob URL lives during playback, end and abort release it once',async()=>{
 const a=new Audio(),revoked=[];const owner=new AbortController();let ends=0;
 const v=startPhoneAAC(new Blob(['aac']),{signal:owner.signal,makeAudio:()=>a,urls:{createObjectURL:()=> 'blob:signed',revokeObjectURL:u=>revoked.push(u)},onEnd:()=>ends++});
 await v.ready;assert.equal(a.src,'blob:signed');a.currentTime=3.12;a.dispatchEvent(new Event('ended'));owner.abort();v.cancel();
 assert.equal(ends,1);assert.equal(v.clock(),3.12);assert.equal(a.src,undefined);assert.equal(a.loaded,true);assert.deepEqual(revoked,['blob:signed']);
});
test('rejected playback releases URL and does not report success',async()=>{
 const a=new Audio(),revoked=[];a.play=()=>Promise.reject(Error('blocked'));
 const v=startPhoneAAC(new Blob(['aac']),{makeAudio:()=>a,urls:{createObjectURL:()=> 'blob:signed',revokeObjectURL:u=>revoked.push(u)}});
 await assert.rejects(v.ready,/blocked/);assert.deepEqual(revoked,['blob:signed']);assert.equal(a.src,undefined);
});
