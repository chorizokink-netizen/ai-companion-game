import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selfiePlaceRequest,orderedVideoSelfies,videoSelfieFiles} from './call-video-handheld.js';
import {callPhotoIntent} from './call-photos.js';

const route=line=>callPhotoIntent(line)?.key==='selfie'?selfiePlaceRequest(line):null;
test('12 natural localized requests select 6 exact locations',()=>{
  const examples=[
    ['Скинь селфі з парку','park'],['Покажи себе в бібліотеці','library'],
    ['Зроби фото, селфі біля вікна','window'],['Скинь селфі з кав’ярні','cafe'],
    ['Wyślij selfie z parku','park'],['Pokaż selfie w bibliotece','library'],
    ['Pokaż selfie na ulicy','street'],['Wyślij selfie z kuchni','kitchen'],
    ['Send me a selfie in the park','park'],['Take a selfie at the library','library'],
    ['Show me your selfie by the window','window'],['Take a selfie at the café','cafe'],
  ];
  for(const [sample,expected] of examples)assert.deepEqual(route(sample),{include:[expected],exclude:[]},sample);
});
test('unrelated or refused utterances never select a specific scene',()=>{
  for(const example of ['Не скидай мені селфі з парку','Покажи фото парку','Take a selfie while parking','Ми були в бібліотеці?','Скинь селфі'])assert.equal(route(example),null,example);
});
test('targeted fallback never returns a different location; generic rotation still works',()=>{
  const id='marko-3';
  const ask=(...include)=>({include,exclude:[]});
  assert.deepEqual(orderedVideoSelfies(id,0,ask('park')),[0]);
  assert.match(videoSelfieFiles(id)[orderedVideoSelfies(id,-1,ask('library'))[0]],/\/library\.jpg$/);
  assert.deepEqual(orderedVideoSelfies(id,1,ask('park')),[0]);
  assert.deepEqual(orderedVideoSelfies(id,1,ask('../../park')),[]);
  assert.deepEqual(orderedVideoSelfies('../other',-1,ask('park')),[]);
  assert.deepEqual(orderedVideoSelfies(id,-1),[0,1,2,3,4,5]);
  assert.deepEqual(orderedVideoSelfies(id,1),[2,3,4,5,0]);
});
test('requested alternatives stay within scope and negative names are exclusion, not selection',()=>{
  const id='mira-1';
  const routes=[
    ['Скинь селфі з парку або бібліотеки',[0,1]],
    ['Скинь селфі з бібліотеки, не з парку',[1]],
    ['Pokaż selfie nie w bibliotece, tylko w parku',[0]],
    ['Send me a selfie not in the park',[1,2,3,4,5]],
  ];
  for(const [example,expected] of routes)assert.deepEqual(orderedVideoSelfies(id,-1,route(example)),expected,example);
  const skips=[
    ['Скинь селфі з парку або біля вікна',0,[3,0]],
    ['Send me a selfie not in the street',3,[5,0,1,2]],
    ['Pokaż selfie nie w parku, tylko w bibliotece',5,[1]],
  ];
  for(const [example,previous,expected] of skips){
    const choices=orderedVideoSelfies(id,previous,route(example));
    assert.deepEqual(choices,expected,example);
    assert.notEqual(choices[0],orderedVideoSelfies(id,previous)[0],example);
  }
});

const root=fileURLToPath(new URL('../assets-src/neural-video/',import.meta.url));
const pinned='75eb3d93e516d789f3e2f347c4a494c27d2d924c6c8fb1d7018cab2df9d5fdab';
const sha=body=>createHash('sha256').update(body).digest('hex');
const original=readFileSync(resolve(root,'selfies-v2/checks.json'));
const proof=JSON.parse(original);

test('all 24 V2 photos and the original review manifest are immutable',()=>{
  assert.equal(sha(original),pinned);
  assert.equal(Object.keys(proof.files).length,24);
  for(const [url,{bytes,sha256}] of Object.entries(proof.files)){
    assert.match(url,/^selfies-v2\/(?:mira|marko)-[1-3]\/(?:kitchen|window|street|cafe)\.jpg$/);
    const jpg=readFileSync(resolve(root,url));
    assert.equal(jpg.length,bytes,url);
    assert.equal(sha(jpg),sha256,url);
  }
});
test('all four near-threshold window cases remain present under their original names',()=>{
  const flags=Object.entries(proof.files).filter(([url,row])=>url.endsWith('/window.jpg')&&row.cosine<.61);
  assert.deepEqual(flags.map(([url])=>url).sort(),[
    'selfies-v2/marko-2/window.jpg','selfies-v2/marko-3/window.jpg',
    'selfies-v2/mira-1/window.jpg','selfies-v2/mira-2/window.jpg',
  ]);
  assert.ok(flags.every(([,row])=>row.cosine>=.6&&row.cosine>row.closestOther));
});
