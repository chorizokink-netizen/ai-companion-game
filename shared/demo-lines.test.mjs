import {test} from 'node:test';
import assert from 'node:assert/strict';
import {demoLines,pickDemoLine} from './demo-lines.mjs';
import {defaultMemory,demoReply} from '../src/ai/companion.js';

test('90 distinct scene prompts per language, with a full rotation even at a fixed capped count',()=>{
  for(const [language,scenes] of Object.entries(demoLines)){
    assert.deepEqual(Object.keys(scenes),['room','movie','cook','paint','game','tea']);
    assert.equal(new Set(Object.values(scenes).flat()).size,90);
    for(const [activity,bank] of Object.entries(scenes)){
      assert.equal(bank.length,15);
      const played=[];
      let previousReply='';
      for(let index=0;index<=15;index++){
        const next=pickDemoLine({language,activity,phase:'engaged',count:18,previousReply});
        assert.ok(bank.includes(next));
        assert.notEqual(next,previousReply);
        played.push(next);
        previousReply=next;
      }
      assert.equal(new Set(played.slice(0,15)).size,15);
      assert.equal(played[0],played[15]);
    }
  }
});

test('unknown locale, activity and malformed count fall back without touching prototypes',()=>{
  assert.equal(pickDemoLine({language:'__proto__',activity:'constructor',count:NaN}),demoLines.uk.room[0]);
});

test('client preserves safety, persona and profile recall instead of choosing generic text',()=>{
  const memory=defaultMemory();
  const urgent=demoReply('I want to die',memory,'game','engaged',0,'en','','GB');
  assert.equal(urgent.type,'crisis');
  assert.equal(urgent.memory,memory);
  const female=demoReply('What movie do you like?',memory,'movie','intro',0,'en','',null,'female');
  const male=demoReply('What movie do you like?',memory,'movie','intro',0,'en','',null,'male');
  assert.notEqual(female.reply,male.reply);
  const name=demoReply('My name is Alexandra',memory,'paint','intro',2,'en');
  const recall=demoReply('What is my name?',name.memory,'tea','intro',5,'en');
  assert.match(recall.reply,/Alexandra/);
  const first=demoReply('Okay',memory,'cook','engaged',18,'en');
  const second=demoReply('Okay',memory,'cook','engaged',18,'en',first.reply);
  assert.notEqual(first.reply,second.reply);
});
