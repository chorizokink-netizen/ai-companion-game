import test from 'node:test';
import assert from 'node:assert/strict';
import {CALL_EXPRESSION_TARGETS,callMood,installCallMoods,applyCallMood} from './call-moods.js';

test('v7 keeps game reaction keys and aliases thoughtful to thinking',()=>{
 for(const mood of ['neutral','happy','sad','surprised','thinking'])assert.equal(callMood(mood),mood);
 assert.equal(callMood('thoughtful'),'thinking');
 assert.equal(callMood('concerned'),'sad');
 assert.equal(callMood('toString'),'neutral');
});

test('each real TalkingHead mood activates one v7 shape and preserves blink',()=>{
 const original={neutral:{baseline:{eyesLookDown:.1},anims:[{name:'blink'},{name:'mouth'},{name:'eyes'}]},sad:{baseline:{mouthPucker:.5},anims:[]},happy:{baseline:{mouthSmile:.2},anims:[]}};
 const head={animMoods:original};
 installCallMoods(head);
 assert.deepEqual(original.neutral.baseline,{eyesLookDown:.1});
 assert.deepEqual(head.animMoods.surprised.anims.map(a=>a.name),['blink','eyes']);
 ['happy','sad','surprised','thinking'].forEach((m,i)=>{
  const b=head.animMoods[m].baseline;
  assert.ok(b[CALL_EXPRESSION_TARGETS[i]]>.9);
  assert.equal(CALL_EXPRESSION_TARGETS.map(k=>b[k]).filter(x=>x>0).length,1);
 });
 assert.ok(Object.values(head.animMoods.neutral.baseline).every(x=>x===0));
});

test('thinking fixes an upward side glance, sadness looks down, and speaking softens the pose',()=>{
 const d={},eyes={};const stock={baseline:{},anims:[]};
 const head={moodName:'',animMoods:{neutral:stock,happy:stock,sad:stock},
  setMood(m){this.moodName=m;Object.assign(d,this.animMoods[m].baseline)},
  setFixedValue(k,v){eyes[k]=v},getBaselineValue(k){return d[k]},setBaselineValue(k,n){d[k]=n}};
 installCallMoods(head);
 assert.equal(applyCallMood(head,'thinking','neutral'),'thinking');
 assert.ok(eyes.eyesRotateX<0&&eyes.eyesRotateY!==0);
 applyCallMood(head,'listening','sad');
 assert.ok(eyes.eyesRotateX>0);
 applyCallMood(head,'speaking','surprised');
 assert.ok(d.callSurpriseV7>0&&d.callSurpriseV7<.55);
 assert.equal(eyes.eyesRotateX,0);
 applyCallMood(head,'idle','neutral');
 assert.equal(eyes.eyesRotateX,null);
 applyCallMood(head,'idle','surprised');
 assert.ok(d.callSurpriseV7>.9);
});
