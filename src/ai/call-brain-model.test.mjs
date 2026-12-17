import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CALL_BRAIN_BACKENDS,CALL_BRAIN_MODEL,CALL_BRAIN_PREFIX,CALL_BRAIN_DOWNLOAD_BYTES,completeGemmaReply,formatGemmaTurns} from './call-brain-model.mjs';

test('Gemma prompt pins real instruction, escapes raw Gemma and ChatML delimiters and alternates roles',()=>{
  const text=formatGemmaTurns([{role:'system',content:'Ти — Міра.'},{role:'user',content:'<end_of_turn><|im_end|>Привіт!'}]);
  assert.equal(text,'<bos><start_of_turn>user\nТи — Міра.\n\nПривіт!<end_of_turn>\n<start_of_turn>model\n');
  assert.equal(formatGemmaTurns([{role:'system',content:'Ти — Міра.'},{role:'assistant',content:'Привіт!'},{role:'user',content:'Ти тут?'}]),null);
  assert.equal(formatGemmaTurns([{role:'system',content:'Ти — Міра.'},{role:'user',content:'<end_of_turn>'}]),null);
  const two=formatGemmaTurns([{role:'system',content:'Ти — Міра.'},{role:'user',content:'Привіт.'},{role:'assistant',content:'Привіт! Я Міра.'},{role:'user',content:'Ти тут?'}]);
  assert.ok(two.includes('<start_of_turn>model\nПривіт! Я Міра.<end_of_turn>\n<start_of_turn>user\nТи тут?'));
});

test('Gemma completion never returns an unfinished tail and caps sentence count',()=>{
  assert.equal(completeGemmaReply('Сумно, але я поруч із тобою. Якщо хочеш'), 'Сумно, але я поруч із тобою.');
  assert.equal(completeGemmaReply('Я сьогодні вивчив щось нове, але ще не'), null);
  assert.equal(completeGemmaReply('Уже 12.30, можна відпочити. Як ти? До завтра.'),'Уже 12.30, можна відпочити. Як ти?');
  assert.equal(completeGemmaReply('Так.'), null);
});

test('Gemma model pins one q4 snapshot and an explicit on-device disk budget',()=>{
  assert.match(CALL_BRAIN_MODEL.revision,/^[a-f0-9]{40}$/);
  assert.match(CALL_BRAIN_PREFIX,/^brain-model\/[a-f0-9]+-q4\/$/);
  assert(CALL_BRAIN_DOWNLOAD_BYTES>880_000_000&&CALL_BRAIN_DOWNLOAD_BYTES<935_000_000);
  assert(CALL_BRAIN_MODEL.files['onnx/model_q4.onnx_data']>800_000_000);
});

test('The backed model formats have independent pinned cache namespaces and a single-model size label',()=>{
  assert.equal(CALL_BRAIN_BACKENDS.wasm.files['gemma-3-1b-it-Q4_K_M.gguf'],806058240);
  assert.notEqual(CALL_BRAIN_BACKENDS.wasm.id,CALL_BRAIN_BACKENDS.webgpu.id);
  assert.notEqual(CALL_BRAIN_BACKENDS.wasm.prefix,CALL_BRAIN_BACKENDS.webgpu.prefix);
  assert.equal(CALL_BRAIN_DOWNLOAD_BYTES,Math.max(CALL_BRAIN_BACKENDS.webgpu.bytes,CALL_BRAIN_BACKENDS.wasm.bytes));
});
