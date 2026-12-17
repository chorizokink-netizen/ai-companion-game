import {callSttPrompt} from './stt-hints.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemory} from '../memory.mjs';
import {factLemma,lemmaSimilarity,LEMMA_MATCH_THRESHOLD,recallRecentDetail,missingCallValue,recallCallValue,selectCallFacts,utteranceFacts} from './facts.mjs';

test('persists a dated structured slot, ranks it against unrelated facts, and recalls the latest value',()=>{
 const db=createMemory();try{
   const first=utteranceFacts('Мою кішку звати Марта. Мене турбує співбесіда.','uk');
   assert.deepEqual(first,[{kind:'call_pet',text:'Марта'},{kind:'call_concern',text:'співбесіда'}]);
   db.add('one',first.map(x=>({...x,updatedAt:10})));
   db.add('one',utteranceFacts('Мою кішку звати Луна.','uk').map(x=>({...x,updatedAt:30})));
   db.add('one',first.map(x=>({...x,updatedAt:20})));
   db.add('one',Array.from({length:8},(_,i)=>({kind:'plan',text:'незв’язаний план '+String.fromCharCode(97+i),updatedAt:40+i})));
   const ask='Нагадай, як звати мою кішку?';
   const chosen=selectCallFacts([],db.list('one'),ask);
   assert.equal(chosen.length,5);
   assert.equal(chosen[0].updatedAt,30);
   assert.equal(recallCallValue(ask,chosen,'uk'),'Ти казав, що твого улюбленця звати Луна.');
   assert.equal(recallCallValue(ask,db.list('different'),'uk'),undefined);
   assert.equal(recallCallValue('Якого кольору мій велосипед?',chosen,'uk'),undefined);
   assert.deepEqual(utteranceFacts(ask,'uk'),[]);
   assert.equal(db.clear('one')>0,true);
   assert.deepEqual(db.list('one'),[]);
 }finally{db.close()}
});

test('an explicit color correction replaces a stored slot; a denial alone does not write another value',()=>{
 const db=createMemory();try{
   db.add('one',utteranceFacts('Мій велосипед синій.','uk').map(x=>({...x,updatedAt:10})));
   db.add('one',utteranceFacts('Тепер мій велосипед не синій, а зелений.','uk').map(x=>({...x,updatedAt:20})));
   assert.deepEqual(utteranceFacts('Мій велосипед не червоний.','uk'),[]);
   const ask='Нагадай, якого кольору мій велосипед?';
   assert.equal(recallCallValue(ask,selectCallFacts([],db.list('one'),ask),'uk'),'Ти казав, що твій велосипед зелений.');
 }finally{db.close()}
});

test('fuzzy Ukrainian recall resolves a close spelling only if a value was stored',()=>{
 const facts=[{kind:'call_pet',text:'Луна'},{kind:'call_dessert',text:'вишневий пиріг'}];
 assert.equal(recallCallValue('Нагада, як звати мою кишку?',facts,'uk'),'Ти казав, що твого улюбленця звати Луна.');
 assert.equal(recallCallValue('Нагада, що за десрт?',facts,'uk'),'Ти називав улюбленим десертом вишневий пиріг.');
 assert.equal(recallCallValue('Нагада, як звати мою кишку?',[],'uk'),undefined);
 assert.equal(recallCallValue('Я лікар і оглядаю кишку.',facts,'uk'),undefined);
});

test('letter noise in a recognized interview does not erase the stated day',()=>{
 const facts=utteranceFacts('Мене завтра співбасіда!','uk');
 assert.deepEqual(facts,[{kind:'call_interview',text:'завтра співбесіда',original:'завтра співбасіда'}]);
 assert.match(recallCallValue('А радає, коли в мене співбесіда, олиспівбесіда.',facts,'uk'),/завтра/iu);
 assert.deepEqual(utteranceFacts('Чи буде співбасіда?','uk'),[]);
 assert.doesNotMatch(utteranceFacts('Мене співбасіда!', 'uk').map(f=>f.text).join(' '),/завтра/iu);
});

test('known interview vowel confusions preserve an explicitly recognized day',()=>{
 const facts=utteranceFacts('Мене завтра співбисида!','uk');
 assert.deepEqual(facts,[{kind:'call_interview',text:'завтра співбесіда',original:'завтра співбисида'}]);
 assert.match(recallCallValue('Коли мене співбесіда?',facts,'uk'),/завтра/u);
 assert.deepEqual(utteranceFacts('Мене співбисида!','uk'),[]);
});
test('dessert dictation commas are accepted only with self-attribution',()=>{
 assert.deepEqual(utteranceFacts('Мій улюблений десерт, лимонний пиріг.','uk'),[{kind:'call_dessert',text:'лимонний пиріг'}]);
 assert.deepEqual(utteranceFacts('Її улюблений десерт, лимонний пиріг.','uk'),[]);
});

test('split Whisper interview words are normalized without inventing a day',()=>{
 const facts=utteranceFacts('Мене завтра спів би сіда, автра спів би сіда.','uk');
 assert.deepEqual(facts,[{kind:'call_interview',text:'завтра співбесіда',original:'завтра спів би сіда'}]);
 assert.match(recallCallValue('А гадай, коли в мене спів Басіда, Оле спів Басіда.',facts,'uk'),/завтра/iu);
 assert.deepEqual(utteranceFacts('У мене спів би сіда.','uk'),[{kind:'call_interview',text:'У мене співбесіда',original:'У мене спів би сіда'}]);
});

test('split recall cue looks up a saved value and never guesses a missing one',()=>{
 const facts=utteranceFacts('Мене завтра спів би сіда, автра спів би сіда.','uk');
 const question='А гадай, полив мене співбисіда, оли співбисіда.';
 assert.match(recallCallValue(question,facts,'uk'),/завтра/iu);
 assert.equal(recallCallValue(question,[],'uk'),undefined);
});

test('interview inflections and deletion share a lemma; SQLite retains the original bounded fact',()=>{
 const db=createMemory();
 try {
  assert.equal(factLemma('співбесіда'),factLemma('співбесіди'));
  assert.equal(factLemma('співбесда'),'співбесіда');
  const input='У мене завтра співбесда. Окрема репліка.';
  db.add('voice',utteranceFacts(input,'uk'));
  const [stored]=db.callFacts('voice');
  assert.equal(stored.original,'У мене завтра співбесда');
  assert.match(stored.lemma,/співбесіда/u);
  assert.equal(db.list('voice')[0].original,undefined);
  assert.match(recallCallValue('Нагадай дату співбесіди?',selectCallFacts([],db.callFacts('voice'),'Про співбесду'),'uk'),/завтра/u);
 } finally { db.close(); }
});

test('ASR lemma similarity accepts the inclusive 0.7 boundary and rejects an unrelated word',()=>{
 assert.equal(LEMMA_MATCH_THRESHOLD,.7);
 assert.equal(lemmaSimilarity('абвгдежзий','абвглежцюй'),.7);
 assert.ok(lemmaSimilarity('велосипед','велосепед')>=LEMMA_MATCH_THRESHOLD);
 assert.ok(lemmaSimilarity('співбесіда','співбесда')>=LEMMA_MATCH_THRESHOLD);
 assert.ok(lemmaSimilarity('співбесіда','десерт')<LEMMA_MATCH_THRESHOLD);
 const facts=[{kind:'plan',text:'купити абонемент',updatedAt:2},{kind:'event',text:'зустріч з архітектором',updatedAt:1}];
 assert.equal(selectCallFacts([],facts,'Як там з архїтектором?')[0].kind,'event');
});

test('noisy possessive questions do not invite guessed names or desserts',()=>{
 assert.match(missingCallValue('Піпанетаж як з ватимую кишку?',[],'uk'),/Нагадаєш/u);
 assert.match(missingCallValue('А родай, якими улюблений десерт, кей десерт.',[],'uk'),/Нагадаєш/u);
 assert.equal(missingCallValue('Який твій улюблений десерт?',[],'uk'),undefined);
});

test('specific dessert cue beats a fuzzy generic pet word',()=>{
 const query='А гадай, який мій улюблений десерт, ки десерт?';
 const pet={kind:'call_pet',text:'Луна'};
 assert.equal(recallCallValue(query,[pet],'uk'),undefined);
 assert.match(missingCallValue(query,[pet],'uk'),/десерт/u);
});

test('general recall picks one recent stored detail; a different topic must not leak it',()=>{
 const facts=[{kind:'name',text:'Марта',updatedAt:30},{kind:'interest',text:'малювати аквареллю',updatedAt:10},{kind:'plan',text:'піти в кіно',updatedAt:20}];
 assert.equal(recallRecentDetail('Про що ми говорили?',facts,'uk'),'Ти згадував чи згадувала: «піти в кіно».');
 assert.equal(recallRecentDetail('Що я казала про десерт?',facts,'uk'),undefined);
 assert.equal(recallRecentDetail('Що ти пам’ятаєш?',[],'uk'),undefined);
});

test('speech recognizer may split the interview topic with an extra consonant without changing the remembered date',()=>{
 const facts=utteranceFacts('Мене завтра спів Басіда. Автра спів Басіда.','uk');
 assert.match(recallCallValue('Хай, коли в мене спів без сіда, Оле спів без сіда!',facts,'uk'),/завтра/u);
 assert.equal(recallCallValue('Хай, коли в мене спів без сіда, Оле спів без сіда!',[],'uk'),undefined);
});


test('pet hints come only from an explicit first-person statement',()=>{
 const db=createMemory();try{
   const save=(message,updatedAt)=>db.add('one',utteranceFacts(message,'uk').map(x=>({...x,updatedAt})));
   const hints=()=>callSttPrompt(db.callFacts('one'));
   save('Мою кішку звати Луна.',10);
   assert.match(hints(),/Луна/u);
   for(const question of ['Сусідську кішку звати Зірка','Чи мою кішку звати Зірка','А чи мою кішку звати Зірка','Її кішку звати Зірка']){
     assert.deepEqual(utteranceFacts(question,'uk'),[]);
     save(question,20);
   }
   assert.match(hints(),/Луна/u);
   assert.doesNotMatch(hints(),/Зірка/u);
   save('Тепер мою кішку звати Зірка.',30);
   assert.match(hints(),/Зірка/u);
   assert.doesNotMatch(hints(),/Луна/u);
 }finally{db.close()}
});
