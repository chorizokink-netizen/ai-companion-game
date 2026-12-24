import {ACTIVE_HEROINE} from './heroine-config.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MARKO_ENABLED, getEnabledCompanionSex, getEnabledPortraitIds, isDisabledCompanionAsset} from './companions.mjs';

test('paused Marko falls back to Mira and only enabled portraits can be picked', () => {
  assert.equal(getEnabledCompanionSex('male'), MARKO_ENABLED ? 'male' : 'female');
  assert.equal(getEnabledCompanionSex('female'), 'female');
  assert.equal(getEnabledCompanionSex('unknown'), 'female');
  const all = [...new Set(['mira-1', 'marko-1', 'mira-2', 'mark-2', 'mira-3',ACTIVE_HEROINE.id])];
  assert.deepEqual(getEnabledPortraitIds(all), [ACTIVE_HEROINE.id]);
});

test('output filter matches only standalone disabled companion tokens and keeps shared assets', () => {
  for (const path of ['avatars/marko-rb.glb', 'neural-packs/4/marko-1/foo.mp4', 'voice/greeting-male-marko-farewell.wav','portraits/marko.webp', 'models/man.glb', 'models/call-surface-man-v25.json', 'neural-packs/4/mira-1/foo.mp4', 'selfies-v5/mira-3/day-window.jpg']) {
    assert.equal(isDisabledCompanionAsset(path), !MARKO_ENABLED, path);
  }
  for (const path of ['portraits/'+ACTIVE_HEROINE.id+'.webp', 'avatars/mira-rb.glb', 'voice/greeting-female-mira.wav', 'assets/benchmark.json', 'voice/uk_UA-ukrainian_tts-medium.onnx']) {
    assert.equal(isDisabledCompanionAsset(path), false, path);
  }
});
