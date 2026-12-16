import test from 'node:test';
import assert from 'node:assert/strict';
import {browserCallFact,callReaction,nextSilencePrompt,readReaction,recallCallFact,requestsQuiet} from './call-life.mjs';
import {callLifeLines} from './fixtures/call-life.mjs';

test('10 reactions preserve speech protocol and only accept approved gestures and moods',()=>{
  for(const [text,mood,gesture] of callLifeLines){
    const value=callReaction(text);
    if(mood)assert.equal(value.mood,mood,text);
    if(gesture!==undefined)assert.equal(value.gesture,gesture,text);
  }
  assert.deepEqual(readReaction({mood:'happy',gesture:'invalid'},{}),{mood:'happy',gesture:null});
  assert.equal(readReaction({mood:'toString'},{mood:'neutral'}).mood,'neutral');
  assert.deepEqual(callReaction('Ура!','',{crisis:true}),{mood:'sad',gesture:null});
});
test('recall is grounded in a short explicit browser fact, bounded and expires after seven days',()=>{
  const now=10000;
  const fact=browserCallFact('Завтра я піду в кіно.',now);
  assert.match(recallCallFact(fact,'uk',now),/Минулого разу.*кіно/u);
  assert.equal(browserCallFact('Я планую змінити пароль 34567890',now),null);
  assert.equal(browserCallFact('Яке зараз кіно?',now),null);
  assert.equal(recallCallFact({...fact,text:'https://example.test'},'uk',now),'');
  assert.equal(recallCallFact(fact,'uk',now+7*86400_000+1),'');
  assert.equal(recallCallFact({kind:'mood',text:'toString',updatedAt:now},'uk',now),'');
});
test('idle clock starts after 8 s, waits 20 s between prompts and honors explicit quiet',()=>{
  const state={lastActivity:500,lastPrompt:-Infinity,promptCount:0,quiet:false};
  assert.equal(nextSilencePrompt(state,8500,'uk'),'');
  const first=nextSilencePrompt(state,8501,'uk');
  assert.ok(first);
  state.lastPrompt=8501;state.promptCount=1;
  assert.equal(nextSilencePrompt(state,28500,'uk'),'');
  assert.notEqual(nextSilencePrompt(state,28501,'uk'),first);
  assert.ok(requestsQuiet('Давай трохи помовчимо'));
  assert.equal(nextSilencePrompt({...state,quiet:true},30000,'uk'),'');
});
