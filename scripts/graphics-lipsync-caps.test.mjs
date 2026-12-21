import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {changedGraphicsClipCap} from './stage-video-graphics-v1.mjs';

const caps=JSON.parse(await readFile(new URL('../assets-src/neural-video/graphics-lipsync-caps.json',import.meta.url),'utf8')).targets;
const v4=JSON.parse(await readFile(new URL('../status/review/lipsync-v4/approved-clips.json',import.meta.url),'utf8'));
test('specific verified replacement bytes are capped at both existing grades',async()=>{
 assert.equal(Object.keys(caps).length,39);
 assert.equal(Object.keys(v4).length,24);
 for(const [clip,{sha256}] of Object.entries(v4))assert.equal(caps[sha256]?.clip,clip,`missing approved cap for ${clip}`);
 for(const [hash,entry] of Object.entries(caps)){
  const [id,clip]=entry.clip.split('/');
  const m=JSON.parse(await readFile(new URL(`../assets-src/neural-video/verified-v3-speech/${id}/manifest.json`,import.meta.url),'utf8'));
  assert.equal(m.phrases.find(p=>p.id===clip).sha256,hash);
  for(const w of [540,720])assert.equal(changedGraphicsClipCap(caps,hash,id,clip,w),entry[w]-64);
  assert.throws(()=>changedGraphicsClipCap(caps,hash,id,'wrong',540),/Invalid verified graphics cap/);
 }
 assert.equal(changedGraphicsClipCap(caps,'f'.repeat(64),'mira-1','listen',720),null);
});
