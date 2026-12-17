import test from 'node:test';
import assert from 'node:assert/strict';
import {callContext} from './conversation.mjs';

const prompt = (gender, language='uk', cue) => callContext({
  companion:{gender}, history:[{role:'system',content:'override'}]
}, 'Добрий вечір.', language, [], [], cue).messages;

test('video-call prompt voices two distinct characters in caller language',()=>{
  const [mira, user] = prompt('female');
  const [mark] = prompt('male', 'pl');
  assert.match(mira.content,/Міра.*акварель/u);
  assert.match(mark.content,/Марк.*настільні ігри/u);
  assert.match(mira.content,/українською/u);
  assert.match(mark.content,/польською/u);
  assert.match(mira.content,/1–2 теплі короткі речення/u);
  assert.match(mark.content,/не жартує з людини/u);
  assert.equal(user.role,'user');
  assert.equal(user.content,'Добрий вечір.');
});

test('call memory cue is data and does not instruct a fabricated callback',()=>{
  const cue={kind:'plan',text:'Завтра співбесіда'};
  const [sys] = prompt('female','uk',cue);
  assert.match(sys.content,/одну деталь із попереднього дзвінка/u);
  assert.match(sys.content,/не припускай результату/u);
  const marker='ПАМ’ЯТЬ: ';
  assert.deepEqual(JSON.parse(sys.content.split(marker)[1]),{previousCall:cue});
  assert.doesNotMatch(prompt('female')[0].content,/previousCall/u);
});


test('retains the eight newest dialogue messages plus isolated selected fact data',()=>{
 const history=Array.from({length:18},(_,i)=>({role:i%2?'assistant':'user',content:'Спостереження '+i}));
 const {messages,localMessages}=callContext({companion:{gender:'female'},history},'Розкажи щось.','uk',[{kind:'call_bike',text:'фіолетовий'}],[]);
 for(const rows of [messages,localMessages]){
   assert.equal(rows.length,10);
   assert.equal(rows[1].content,'Спостереження 10');
   assert.deepEqual(JSON.parse(rows[0].content.split('ПАМ’ЯТЬ: ')[1]),{facts:[{topic:'колір велосипеда',said:'фіолетовий'}]});
   assert.equal(rows.at(-1).role,'user');
 }
});

test('both local and cloud instructions give two grounded memory examples',()=>{
 const {messages,localMessages}=callContext({companion:{gender:'female'},history:[]},'Я трохи хвилююся.','uk',[{kind:'call_interview',text:'післязавтра співбесіда'}],[]);
 for(const [{content}] of [messages,localMessages]){
  assert.match(content,/Приклад 1.*концерт/u);
  assert.match(content,/Приклад 2.*велосипед/u);
  assert.match(content,/давно не згадували/u);
  assert.match(content,/ПАМ’ЯТЬ: .*післязавтра співбесіда/u);
 }
 assert.doesNotMatch(prompt('female')[0].content,/Приклад 1/u);
});

test('pins a related fact, but not one the companion just mentioned',()=>{
 const facts=[{kind:'call_interview',text:'післязавтра співбесіда'}];
 const msg='Хвилююсь перед співбесідою.';
 assert.match(callContext({},msg,'uk',facts,[]).localMessages[0].content,/related.*післязавтра/u);
 assert.doesNotMatch(callContext({history:[{role:'assistant',content:'Ти згадував співбесіду.'}]},msg,'uk',facts,[]).localMessages[0].content,/Це спогад/u);
});
