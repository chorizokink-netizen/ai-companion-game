import test from 'node:test';
import assert from 'node:assert/strict';
import {createCallEmotions,spokenEmotion,EXPRESSION_LIMIT} from './call-emotions.js';
import {createFaceRhythm} from './call-face-life.js';

test('facial emotion and Piper prosody share the actual segment decision',()=>{
 assert.equal(spokenEmotion('Чудово, що в тебе вийшло!'),'joy');
 assert.equal(spokenEmotion('Мені шкода, що тобі зараз важко!'),'empathy');
 assert.equal(spokenEmotion('Це був довгий день.',null,'sad'),'empathy');
 assert.equal(spokenEmotion('Як це сталося?', 'surprised'),'surprise');
 assert.equal(spokenEmotion('Привіт!', 'happy'),'neutral');
});
test('all weights stay in range and mid-transition changes are continuous',()=>{
 const fx=createCallEmotions();fx.speak('Ура!',null,'happy',0);
 assert.equal(fx.sample(0).morphs.mouthSmileLeft,0);
 assert.equal(fx.sample(320).morphs.mouthSmileLeft,.60);
 assert(fx.sample(320).morphs.eyeSquintLeft>.20);
 const before=fx.sample(400);fx.speak('',null,'sad',400);
 assert.deepEqual(fx.sample(400).morphs,before.morphs);
 assert(fx.sample(595).morphs.browInnerUp>.11);
 assert.equal(fx.sample(790).morphs.browInnerUp,.24);
 assert.equal(fx.sample(790).morphs.mouthSmileLeft,0);
 for(let t=800;t<3200;t+=10)for(const weight of Object.values(fx.sample(t).morphs))assert(weight>=0&&weight<=EXPRESSION_LIMIT);
});
test('surprise is soft, releases, and cannot retrigger for successive short phonemes',()=>{
 const fx=createCallEmotions();fx.speak('Ого!', 'surprised','neutral',0,6000);
 fx.speak('Що ж?', 'surprised','question',440,6000);
 assert(fx.sample(320).morphs.eyeWideLeft<.25);
 assert(fx.sample(800).morphs.eyeWideLeft<.17);
 assert.equal(fx.sample(1000).morphs.eyeWideLeft,0);
});
test('thought gazes up and away before speech, returns to lens and alternates side',()=>{
 const fx=createCallEmotions();fx.think(0);
 assert.equal(fx.sample(0).gaze,0);
 assert(fx.sample(440).pitch<-.19);
 assert(fx.sample(700).gaze>.30);
 assert.equal(fx.sample(820).gaze,0);
 const first=fx.sample(840).morphs.browInnerUp,full=fx.sample(840,false);
 assert.equal(fx.sample(840,true).morphs.browInnerUp,first*.52);
 fx.think(1200);
 assert.equal(Math.sign(fx.sample(1500).yaw),-1);
 assert.equal(full.yaw,0);
});
test('positive listening gets a micro-smile; compassionate listening does not smile',()=>{
 const fx=createCallEmotions();fx.listen({mood:'happy',humor:true},0);
 assert.equal(fx.sample(300).morphs.mouthSmileLeft,.14);
 fx.listen({mood:'sad'},300);
 assert.equal(fx.sample(690).morphs.mouthSmileLeft,0);
 assert(fx.sample(690).morphs.browInnerUp>.22);
});
test('listening pauses blink earlier without burst-blinking',()=>{
 const rest=createFaceRhythm(()=>.5),speech=createFaceRhythm(()=>.5);
 for(let t=0;t<=1080;t+=5){rest.sample(t,false,true);speech.sample(t)}
 assert(rest.sample(1090,false,true).blink>.4);
 assert.equal(speech.sample(1090).blink,0);
 assert.equal(rest.sample(1720,false,true).blink,0);
});
test('spoken joy lifts lips, cheeks and eyes and holds through short neutral segments',()=>{
 const fx=createCallEmotions();fx.speak('Ура!',null,'happy',0,8000);
 const peak=fx.sample(400).morphs;
 assert(peak.mouthSmileLeft>=.57&&peak.cheekSquintRight>=.55&&peak.eyeSquintRight>=.38);
 fx.speak('Так.',null,'neutral',500);fx.speak('Чудово!',null,'happy',900);
 assert.equal(fx.sample(1550).morphs.mouthSmileLeft,.60);
 assert.equal(fx.sample(2080).morphs.mouthSmileLeft,0);
});
test('corner calibration only strengthens the positive lip lobe and leaves the speech target intact',async()=>{
 const {Float32BufferAttribute}=await import('three');
 const {refineRocketboxSmile}=await import('./call-emotions.js');
 const face=new Float32BufferAttribute([1,.01,2,4,0,5,7,-.02,8],3);
 const mouth=new Float32BufferAttribute([8,1,7,5,0,4,2,1,0],3);
 const geo={morphTargetsRelative:true,userData:{},morphAttributes:{position:[face,mouth]}};
 const mesh={geometry:geo,material:{name:'Rocketbox_Head'},morphTargetDictionary:{mouthSmileLeft:0,viseme_O:1}};
 refineRocketboxSmile(mesh,'male');
 const changed=geo.morphAttributes.position[0];
 assert(changed.getY(0)>.024&&changed.getX(0)>1);
 assert.equal(changed.getY(1),face.getY(1));assert.equal(changed.getY(2),face.getY(2));
 assert.equal(geo.morphAttributes.position[1],mouth);
 refineRocketboxSmile(mesh,'male');assert.equal(geo.morphAttributes.position[0],changed);
});
