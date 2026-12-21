import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCallLifeClock,createCallLifeRig,GAZE_FOLLOW_MS,REPLY_INHALE_MS} from './call-alive-details.js';

test('eyes target orbit immediately, neck follows after 210ms, double tap centers',()=>{
 const clock=createCallLifeClock();
 for(let now=0;now<100;now+=10)clock.sample(now,'idle',null,0,0,false);
 const view={yaw:50,pitch:16};
 for(let age=0;age<GAZE_FOLLOW_MS;age+=10){
   const s=clock.sample(100+age,'idle',view,0,0,false);
   assert.equal(s.gaze,true);assert.equal(s.headYaw,0);assert.equal(s.headPitch,0);
 }
 const following=clock.sample(100+GAZE_FOLLOW_MS,'idle',view,0,0,false);
 assert(following.headYaw>0&&following.headPitch>0);
 let final;
 for(let now=320;now<3500;now+=16)final=clock.sample(now,'idle',null,0,0,false);
 assert.equal(final.gaze,false);assert.equal(final.headYaw,0);
});

test('quiet breathing slows while listening, and audio lead-in peaks before the line',()=>{
 const clock=createCallLifeClock();
 let s;
 for(let now=0;now<5000;now+=10)s=clock.sample(now,'listening',null,0,0,false);
 assert(s.rate<.211);
 clock.prepare(5000,5000+REPLY_INHALE_MS);
 s=clock.sample(5000+REPLY_INHALE_MS-10,'listening',null,0,0,false);
 assert(s.breath>.88&&s.lead===10);
 for(let now=5300;now<6900;now+=10)s=clock.sample(now,'speaking',null,0,0,false);
 assert(s.breath<.28&&s.rate>.28);
 clock.prepare(6900,7100);clock.cancel();
 assert.equal(clock.sample(6950,'idle',null,0,0,false).lead,0);
});

test('hair spring lags then settles; low FPS and reduced motion stay bounded',()=>{
 const clock=createCallLifeClock();
 clock.sample(0,'idle',null,0,0,false);
 const moved=clock.sample(20,'idle',null,.32,.23,false);
 assert(moved.hairYaw>0&&moved.hairYaw<1);
 const later=clock.sample(65,'idle',null,.32,.23,false);
 assert(later.hairYaw>moved.hairYaw);
 let last;
 for(let now=110;now<2000;now+=75){
   last=clock.sample(now,'idle',null,.32,.23,false);
   assert(Math.abs(last.hairYaw)<=1);
 }
 assert(Math.abs(last.hairYaw)<.001);
 const reduced=clock.sample(2300,'idle',{yaw:34,pitch:5},.6,.6,true);
 assert.equal(reduced.breath+reduced.headYaw+reduced.hairYaw+reduced.hairPitch,0);
});

test('a second swipe after a settled turn still gives eyes a lead',()=>{
 const clock=createCallLifeClock();
 let state;
 for(let t=0;t<1900;t+=10)state=clock.sample(t,'idle',{yaw:30,pitch:0},0,0,false);
 const settled=state.headYaw;
 for(let t=1900;t<1900+GAZE_FOLLOW_MS;t+=10){
   state=clock.sample(t,'idle',{yaw:-30,pitch:0},0,0,false);
   assert(Math.abs(state.headYaw-settled)<.002);
 }
 state=clock.sample(1900+GAZE_FOLLOW_MS,'idle',{yaw:-30,pitch:0},0,0,false);
 assert(state.headYaw<settled-.005);
});

test('the first pre-WAV render expands the torso immediately and restores the underlying pose',async()=>{
 const {Bone,Group,Vector2,Vector3}=await import('three');
 const armature=new Group(), chest=new Bone(),neck=new Bone(),head=new Bone();
 chest.name='Spine1';neck.name='Neck';head.name='Head';
 armature.add(chest);chest.add(neck);neck.add(head);
 const rig=createCallLifeRig(armature,[],{value:new Vector2()},false);
 rig.prepare(100,385);
 const interrupted=Error('draw interrupted');
 assert.throws(()=>rig.draw(340,'listening',null,{position:new Vector3(0,1.58,1)},
  null,false,()=>{
   assert(chest.scale.z>1.085);
   assert(Math.abs(chest.scale.z*neck.scale.z-1)<1e-12);
   throw interrupted;
  }), error=>error===interrupted);
 assert.deepEqual(chest.scale.toArray(),[1,1,1]);
 assert.deepEqual(neck.scale.toArray(),[1,1,1]);
});

test('the resting head follows after the glance and remains still in reduced motion',()=>{
 const clock=createCallLifeClock();
 let s,neutral;
 for(let t=0;t<=1000;t+=20)neutral=clock.sample(t,'listening',null,0,0,false).idleYaw;
 s=clock.sample(1020,'listening',null,0,0,false,{yaw:.23,pitch:.10});
 assert(Math.abs(s.idleYaw-neutral)<.005);
 for(let t=1040;t<=1800;t+=20)s=clock.sample(t,'listening',null,0,0,false,{yaw:.23,pitch:.10});
 assert(s.idleYaw-neutral>.025&&s.idleYaw<.083);
 assert(Math.abs(s.idleRoll)>0);
 const reduced=clock.sample(1820,'listening',null,0,0,true,{yaw:.23,pitch:.1});
 assert.deepEqual([reduced.idleYaw,reduced.idlePitch,reduced.idleRoll],[0,0,0]);
});
