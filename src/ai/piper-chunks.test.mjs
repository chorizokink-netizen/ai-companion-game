import {test} from 'node:test';
import {deepEqual,equal,ok} from 'node:assert/strict';
import {piperChunks,commonPiperKind} from './piper-chunks.mjs';

test('short question and sentence punctuation survive streaming',()=>{
  deepEqual(piperChunks('Я поруч. Як минув твій день?'),['Я поруч.','Як минув твій день?']);
  deepEqual(piperChunks('Розумію, що тобі зараз непросто, і я готова тебе уважно вислухати.'),
    ['Розумію, що тобі зараз непросто,','і я готова тебе уважно вислухати.']);
});

test('long first sentence emits meaningful words and never drops the remainder',()=>{
  const text='Сьогодні я дуже хочу почути твою історію про те що трапилося коли ти нарешті вирішила відвідати друзів які недавно переїхали до нового міста.';
  const chunks=piperChunks(text);
  equal(chunks[0].split(' ').length,6);
  equal(chunks.join(' '),text);
  ok(chunks.every(part=>part.split(' ').length<=18));
});

test('bundled audio is an exact match, not a filler before original text',()=>{
  equal(commonPiperKind('Розумію.'),'understand');
  equal(commonPiperKind('Розумію?'),undefined);
  equal(commonPiperKind('Ще почуємось, бережи себе.'),'marko-farewell');
  equal(commonPiperKind('Розумію. Ти хочеш розповісти?'),undefined);
});
