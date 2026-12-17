import {Vector3} from 'three';
import {createPhoneLens} from './call-phone-camera.js';

/** The still is drawn synchronously in the call renderer's frame, not read
 * from a discarded WebGL backbuffer. This accepts the handheld rig's
 * optical pose (camera/focus) without modifying its camera or animation. */
export function selfieCamera(liveCamera,liveFocus,handheld,alternate=false,liveLensApplied=false){
 const author=handheld?.camera??liveCamera;
 const target=(handheld?.focus??liveFocus).clone();
 const camera=author.clone();
 if(!handheld?.camera){
   const side=new Vector3(1,0,0).applyQuaternion(camera.quaternion);
   const up=new Vector3(0,1,0).applyQuaternion(camera.quaternion);
   camera.position.addScaledVector(side,alternate?-.105:.115).addScaledVector(up,.047);
   target.addScaledVector(up,-.067);
   camera.lookAt(target);camera.rotateZ(alternate?-.055:.052);
 }
 camera.updateMatrixWorld(true);
 return {camera,target,useLens:!(handheld?.lensApplied??liveLensApplied)};
}
export function drawSelfieAvatar(head,view,now){
 const {camera,target,useLens}=view;
 const holds=new Map();
 const background=head.scene.background;
 const mapping=background?.isTexture?{repeat:background.repeat.clone(),offset:background.offset.clone()}:null;
 if(mapping){background.repeat.set(1,1);background.offset.set(0,0);background.updateMatrix();}
 head.scene.traverse(mesh=>{
   const d=mesh.morphTargetDictionary,a=mesh.morphTargetInfluences;
   if(!d||!a)return;
   for(const [name,value] of [['eyeBlinkLeft',0],['eyeBlinkRight',0],['mouthSmileLeft',.27],['mouthSmileRight',.24]]){
     const idx=d[name];
     if(idx===undefined)continue;
     if(!holds.has(a))holds.set(a,[]);
     holds.get(a).push([idx,a[idx]]);a[idx]=name.startsWith('eye')?0:Math.max(a[idx],value);
   }
 });
 try{
   const draw=()=>head.renderer.render(head.scene,camera);
   if(useLens)createPhoneLens(camera)(target,now/1000,false,true,draw);else draw();
 }finally{
   for(const [a,values] of holds)for(const [idx,value] of values)a[idx]=value;
   if(mapping){background.repeat.copy(mapping.repeat);background.offset.copy(mapping.offset);background.updateMatrix();}
 }
}
function roomCover(ctx,img,w,h,pan){
 const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight)*1.13;
 const wi=img.naturalWidth*scale,hi=img.naturalHeight*scale;
 ctx.drawImage(img,(w-wi)*(.5+pan), (h-hi)*.49,wi,hi);
}
export function stillCanvas(renderer,room,{selfie=false,alternate=false,night=false}={}){
 const canvas=document.createElement('canvas'),source=renderer.domElement;
 canvas.width=630;canvas.height=840;
 const ctx=canvas.getContext('2d',{alpha:false}),w=canvas.width,h=canvas.height;
 if(!ctx||!source.width||!source.height)throw Error('Still render unavailable');
 ctx.fillStyle=night?'#302b35':'#635348';ctx.fillRect(0,0,w,h);
 if(selfie&&room?.complete&&room.naturalWidth)roomCover(ctx,room,w,h,alternate?-.24:.24);
 if(selfie){
   ctx.fillStyle=night?'rgba(75,53,49,.16)':'rgba(234,177,128,.08)';ctx.fillRect(0,0,w,h);
 }
 const ratio=w/h,sw=Math.min(source.width,source.height*ratio),sh=Math.min(source.height,source.width/ratio);
 const sy=(source.height-sh)*(selfie?.40:.53);
 ctx.drawImage(source,(source.width-sw)*.5,sy,sw,sh,0,0,w,h);
 const vignette=ctx.createRadialGradient(w*.52,h*.46,w*.25,w*.51,h*.50,h*.65);
 vignette.addColorStop(0,'rgba(24,16,14,0)');vignette.addColorStop(1,'rgba(24,16,14,.32)');
 ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
 return new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.89));
}
