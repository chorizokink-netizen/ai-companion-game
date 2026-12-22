import test from 'node:test';
import assert from 'node:assert/strict';
import {companionGenders,companionPortraits,disabledCompanionAsset,savedCompanionGender} from './companion-roster.mjs';
import {embeddedGame} from '../preview/neural/game-embed.js';

test('production roster migrates old Marko saves and rejects disabled embedded faces',()=>{
  assert.deepEqual(companionGenders,['female']);
  assert.deepEqual(companionPortraits,['mira-1','mira-2','mira-3']);
  assert.equal(savedCompanionGender(null),null);
  assert.equal(savedCompanionGender({gender:'male'}),'female');
  assert.equal(savedCompanionGender({gender:'female'}),'female');
  const host={location:new URL('https://game.test/video-mode/?game=1&face=marko-3'),parent:{location:new URL('https://game.test/')},localStorage:{getItem:key=>key==='tykho:age'?'true':null}};
  assert.equal(embeddedGame(host).authorized,true);
  assert.equal(embeddedGame(host).face,null);
  host.location.searchParams.set('face','mira-3');
  assert.equal(embeddedGame(host).face,'mira-3');
});
test('release selector drops Marko assets without matching female/shared files',()=>{
  for(const path of ['video-mode/media-r5/neural-packs/v4/marko-2/manifest.json',
    'voice/greeting-male-day.wav','models/outfit-man-sport.glb','avatars/marko.glb','models/man.glb',
    'selfies-v5/marko-1/day-cafe.jpg','posters\\rocketbox\\marko-day.webp'])assert(disabledCompanionAsset(path),path);
  for(const path of ['avatars/mira.glb','voice/greeting-female-day.wav','models/outfit-woman-sport.glb','models/woman.glb',
    'voice/uk_UA-ukrainian_tts-medium-q8.onnx','photos-v2/cup.webp'])assert(!disabledCompanionAsset(path),path);
});
