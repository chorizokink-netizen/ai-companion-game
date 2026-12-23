import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,PerspectiveCamera,Scene} from 'three';
import {createHandheldRoomStage} from './call-handheld-render.js';

test('3D room shares the portrait lens and paints only on the timed backdrop pass',()=>{
 const camera=new PerspectiveCamera(66,390/844,.01,20);
 const portrait=new Scene(),room=new Group(),prev={test:true};
 let target=prev,renders=0,focusPasses=0;
 const stage=createHandheldRoomStage({
   getSize(v){return v.set(390,844)},getRenderTarget(){return target},
   setRenderTarget(v){target=v},render(world,lens){
     assert.deepEqual([target.width,target.height],[226,490]);
     if(world.isMesh){
       assert.equal(target.depthBuffer,false);
       assert.equal(world.material.uniforms.evening.value,1);
       assert.equal(world.material.uniforms.stepSize.value.x,.55/226);
       focusPasses++;return;
     }
     assert.equal(lens,camera);assert.ok(world.children.includes(room));renders++;
   },
 },portrait);
 stage.attach(room,'evening');stage.sample(camera,0,false);
 assert.equal(renders,1);assert.equal(target,prev);
 assert.ok(portrait.background?.isTexture);
 stage.sample(camera,100,false);
 assert.equal(renders,1,'fixed tabletop never redraws the room without a view change');
 camera.position.x=.02;stage.sample(camera,120,true);assert.equal(renders,2);
 camera.position.x=.04;stage.sample(camera,130,true);assert.equal(renders,2);
 stage.sample(camera,160,true);assert.equal(renders,3);assert.equal(focusPasses,3);
 camera.position.x=.045;stage.sample(camera,260,false);assert.equal(renders,3,'small idle drift reuses the already focused plate');
 camera.position.x=.052;stage.sample(camera,285,false);assert.equal(renders,4);
 assert.equal(focusPasses,4);
 camera.setViewOffset(390,844,0,0,390,532);stage.useBand(camera);
 assert.equal(portrait.background.repeat.y,532/844);
 assert.equal(portrait.background.offset.y,1-532/844);
 camera.setViewOffset(390,844,0,532,390,312);stage.useBand(camera);
 assert.equal(portrait.background.repeat.y,312/844);
 assert.ok(Math.abs(portrait.background.offset.y)<.00001);
 camera.clearViewOffset();stage.useBand(camera);
 assert.deepEqual(portrait.background.repeat.toArray(),[1,1]);
 assert.deepEqual(portrait.background.offset.toArray(),[0,0]);
 stage.dispose();assert.equal(room.parent,null);assert.equal(portrait.background,null);
});

test('compact room plate retains details without native-size multiplication',()=>{
 const camera=new PerspectiveCamera(66,375/667,.01,20), portrait=new Scene(), room=new Group();
 let target=null, passes=0;
 const stage=createHandheldRoomStage({
   getSize(v){return v.set(375,667)},getRenderTarget(){return target},
   setRenderTarget(v){target=v},render(world){
     assert.deepEqual([target.width,target.height],[173,307]);
     if(world.isMesh)assert.equal(world.material.uniforms.stepSize.value.x,.55/173);
     passes++;
   },
 },portrait,{compact:true});
 stage.attach(room,'day');stage.sample(camera,0,false);stage.sample(camera,100,false);
 assert.equal(passes,2,'still room retains both previous passes without drawing again');
 stage.dispose();
});
