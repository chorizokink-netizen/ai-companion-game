import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {createHandheldCamera,createHandheldStory,HANDHELD_SCENARIOS,sampleHandheld,wantsRoomTour} from './call-handheld.js';

const layout={start:[0,0,0],waypoint:[-.32,0,-.25],seat:[-.77,.45,-.58],show:[-1.02,1.52,-1.06],table:[.12,1.16,.74]};
const s=(scenario,time)=>sampleHandheld(scenario,time,layout);
const near=(a,b,tolerance=.00001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);

test('camera beats change grip, distance and tabletop, with smooth starts and endings',()=>{
 assert.equal(s('grip',0).side,-1);
 assert.equal(s('grip',6).side,1);
 assert.equal(s('grip',10).side,-1);
 near(s('grip',2.2+.001).side,-1);
 assert.equal(s('distance',2.65).near,1);
 assert.equal(s('distance',6.6).wide,1);
 assert.equal(s('table',4).dock,1);
 assert.equal(s('table',4).grip,0);
 assert.equal(s('table',11.9).grip,1);
 assert.equal(s('table',11.9).dock,0);
});
test('standing, traveling and sitting have different world locations, then the lens can turn to a room object',()=>{
 assert.equal(s('walk',0).seat,1);
 assert.equal(s('walk',2.9).seat,0);
 assert.equal(s('walk',9.55).seat,1);
 assert.equal(s('walk',5).stride,1);
 near(s('walk',2.9).y,0);
 near(s('walk',9.55).x,layout.seat[0]);
 near(s('walk',9.55).z,layout.seat[2]);
 assert.equal(s('show',5.35).show,1);
 assert.equal(s('show',11).show,0);
});
test('speech calms the hand and reduced motion avoids automatic camera turns',()=>{
 const clock=createHandheldStory();
 let f;
 for(let t=0;t<=1000;t+=16)f=clock.tick(t,{speaking:true,reduced:false,spatial:true},layout);
 assert.ok(f.driftScale<.24);
 for(let t=1008;t<=2496;t+=16)f=clock.tick(t,{speaking:false,reduced:false,spatial:true},layout);
 assert.ok(f.driftScale>.94);
 for(let t=2500;t<=135000;t+=50)f=clock.tick(t,{speaking:false,reduced:true,spatial:true},layout);
 assert.equal(f.stage,'held');
 assert.equal(f.driftScale,0);
});
test('eye-level propped phone is stationary, and tours and swipes keep the face centered',()=>{
 const camera=new PerspectiveCamera(17,390/844,.01,20);
 camera.position.set(0,1.4,2.38);camera.lookAt(0,1.4,0);
 const start=camera.position.clone(),q=camera.quaternion.clone();
 const eye=new Vector3(0,1.62,.12);
 const draw=createHandheldCamera(camera,eye,new Vector3(0,1.43,0),2.38);
 const frame=(state,seconds,view)=>{let r;draw(state,{seconds,view,spatial:true,warmStart:1,probe:value=>r=value},()=>1);return r;};
 assert.deepEqual(frame(s('table',4),1).camera,frame(s('table',6),2).camera);
 assert(frame(s('table',4),1).camera[1]>=eye.y+s('table',4).y);
 near(frame(s('table',6),2).roll,0);
 assert.ok(frame(s('held',4),2,{yaw:32,pitch:2,zoom:1}).camera[0]>.25);
 const nearFrame=frame(s('distance',2.6),2),wideFrame=frame(s('distance',6),2);
 assert.ok(wideFrame.widthDistance>nearFrame.widthDistance+.12);
 const held=frame(s('held',0),2),show=frame(s('show',5),2);
 assert(show.camera[0]>held.camera[0]+.14,'room tour translates the lens toward background props');
 near(show.target[0],held.target[0]);
 assert.deepEqual(camera.position,start);
 assert.deepEqual(camera.quaternion.toArray(),q.toArray());
 assert.equal(camera.fov,17);
});

test('all phone stages and transitions preserve a downward eye-level view and centered live face',()=>{
 const eye=new Vector3(.06,1.68,.06);
 for(const aspect of [390/844,375/667,16/9]){
  const camera=new PerspectiveCamera(17,aspect,.01,20);
  camera.position.set(0,1.4,2.38);camera.lookAt(0,1.4,0);
  const draw=createHandheldCamera(camera,eye,new Vector3(0,1.43,0),2.38);
  for(const name of ['held',...HANDHELD_SCENARIOS]){
   let previous;
   for(let i=0;i<=120;i++){
    const at=i/10,state=s(name,at);
    const live=eye.clone().add(new Vector3(state.x+.012,state.y+.037,state.z-.016));
    const view={yaw:35*Math.sin(at*.25),pitch:20*Math.sin(at*.35-1.6),zoom:1+.16*Math.sin(at*.2)};
    let snapshot;
    draw(state,{seconds:at,view,spatial:true,reduced:false,warmStart:Math.min(1,at),probe:r=>snapshot=r},follow=>{
     follow(live,state);
     const projected=live.clone().project(camera);
     assert(Math.abs(projected.x)<.035,name+' face horizontal center');
     assert(projected.y>0&&projected.y<.19,name+' eyes remain in the central band');
     assert(camera.position.y>=live.y+.002,name+' no low lens');
     assert(camera.position.y<=live.y+.10,name+' eye-level range');
     return true;
    });
    if(previous)assert(new Vector3(...snapshot.camera).distanceTo(new Vector3(...previous.camera))<.095,name+' smooth path');
    previous=snapshot;
   }
  }
 }
});
test('review timelines allow only known cases and explicit tour prompts avoid generic talk about rooms',()=>{
 assert.deepEqual(HANDHELD_SCENARIOS,['grip','distance','table','walk','show']);
 for(const text of ['Міро, покажи мені кухню.','Покажи, що в тебе'.replace(',',''),'Що там у тебе позаду?'.replace(' у',' в'),'Show me your room.','Pokaż mi balkon.'])
   assert.equal(wantsRoomTour(text),true,text);
 for(const text of ['Розкажи про кухню','show me the price','я готую вечерю в кухні'])assert.equal(wantsRoomTour(text),false,text);
});

test('room request politely interrupts automatic reframing, speaks at the target, and never repeats',()=>{
 assert.ok(wantsRoomTour('Покажи, будь ласка, кімнату.'));
 assert.ok(!wantsRoomTour('Він написав: «Покажи кімнату».'));
 const clock=createHandheldStory();
 let now=0,told=0,f,pointedAt;
 const tick=()=>f=clock.tick(now,{speaking:false,reduced:false,spatial:true},layout);
 for(;now<=9000;now+=16)tick();
 assert.equal(f.scenario,'distance');
 clock.show(()=>{told++;pointedAt=now;});
 tick();
 assert.equal(f.scenario,'show');
 assert.equal(told,0);
 for(;now<=14500;now+=16)tick();
 assert.equal(told,1);
 assert.ok(pointedAt>12000&&pointedAt<13300);
 clock.show(()=>{told++;});
 for(;now<=17000;now+=16)tick();
 assert.equal(told,1);
});

test('a later turn cancels a held room request and its pointing line',()=>{
 const clock=createHandheldStory();
 let told=0,now=0;
 const tick=()=>clock.tick(now,{speaking:false,reduced:false,spatial:true},layout);
 tick();
 clock.show(()=>told++);
 for(;now<=950;now+=16)tick();
 clock.cancelTour();
 for(;now<=6000;now+=16)tick();
 assert.equal(told,0);
});

test('the idle phone shot leaves both arms resting and explicit camera beats ease their arm contact',()=>{
 assert.equal(s('held',0).armActivity,0);
 assert.equal(s('distance',6).armActivity,0);
 for(const beat of ['grip','table','walk','show']){
   assert.equal(s(beat,0).armActivity,0);
   assert.equal(s(beat,6).armActivity,1);
   assert.equal(s(beat,12).armActivity,0);
   assert(s(beat,.2).armActivity<s(beat,.6).armActivity);
 }
});

test('Compact portrait holds chest-up framing but still answers a room-tour request',()=>{
 const story=createHandheldStory(),opts={spatial:true,holdFrame:true};
 for(let now=0;now<140_000;now+=100){
  const next=story.tick(now,opts,layout);
  assert.equal(next.scenario,'held');assert.equal(next.wide,0);
 }
 assert(story.tick(140_000,opts,layout).driftScale<.35);
 let pointed=0;
 story.show(()=>pointed++);
 for(let now=140_100;now<146_000;now+=100)story.tick(now,opts,layout);
 assert.equal(pointed,1);
});
