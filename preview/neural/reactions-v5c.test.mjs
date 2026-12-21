import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseV5cReaction as choose,reactionKeys} from './reactions-v5c.mjs';
const result={intent:'general',reaction:{mood:'neutral'}};
test('dialogue chooses context, with late yawn and glance only on sparse turns',()=>{
  for(const [input,key] of [['Ха-ха-ха, смішно!','quietLaugh'],['Ого, невже?','surprise'],['Так, згодна','nodYes'],['Ні, навпаки','shakeNo']])
    assert.equal(choose({input,result}),key);
  assert.equal(choose({input:'Сьогодні довгий день.',result,elapsed:49_000,turn:7}),'lookAside');
  assert.equal(choose({input:'Ще трохи поговорімо.',result,night:true,elapsed:480_000,turn:11}),'lateYawn');
  assert.equal(choose({input:'Оце смішно!',result,night:true}),'nightSmile');
  assert.equal(choose({input:'Ще трохи поговорімо.',result,night:false,elapsed:480_000,turn:11}),null);
  assert.equal(reactionKeys.length,8);
});
test('no repetition, no safety/portrait interruptions, no word fragments',()=>{
  assert.equal(choose({input:'Ого!',result,last:'surprise'}),null);
  assert.equal(choose({input:'Потакати не буду',result}),null);
  assert.equal(choose({input:'Анімація уніфікована',result}),null);
  for(const r of [{...result,blocked:'crisis'},{...result,renderedPhoto:true},{...result,intent:'sadness'}])assert.equal(choose({input:'Ого!',result:r}),null);
});
