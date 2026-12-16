import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemory} from '../memory.mjs';
import {recallCallValue,selectCallFacts,utteranceFacts} from './facts.mjs';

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
