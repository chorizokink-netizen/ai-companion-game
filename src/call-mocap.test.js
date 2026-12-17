import test from 'node:test';
import assert from 'node:assert/strict';
import {AnimationClip,Bone,Group,QuaternionKeyframeTrack} from 'three';
import {bindMocap,createCallMocap,createMocapSchedule,mocapPath} from './call-mocap.js';

test('hands only during actual speech, with 9–10 seconds between onsets',()=>{
 const s=createMocapSchedule(()=>.73);
 for(let t=0;t<5000;t+=50)assert.equal(s.sample(t,'idle').accent,null);
 const hand=[];
 for(let t=5000;t<36_000;t+=50){if(s.sample(t,'speaking').accent)hand.push(t);}
 assert.equal(hand.length,3);
 assert(hand[0]>=7200);
 assert(hand.slice(1).every((t,i)=>t-hand[i]>=9730&&t-hand[i]<=9800));
 assert.equal(s.sample(40_000,'idle').accent,null);
 s.nod(41_000);
 assert.deepEqual(s.sample(41_020,'listening'),{base:'listening',accent:'nod'});
 assert.equal(s.sample(41_030,'listening').accent,null);
 assert.equal(mocapPath('male','talking'),'anims/marko-rb-mocap-talking.glb');
});

const makeRig=()=>{
 const armature=new Group(),body=new Bone(),hand=new Bone(),neck=new Bone();
 body.name='Spine';hand.name='RightHand';neck.name='Neck';
 armature.add(body,hand,neck);
 const make=(name)=>new QuaternionKeyframeTrack(name+'.quaternion',[0,1.5,3],[0,0,0,1,.08,0,0,.99679,0,0,0,1]);
 const read=(...names)=>new AnimationClip('mocap',3,names.map(make));
 return {armature,body,hand,neck,read};
};

test('speech base does not rotate hands and listening nod only acts on the neck',()=>{
 const {armature,read}=makeRig();
 assert.deepEqual(bindMocap(armature,'talking',[read('Spine','RightHand')]).tracks.map(t=>t.bone.name),['Spine']);
 assert.deepEqual(bindMocap(armature,'nod',[read('RightHand','Neck')]).tracks.map(t=>t.bone.name),['Neck']);
 assert.throws(()=>bindMocap(armature,'idle',[read('RightHand','RightHand')]),/Invalid motion bone/);
});

test('motion layers only during draw, and speech cutoff dissolves the foreground gesture',async()=>{
 const {armature,hand,body,read}=makeRig();
 const seen=[];
 const motion=createCallMocap({armature,gender:'female',onPose:v=>seen.push(v),read:async(_,role)=>
   [role==='shrug'?read('RightHand'):role==='nod'?read('Neck'):read('Spine')]});
 await Promise.resolve();
 motion.step(0,'idle');
 motion.step(1500,'idle');
 motion.draw(1500,()=>assert(body.quaternion.x>.01));
 assert.equal(body.quaternion.x,0);
 motion.step(2000,'speaking');await Promise.resolve();
 motion.step(4200,'speaking');
 motion.draw(4700,()=>assert(hand.quaternion.x>.005));
 assert.equal(hand.quaternion.x,0);
 motion.step(4710,'listening');
 motion.draw(4720,()=>{});
 assert.equal(seen.at(-1).accent,null);
 motion.draw(4900,()=>assert.equal(hand.quaternion.x,0));
 motion.dispose();
});
