import test from 'node:test';
import assert from 'node:assert/strict';
import { neuralV8CallCases, missingNeuralV8CallClips } from './neural-v8-call-fixtures.mjs';

test('each of the six portraits requires its two intros and exact spoken call-test reply', () => {
  const ids = neuralV8CallCases.map(([id]) => id);
  assert.equal(new Set(ids).size,6);
  for (const [face,,,reply] of neuralV8CallCases) {
    const intros = [{id:'intro-day'},{id:'intro-night'}];
    assert.deepEqual(missingNeuralV8CallClips(face, null),['intro-day','intro-night',reply]);
    assert.deepEqual(missingNeuralV8CallClips(face,[...intros,{id:'unrelated-reply'}]),[reply]);
    assert.deepEqual(missingNeuralV8CallClips(face,[...intros,{id:reply}]),[]);
  }
  assert.throws(()=>missingNeuralV8CallClips('old-face',[]),RangeError);
});
