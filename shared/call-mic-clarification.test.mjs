import test from 'node:test';
import assert from 'node:assert/strict';
import {MIC_RETRY_UK,warmMicClarification} from './call-mic-clarification.mjs';

test('blunt stand-alone microphone questions get the same gentle spoken/caption text',()=>{
 for(const line of ['Ти говориш чи ні?','Ти говориш, чи ні?!','Говориш чи ні','ТИ ГОВОРИШ ЧИ НІ.','Ти розмовляєш — чи ні?','Ти кажеш або ні?'])
   assert.equal(warmMicClarification(line),MIC_RETRY_UK,line);
 assert.equal(warmMicClarification('Ой. Ти говориш чи ні? Я зачекаю.'),'Ой. '+MIC_RETRY_UK+' Я зачекаю.');
 assert.equal(warmMicClarification(MIC_RETRY_UK),MIC_RETRY_UK);
});
test('unrelated words, questions and other languages stay intact',()=>{
 for(const line of ['Ти говориш про велосипед.','Ти говориш українською чи ні?','Ми можемо помовчати.','Ти очікував такого повороту чи ні?'])
   assert.equal(warmMicClarification(line),line);
 assert.equal(warmMicClarification('Ти говориш чи ні?','pl'),'Ти говориш чи ні?');
});
