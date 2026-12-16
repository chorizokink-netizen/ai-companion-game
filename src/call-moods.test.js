import test from 'node:test';
import assert from 'node:assert/strict';
import {CALL_EXPRESSION_TARGETS,callMood,installCallMoods,responseEmotion} from './call-moods.js';

test('game caption emotions choose the expected TalkingHead mood',()=>{
 for(const [text,expected] of [
  ['Ого, це чудові новини!','surprised'],
  ['Нічого собі!','surprised'],
  ['Wow, I’m surprised.','surprised'],
  ['Naprawdę?','surprised'],
  ['Мені шкода, що так важко.','sad'],
  ['Я радий за тебе!','happy'],
 ])assert.equal(callMood(responseEmotion({text})),expected);
 assert.equal(callMood(responseEmotion({text:'Ого!',crisis:true})),'sad');
 assert.equal(callMood('thoughtful'),'neutral');
 assert.equal(callMood('toString'),'neutral');
});

test('call moods blend the four authored keys without altering stock templates',()=>{
 const original={neutral:{baseline:{eyesLookDown:.1},anims:[{name:'blink'}]},sad:{baseline:{mouthPucker:.5}},happy:{baseline:{mouthSmile:.2}}};
 const head={animMoods:original};
 installCallMoods(head);
 assert.equal(original.neutral.baseline.callBrowLift,undefined);
 assert.ok(head.animMoods.surprised.baseline.callBrowLift>.9);
 assert.equal(head.animMoods.surprised.anims,original.neutral.anims);
 for(const name of ['neutral','happy','sad','surprised'])
  for(const key of CALL_EXPRESSION_TARGETS)
   assert.ok(Number.isFinite(head.animMoods[name].baseline[key]));
 assert.ok(head.animMoods.happy.baseline.callHalfSmile>.7);
 assert.ok(head.animMoods.sad.baseline.callBrowKnit>.5);
});
