import {Vector3,Quaternion} from 'three';

export const PHONE_DIAGONAL_FOV=73;
const RAD=Math.PI/180;
const smooth=(a,b,t)=>a+(b-a)*t;
const limit=(v,min,max)=>Math.max(min,Math.min(max,v));

export function phoneVerticalFov(aspect){
 return 2*Math.atan(Math.tan(PHONE_DIAGONAL_FOV*RAD/2)/Math.hypot(1,aspect))/RAD;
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

/** A shorter optical distance preserves close-call composition with a real
 * wide, diagonal 73° lens. Restore the authoring camera immediately so the
 * rig's orbit, stare, eye probes and time-based camera pose never accumulate. */
export function createPhoneLens(camera){
 const position=new Vector3(),targetRay=new Vector3(),saved=new Quaternion();
 return (target,seconds,moved,reduced,draw)=>{
  position.copy(camera.position);saved.copy(camera.quaternion);
  const old=camera.fov,newFov=phoneVerticalFov(camera.aspect);
  targetRay.set(0,0,-1).applyQuaternion(saved);
  const DOF=targetRay.dot(camera.position)-targetRay.dot(target);
  const depth=Math.max(.31,-DOF-.080);
  const keep=Math.tan(old*RAD/2)/Math.tan(newFov*RAD/2)*1.03;
  camera.position.addScaledVector(targetRay,depth*(1-keep));
  if(!reduced&&!moved){
   camera.rotateX((.026*Math.sin(seconds*4.15)+.018*Math.cos(seconds*2.7))*RAD);
   camera.rotateY((.038*Math.sin(seconds*3.1)+.022*Math.sin(seconds*4.34))*RAD);
   camera.rotateZ(.082*Math.sin(seconds*2.31)*RAD);
  }
  camera.fov=newFov;camera.updateProjectionMatrix();
  try{return draw()}finally{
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
