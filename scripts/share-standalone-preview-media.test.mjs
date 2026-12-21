import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {deduplicateStandalone,routePinnedMedia} from './share-standalone-preview-media.mjs';

const original=`const base=new URL('./',location.href);
const mediaBase=new URL('./media-r2/',base);
async function cached(url){
  let r=await store.match(url); if(r)return r;
  r=await fetch(url,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});
  await store.put(url,r.clone());return r;
}`;
test('standalone preview fetches the shared URL but leaves its legacy offline keys unchanged',async()=>{
 const calls=[],cache=new Map();
 const originalKey='https://test.invalid/game/preview/neural/media-r2/neural-packs/v2/mira-1/speech.mp4';
 const existing='https://test.invalid/game/preview/neural/media-r2/neural-packs/v2/mira-1/listen.mp4';
 cache.set(existing,new Response('formerly cached'));
 const source=routePinnedMedia(original);
 const cacheAwareFetch=new Function('location','store','fetch',source+'\nreturn cached;')(
  new URL('https://test.invalid/game/preview/neural/'),{
   match:key=>cache.get(key)?.clone(),put:(key,r)=>cache.set(key,r),
  },url=>{calls.push(url);return new Response('fresh');});
 assert.equal(await (await cacheAwareFetch(existing)).text(),'formerly cached');
 assert.equal(await (await cacheAwareFetch(originalKey)).text(),'fresh');
 assert.deepEqual(calls,['https://test.invalid/game/video-mode/media-r5/neural-packs/v2/mira-1/speech.mp4']);
 assert(cache.has(originalKey));
 assert.equal(await (await cacheAwareFetch(originalKey)).text(),'fresh');assert.equal(calls.length,1);
 await cacheAwareFetch('https://test.invalid/game/preview/neural/voice/listen.wav');
 assert.equal(calls.at(-1),'https://test.invalid/game/preview/neural/voice/listen.wav');
 assert.throws(()=>routePinnedMedia('new pinned code'),/asset fetch changed/);
});
test('checks every duplicate before deleting anything and reports exact byte savings',async()=>{
 const dist=await mkdtemp(join(tmpdir(),'standalone-preview-'));
 try{
  const preview=join(dist,'preview/neural');
  const path='neural-packs/v1/mira-1';
  const nested=join(preview,'media-r2',path),shared=join(dist,'video-mode/media-r5',path);
  await Promise.all([mkdir(nested,{recursive:true}),mkdir(shared,{recursive:true})]);
  await writeFile(join(preview,'preview.js'),routePinnedMedia(original));
  await writeFile(join(nested,'clip.mp4'),'sample');await writeFile(join(shared,'clip.mp4'),'sampLe');
  await assert.rejects(deduplicateStandalone(dist),/content differs/);
  assert.equal(await readFile(join(nested,'clip.mp4'),'utf8'),'sample');
  await writeFile(join(shared,'clip.mp4'),'sample');
  assert.deepEqual(await deduplicateStandalone(dist),{verifiedFiles:1,savedBytes:6});
  await assert.rejects(readFile(join(nested,'clip.mp4')),e=>e.code==='ENOENT');
  assert.equal(await readFile(join(shared,'clip.mp4'),'utf8'),'sample');
 }finally{await rm(dist,{recursive:true,force:true});}
});
