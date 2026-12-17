import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PIPER_STEM,piperInputIds} from './piper-wasm.mjs';
const config=JSON.parse(await readFile(new URL('../../public/voice/'+PIPER_STEM+'.onnx.json',import.meta.url),'utf8'));

test('Piper text voice lowercases, decomposes Ukrainian letters, and preserves punctuation IDs',()=>{
  const map=config.phoneme_id_map;
  // NFD represents ї as і + combining diaeresis and й as и + combining breve.
  const text='Їж, Й?';
  const tokens=['і','\u0308','ж',',',' ','и','\u0306','?'];
  assert.deepEqual(piperInputIds(text,map),[...map['^'],...map._,...tokens.flatMap(t=>[...map[t],...map._]),...map.$]);
});

test('Control tokens and silence-only text are not passed as spoken input',()=>{
  const map=config.phoneme_id_map;
  assert.deepEqual(piperInputIds('^а$_',map),piperInputIds('а',map));
  assert.throws(()=>piperInputIds('?!_—',map),/Empty Ukrainian/);
});
