import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {createNative540Player,fetchNative540Clip} from './native-540-player.mjs';
import {videoMediaReleases} from './mobile-media-release.mjs';
class Video extends EventTarget{
 dataset={};src='';videoWidth=540;videoHeight=960;readyState=2;calls=[];frames=new Map();seq=0;
 play(){this.calls.push('play');return Promise.resolve()}
 pause(){this.calls.push('pause')}
 removeAttribute(k){if(k==='src'){this.src='';this.calls.push('src=empty')}}
 load(){assert.equal(this.src,'');this.calls.push('load')}
 requestVideoFrameCallback(cb){assert.equal(this.frames.size,0,'only one callback');const id=++this.seq;this.frames.set(id,cb);return id}
 cancelVideoFrameCallback(id){this.frames.delete(id)}
 next(){const [id,cb]=this.frames.entries().next().value;this.frames.delete(id);cb(1,{presentedFrames:id,mediaTime:id/24});}
}
const tick=()=>new Promise(r=>setImmediate(r));
const clip=id=>({id,url:'https://test.invalid/'+id+'.mp4'});
test('fetches only selected clip, releases previous decoder before fetch, poster out of frame',async()=>{
 const v=new Video(),poster={hidden:false};let next=0,presented=0;
 const p=createNative540Player(v,{poster,loadClip:async c=>{assert.equal(v.src,'');v.calls.push('fetch:'+c.id);return new Blob();},urls:{createObjectURL:()=> 'blob:'+(++next),revokeObjectURL:u=>{assert.equal(v.src,'');v.calls.push('revoke:'+u)}},onPresented:()=>presented++});
 assert.equal(v.preload,'none');assert.equal(p.prepareSilent(clip('unused')),false);assert.equal(v.calls.length,0);
 p.show(clip('one'),{loop:true});await tick();v.next();
 assert.equal(poster.hidden,true);assert.equal(presented,1);
 p.show(clip('two'));await new Promise(r=>setTimeout(r,140));v.next();
 assert.equal(v.frames.size,1);assert.equal(v.preload,'none');assert.equal(v.muted,true);
 v.dispatchEvent(new Event('ended'));assert.equal(v.frames.size,0);assert.equal(poster.hidden,false);
 assert.deepEqual(v.calls,['fetch:one','play','pause','src=empty','load','revoke:blob:1','fetch:two','play','pause','src=empty','load','revoke:blob:2']);
});
test('superseded fetch cannot attach stale URL; abort frees source and pending frame',async()=>{
 const v=new Video(),pending=[];let created=0;
 const p=createNative540Player(v,{loadClip:(c,{signal})=>new Promise(resolve=>pending.push({resolve,signal})),urls:{createObjectURL:()=> 'blob:'+(++created),revokeObjectURL(){} }});
 const a=new AbortController();
 p.show(clip('old'));p.show(clip('new'),{signal:a.signal});
 assert.equal(pending[0].signal.aborted,true);
 pending[0].resolve(new Blob());await tick();assert.equal(created,0);
 pending[1].resolve(new Blob());await tick();v.next();a.abort();
 assert.equal(v.src,'');assert.equal(v.frames.size,0);
});
test('rejects unexpected dimensions, never exposes or continues decoder',async()=>{
 const v=new Video();v.videoWidth=720;v.videoHeight=1280;let visible=0,fail=0;
 const p=createNative540Player(v,{onFrame:()=>visible++,loadClip:async()=>new Blob(),urls:{createObjectURL:()=> 'blob:one',revokeObjectURL(){} }});
 p.show(clip('bad'),{onFail:()=>fail++});await tick();v.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(visible,0);assert.equal(fail,1);assert.equal(v.src,'');assert.equal(v.frames.size,0);
});
test('exact signed 540 review file accepted; wrong checksum rejected before object URL',async()=>{
 const raw=await readFile(new URL('../../status/review/heroine-006/video-review/clips/listen-review.mp4',import.meta.url));
 const sha256=createHash('sha256').update(raw).digest('hex');
 const fetcher=async (_url,opts)=>{assert.equal(opts.cache,'no-store');return new Response(raw,{headers:{'content-length':String(raw.length)}})};
 const data={url:'https://test.invalid/listen.mp4',bytes:raw.length,sha256};
 const blob=await fetchNative540Clip(data,{fetcher,cryptoImpl:webcrypto});assert.equal(blob.size,raw.length);
 await assert.rejects(fetchNative540Clip({...data,sha256:'0'.repeat(64)},{fetcher,cryptoImpl:webcrypto}),/checksum/);
 // Even a correctly hashed 720p container claim is rejected before Blob
 // creation/decoder allocation. The signed release separately checks frames.
 const higher=Buffer.from(raw),avc=higher.indexOf(Buffer.from('avc1'),higher.indexOf(Buffer.from('stsd')));
 assert.ok(avc>0);higher.writeUInt16BE(720,avc+28);higher.writeUInt16BE(1280,avc+30);
 await assert.rejects(fetchNative540Clip({...data,sha256:createHash('sha256').update(higher).digest('hex')},{fetcher:async()=>new Response(higher),cryptoImpl:webcrypto}),/540x960/);
});
test('candidate routing allows only 540 and no fallback to 720 even on desktop',()=>{
 const hd={path:'media-mobile-720-1234567890abcdef/'},sd={path:'media-mobile-540-1234567890abcdef/'};
 assert.deepEqual(videoMediaReleases({native540:true,compact:false,hd,sd}).map(x=>x.variant),['mobile-540']);
 assert.deepEqual(videoMediaReleases({native540:true,compact:false,hd}),[]);
});
