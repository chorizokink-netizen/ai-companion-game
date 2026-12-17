import test from 'node:test';
import assert from 'node:assert/strict';
import {brainFactPrompt,brainFactsFrom,brainMemorySlot,readBrainFacts,recallBrainFact,recentBrainFacts,rememberBrainFacts,selectedBrainFacts} from './call-brain-memory.mjs';
test('uses #61 fact slots and deterministic recall; corrections replace the old slot',()=>{
 const now=100000;
 const facts=['Мого кота звати Луна.','Мій велосипед синій.','Мій улюблений десерт — вишневий пиріг.','Завтра у мене співбесіда.'].map(x=>brainFactsFrom(x,now)).flat();
 facts.push(...brainFactsFrom('Мій велосипед не синій, а зелений.',now+1));
 const selected=selectedBrainFacts(facts,'Нагадай, як звати мою кішку?',now+1);
 assert.match(recallBrainFact('Нагадай, як звати мою кішку?',selected),/Луна/u);
 assert.match(recallBrainFact('Якого кольору мій велосипед?',selected),/зелений/u);
 assert.match(recallBrainFact('Коли в мене співбесіда?',selected),/завтра/iu);
 assert.match(recallBrainFact('Який мій улюблений десерт?',selected),/вишневий пиріг/u);
 assert.ok(brainFactPrompt(selected).length<=5);
});
test('retains explicit facts only; bounded and cleared without persisting call history',()=>{
 const now=100000;
 for(const phrase of ['Ти знаєш мою адресу?', 'Вона сказала «мою кішку звати Луна».','Я люблю пароль до пошти.'])assert.deepEqual(brainFactsFrom(phrase,now),[]);
 const values=new Map();
 const store={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const facts=brainFactsFrom('Завтра я піду в кіно.',now);
 assert.deepEqual(readBrainFacts(store,now),[]);
 rememberBrainFacts(store,facts,now);
 assert.deepEqual(readBrainFacts(store,now),facts);
 assert.deepEqual(recentBrainFacts(facts,now+8*86400000),[]);
 store.removeItem(brainMemorySlot);
 assert.deepEqual(readBrainFacts(store,now),[]);
});
