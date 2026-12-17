import {test} from 'node:test';
import {deepEqual,equal,ok} from 'node:assert/strict';
import {piperChunks,piperSegments,commonPiperKind} from './piper-chunks.mjs';

test('short question and sentence punctuation survive streaming',()=>{
  deepEqual(piperChunks('Я поруч. Як минув твій день?'),['Я поруч.','Як минув твій день?']);
  deepEqual(piperChunks('Розумію, що тобі зараз непросто, і я готова тебе уважно вислухати.'),
    ['Розумію, що тобі зараз непросто,','і я готова тебе уважно вислухати.']);
});

test('long first sentence emits meaningful words and never drops the remainder',()=>{
  const text='Сьогодні я дуже хочу почути твою історію про те що трапилося коли ти нарешті вирішила відвідати друзів які недавно переїхали до нового міста.';
  const chunks=piperChunks(text);
  ok([4,5,6].includes(chunks[0].split(' ').length));
  equal(chunks.join(' '),text);
  ok(chunks.every(part=>part.split(' ').length<=18));
});

test('sentence and internal joins are distinguished without breaking short questions',()=>{
  const clips=piperSegments('Сьогодні справді чудовий день, і я радію за тебе! Як це сталося?');
  deepEqual(clips.map(x=>[x.text,x.end]),[
    ['Сьогодні справді чудовий день,',false],['і я радію за тебе!',true],['Як це сталося?',true],
  ]);
});

test('long six-word question does not delay the first four words',()=>{
  const text='Який фільм тобі сподобався всупереч відгукам?';
  deepEqual(piperChunks(text),['Який фільм тобі сподобався','всупереч відгукам?']);
  deepEqual(piperChunks('Як минув твій день?'),['Як минув твій день?']);
});

test('bundled audio is an exact match, not a filler before original text',()=>{
  equal(commonPiperKind('Розумію.'),'understand');
  equal(commonPiperKind('Розумію?'),undefined);
  equal(commonPiperKind('Ще почуємось, бережи себе.'),'marko-farewell');
  equal(commonPiperKind('Розумію. Ти хочеш розповісти?'),undefined);
});
