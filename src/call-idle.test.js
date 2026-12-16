import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AnimationClip,Bone,Group,QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three';
import {idleAssetPaths,idleClip,idleIds,nextIdleAccent} from './call-idle-catalog.js';
import {createCallIdle,prepareIdleClip} from './call-idle.js';

test('six actions are available for both casts; contact and cup fits are local',()=>{
 assert.equal(idleIds.length,6);
 assert.equal(idleAssetPaths.length,11);
 assert.equal(new Set(idleAssetPaths).size,11);
 assert.equal(idleClip('female','listen-cheek').path,'anims/mira-idle-listen-cheek.glb');
 assert.equal(idleClip('male','sip-cup').path,'anims/marko-idle-sip-cup.glb');
 assert.equal(idleClip('male','sip-cup').cup,true);
 assert.equal(idleClip('female','tuck-hair','shoulder-waves').path,'anims/mira-idle-tuck-hair-shoulder-waves.glb');
 assert.equal(idleClip('female','breath-shift').loop,true);
 assert.equal(idleClip('female','breath-shift').path,idleClip('male','breath-shift').path);
 assert.equal(idleClip('female','unknown'),null);
});
test('listening, thinking, gentle pauses and positive reactions select distinct accents',()=>{
 assert.equal(nextIdleAccent('listening',false,0),'listen-cheek');
 assert.equal(nextIdleAccent('thinking',false,0),'tuck-hair');
 assert.equal(nextIdleAccent('idle',false,1),'sip-cup');
 assert.equal(nextIdleAccent('idle',true,1),'soft-laugh');
 assert.notEqual(nextIdleAccent('thinking',true,1),'soft-laugh');
});
test('only one bounded quaternion action on the actual named bones can bind',()=>{
 const root=new Group(),head=new Bone();head.name='Head';root.add(head);
 const q=new QuaternionKeyframeTrack('Head.quaternion',[0,5],[0,0,0,1,0,0,.1,.995]);
 const good=new AnimationClip('test',5,[q]);
 assert.equal(prepareIdleClip(root,[good]).tracks[0].bone,head);
 assert.throws(()=>prepareIdleClip(root,[good,good]),/exactly one/);
 assert.throws(()=>prepareIdleClip(root,[new AnimationClip('short',2,[q])]),/duration/);
 assert.throws(()=>prepareIdleClip(root,[new AnimationClip('bad',5,[new VectorKeyframeTrack('Head.position',[0,5],[0,0,0,1,1,1])])]),/joint/);
});

test('the sampled cup and bound pose are scoped to one draw and disposed on switch',async()=>{
 const originalWindow=globalThis.window;
 globalThis.window={matchMedia:()=>({matches:false})};
 const rig=new Group(),hand=new Bone(),cup=new Group();
 hand.name='RightHand';rig.add(hand);
 const sample=new QuaternionKeyframeTrack('RightHand.quaternion',[0,2.5,5],
   [0,0,0,1,0,0,Math.SQRT1_2,Math.SQRT1_2,0,0,0,1]);
 const animation=new AnimationClip('sip-cup',5,[sample]);
 const idle=createCallIdle({head:{armature:rig},gender:'female',read:async path=>
   path.endsWith('idle-cup.glb')?{scene:cup}:{animations:[animation]}});
 try{
   await idle.seek('sip-cup',.5);
   assert.equal(cup.parent,hand);
   idle.draw(()=>{
     assert.equal(cup.visible,true);
     assert(Math.abs(hand.quaternion.z-Math.SQRT1_2)<.00001);
   });
   assert.equal(cup.visible,false);
   assert.deepEqual(hand.quaternion.toArray(),[0,0,0,1]);
   idle.clear();idle.step(5000,'speaking',null,true,null);
   idle.draw(()=>assert.equal(cup.visible,false));
 }finally{
   idle.dispose();globalThis.window=originalWindow;
 }
 assert.equal(cup.parent,null);
});
