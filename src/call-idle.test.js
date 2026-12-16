import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {callHairstyles} from './call-hair-catalog.js';
import {AnimationClip,Bone,Group,QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three';
import {idleAssetPaths,idleClip,idleIds,createIdleSchedule} from './call-idle-catalog.js';
import {createCallIdle,prepareIdleClip} from './call-idle.js';

test('six actions are available for both casts; contact and cup fits are local',()=>{
 assert.equal(idleIds.length,6);
 assert.equal(idleAssetPaths.length,14);
 assert.equal(new Set(idleAssetPaths).size,14);
 assert.equal(idleClip('female','listen-cheek').path,'anims/mira-idle-listen-cheek.glb');
 assert.equal(idleClip('male','sip-cup').path,'anims/marko-idle-sip-cup.glb');
 assert.equal(idleClip('male','sip-cup').cup,true);
 assert.equal(idleClip('female','tuck-hair','shoulder-waves').path,'anims/mira-idle-tuck-hair-shoulder-waves.glb');
 assert.equal(idleClip('female','tuck-hair','low-ponytail').path,'anims/mira-idle-tuck-hair-low-ponytail.glb');
 assert.equal(idleClip('male','tuck-hair','side-sweep').path,'anims/marko-idle-tuck-hair-side-sweep.glb');
 assert.equal(idleClip('male','tuck-hair','brushed-back').path,'anims/marko-idle-tuck-hair-brushed-back.glb');
 assert.equal(idleClip('male','tuck-hair','low-ponytail').path,'anims/marko-idle-tuck-hair.glb');
 assert.equal(idleClip('female','breath-shift').loop,true);
 assert.equal(idleClip('female','breath-shift').path,idleClip('male','breath-shift').path);
 assert.equal(idleClip('female','unknown'),null);
});
test('each installed hairstyle has a distinct lightweight hair-contact action',()=>{
 const clips=new Set();
 for(const [gender,looks] of Object.entries(callHairstyles))for(const style of ['default',...looks.map(({id})=>id)]){
   const {path}=idleClip(gender,'tuck-hair',style);
   assert(idleAssetPaths.includes(path));
   const bytes=readFileSync(new URL('../public/'+path,import.meta.url));
   assert(bytes.length<=150_000);
   assert.equal(bytes.readUInt32LE(0),0x46546c67);
   const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
   assert.equal(gltf.animations.length,1);
   const action=gltf.animations[0];
   assert.equal(action.name,'tuck-hair');
   assert(action.channels.every(({target})=>target.path==='rotation'));
   assert(Math.abs(gltf.accessors[action.samplers[0].input].max[0]-5.2)<1e-6);
   clips.add(createHash('sha256').update(bytes).digest('hex'));
 }
 assert.equal(clips.size,6);
});
test('listening, six seconds of quiet, humor and the global cooldown',()=>{
 const s=createIdleSchedule();
 assert.equal(s.pick(0,'listening',null,false,true),null);
 assert.equal(s.pick(1250,'listening',null,false,true),'listen-cheek');
 assert.equal(s.pick(5000,'speaking',null,true,true),null);
 assert.equal(s.pick(8000,'listening',null,false,true),null);
 assert.equal(s.pick(16249,'idle',null,false,true),null);
 assert.equal(s.pick(16250,'idle',null,false,true),'sip-cup');
 assert.equal(s.pick(33750,'idle',null,false,true),'shoulder-stretch');
 assert.equal(s.pick(53750,'idle',{humor:true,id:1},false,true),'soft-laugh');
 assert.equal(s.pick(68750,'idle',{humor:true,id:1},false,true),'sip-cup');
 assert.equal(s.pick(86250,'idle',{humor:true,id:1},false,true),'shoulder-stretch');
 const listening=createIdleSchedule();
 listening.pick(0,'listening',null,false,true);
 assert.equal(listening.pick(1250,'listening',null,false,true),'listen-cheek');
 listening.resetQuiet();
 listening.pick(15000,'listening',null,false,true);
 assert.equal(listening.pick(16250,'listening',null,false,true),'tuck-hair');
 const early=createIdleSchedule();
 early.pick(0,'idle',null,false,true);
 assert.equal(early.pick(5999,'idle',null,false,true),null);
 assert.equal(early.pick(6000,'idle',null,false,true),'sip-cup');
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
