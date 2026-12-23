import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshStandardMaterial,PerspectiveCamera,Vector3} from 'three';
import {applyPhoneOptics,blendPhoneMeter,createPhoneLens,phoneMeter,phoneVerticalFov,CALL_DIAGONAL_FOV} from './call-phone-camera.js';

test('front camera uses a 73-degree diagonal in portrait and landscape',()=>{
 for(const a of [390/844,1,16/9]){
  const vertical=phoneVerticalFov(a)*Math.PI/180;
  const diagonal=2*Math.atan(Math.tan(vertical/2)*Math.hypot(a,1))*180/Math.PI;
  assert(Math.abs(diagonal-73)<1e-8);
 }
});
test('cropped optical distance and eye-centered orbit restore the authoring camera',()=>{
 const camera=new PerspectiveCamera(17,390/844,.1,100);camera.position.set(.03,1.52,2.38);
 const target=new Vector3(.03,1.52,0),eye=new Vector3(.04,1.65,.03);camera.lookAt(target);
 const base=camera.position.clone(),quaternion=camera.quaternion.clone();
 const draw=createPhoneLens(camera);
 for(let i=0;i<30;i++)draw(target,i*.11,false,false,()=>{
   assert(camera.position.z>.51&&camera.position.z<.81);
   assert.equal(camera.fov,phoneVerticalFov(camera.aspect,CALL_DIAGONAL_FOV));
   const screen=eye.clone().project(camera);
   assert(Math.abs(screen.x)<.01&&screen.y>0&&screen.y<.18);
   assert(camera.position.y>=eye.y&&camera.position.y<eye.y+.08);
 },eye);
 assert(camera.position.equals(base));assert(camera.quaternion.equals(quaternion));
 assert.equal(camera.fov,17);
 assert.throws(()=>draw(target,2,false,true,()=>{assert(camera.position.y>eye.y);throw Error('draw');},eye));
 assert(camera.position.equals(base));
});
test('exposure and white balance adapt slowly and darkness increases grain',()=>{
 const q={daylight:1,night:false,movement:0,sourceX:.32,seconds:0};
 assert(phoneMeter({...q,night:true}).gain>phoneMeter(q).gain);
 const side=phoneMeter({...q,movement:20}),straight=phoneMeter(q);
 assert(side.exposure>straight.exposure);assert(side.warmth>straight.warmth);
 const s={exposure:1,warmth:0};blendPhoneMeter(s,side,130);
 assert(s.exposure>1&&s.exposure<side.exposure);assert(s.warmth>0&&s.warmth<side.warmth);
});
test('barrel correction composes with the existing material hook once',()=>{
 const m=new MeshStandardMaterial();let count=0;m.onBeforeCompile=()=>count++;
 const aspect={value:.46};applyPhoneOptics(m,aspect);applyPhoneOptics(m,aspect);
 const shader={uniforms:{},vertexShader:'#include <project_vertex>'};m.onBeforeCompile(shader);
 assert.equal(count,1);assert.equal(shader.uniforms.callPhoneAspect,aspect);
 assert.equal(shader.vertexShader.match(/phoneRadius/g).length,2);
});
