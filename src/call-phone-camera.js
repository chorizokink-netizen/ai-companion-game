import {Vector3,Quaternion} from 'three';

export const PHONE_DIAGONAL_FOV=73;
// A portrait phone crops its wide sensor slightly for a close face call; it
// should not expose the ceiling merely to preserve a wide room perspective.
export const CALL_DIAGONAL_FOV=60;
export const CALL_FOCUS_DROP=.045;
export const phoneEyeOffset=pitch=>.035+Math.max(-20,Math.min(20,pitch??0))*.0015;
export function callFramingDistance(distance,oldFov,newFov){
 return Math.max(.31,((Math.max(.31,distance-.080)*Math.tan(oldFov*RAD/2)/Math.tan(newFov*RAD/2)*1.03)+.080)*.80);
}
const RAD=Math.PI/180;
const smooth=(a,b,t)=>a+(b-a)*t;
const limit=(v,min,max)=>Math.max(min,Math.min(max,v));

export function phoneVerticalFov(aspect,diagonal=PHONE_DIAGONAL_FOV){
 return 2*Math.atan(Math.tan(diagonal*RAD/2)/Math.hypot(1,aspect))/RAD;
}

export function phoneMeter({daylight,night,movement,sourceX,seconds}){
 const dark=night?1:daylight?0:.72;
 const angle=limit(movement/24,-1,1);
 return {
  exposure:1+(dark?.026:.014)*Math.sin(seconds*1.52+.4)+.034*angle*sourceX,
  warmth:(daylight?.004:.010)+.008*angle*sourceX+.006*Math.sin(seconds*.89+1),
  gain:.12+.15*dark,
 };
}

/** Preserve close-call composition with a crop of the 73° phone sensor.
 * Restore the authoring camera immediately so the
 * rig's orbit, stare, eye probes and time-based camera pose never accumulate. */
export function createPhoneLens(camera){
 const position=new Vector3(),targetRay=new Vector3(),saved=new Quaternion(),aim=new Vector3(),currentEye=new Vector3(),shift=new Vector3();
 return (target,seconds,moved,reduced,draw,eye=null)=>{
  position.copy(camera.position);saved.copy(camera.quaternion);
  const old=camera.fov,newFov=phoneVerticalFov(camera.aspect,CALL_DIAGONAL_FOV);
  const center=eye??target;
  targetRay.copy(position).sub(center);
  const distance=targetRay.length();
  const pitch=Math.atan2(targetRay.y,Math.hypot(targetRay.x,targetRay.z))/RAD;
  targetRay.y=0;
  if(targetRay.lengthSq()<.001)targetRay.set(0,0,1);
  // Eye level throughout the loading/room switch and the manual orbit. Keep
  // yaw and zoom, but map vertical movement to a comfortable phone height.
  const meters=callFramingDistance(distance,old,newFov);
  camera.position.copy(center).addScaledVector(targetRay.normalize(),meters);
  camera.position.y=center.y+phoneEyeOffset(moved?pitch:0);
  aim.copy(center);aim.y-=CALL_FOCUS_DROP;currentEye.copy(center);
  if(!reduced&&!moved){
   camera.position.x+=.004*Math.sin(seconds*3.1);
   camera.position.y+=.003*Math.sin(seconds*4.15);
  }
  const point=()=>{
   camera.lookAt(aim);
   if(!reduced&&!moved)camera.rotateZ(.082*Math.sin(seconds*2.31)*RAD);
   camera.updateMatrixWorld(true);
  };
  camera.fov=newFov;camera.updateProjectionMatrix();point();
  const follow=frameEye=>{
   shift.copy(frameEye).sub(currentEye);currentEye.copy(frameEye);
   aim.add(shift);camera.position.add(shift);point();
  };
  try{return draw(follow)}finally{
   camera.position.copy(position);camera.quaternion.copy(saved);
   camera.fov=old;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
 };
}

/** Apply low barrel distortion in existing avatar vertex shaders. Use the
 * full frustum coordinate for the radius, including the split-DPR renderer.
 * No extra render pass, full-screen filter or per-fragment noise. */
export function applyPhoneOptics(material,cameraAspect){
 if(!material||material.userData.callPhoneOptics)return;
 const before=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.userData.callPhoneOptics=true;
 material.customProgramCacheKey=()=>key+'|call-phone-optics-v1';
 material.onBeforeCompile=function(shader,renderer){
  before.call(this,shader,renderer);
  shader.uniforms.callPhoneAspect=cameraAspect;
  shader.vertexShader='uniform float callPhoneAspect;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
    vec2 phoneTan=mvPosition.xy / max(gl_Position.w, .001);
    float phoneRadius=min(1.,dot(phoneTan,phoneTan)*1.6);
    vec2 phoneSlide=phoneTan*gl_Position.w*(-.032*phoneRadius);
    gl_Position.xy+=phoneSlide*vec2(projectionMatrix[0][0],projectionMatrix[1][1]) * step(.1,callPhoneAspect);
  `);
 };
 material.needsUpdate=true;
}

export function blendPhoneMeter(state,target,elapsed){
 const t=1-Math.exp(-Math.min(elapsed,250)/580);
 state.exposure=smooth(state.exposure,target.exposure,t);
 state.warmth=smooth(state.warmth,target.warmth,t);
 return state;
}
