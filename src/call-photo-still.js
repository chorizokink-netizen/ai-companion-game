import {Vector3} from 'three';

export const selfieLooks=Object.freeze([
 {yaw:-.43,lift:.30,roll:-.085,distance:.79,offset:[-.15,-.14],warmth:.065,exposure:1.04},
 {yaw:.49,lift:.24,roll:.065,distance:.72,offset:[.14,-.27],warmth:.029,exposure:1.10,outfit:true},
 {yaw:-.36,lift:.40,roll:.095,distance:.76,offset:[-.19,-.25],warmth:.092,exposure:.98,outfit:true},
 {yaw:.40,lift:.35,roll:-.055,distance:.82,offset:[.12,-.16],warmth:.048,exposure:1.08},
]);
export function selfieLook(previous=-1,random=Math.random){
 const indices=selfieLooks.map((_,i)=>i).filter(i=>i!==previous);
 return indices[Math.min(indices.length-1,Math.max(0,Math.floor(random()*indices.length)))];
}

/** Use the live phone as optical input, but take a distinct photograph. */
export function selfieCamera(liveCamera,eyes,look,offset=new Vector3()){
 const camera=liveCamera.clone();
 const point=eyes.clone().add(offset);
 const forward=liveCamera.position.clone().sub(eyes);forward.y=0;
 if(forward.lengthSq()<.025)forward.set(0,0,1);
 forward.normalize();
 // Limit live look-away states such as a room tour; face remains in frame.
 forward.lerp(new Vector3(0,0,1),.68).normalize();
 forward.applyAxisAngle(new Vector3(0,1,0),look.yaw);
 camera.position.copy(point).addScaledVector(forward,look.distance);
 camera.position.y+=look.lift;
 const target=point.clone().add(new Vector3(0,-.086,0));
 camera.fov=41+Math.abs(look.roll)*28;
 camera.clearViewOffset();
 camera.lookAt(target);
 camera.rotateZ(look.roll);
 camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
 return {camera,target};
}

/** Everything borrowed from the video frame is restored before the next draw. */
export function drawSelfieAvatar(head,view,look,{offset,texture,stage,draw}){
 const {camera}=view;
 const holds=new Map(),swatches=new Map(),root=head.armature;
 const from=root.position.clone();
 const exposure=head.renderer.toneMappingExposure;
 const key=head.lightDirect,fill=head.lightAmbient;
 const keyColor=key.color.clone(),fillColor=fill.color.clone();
 const before=head.scene.background;
 const mapping=before?.isTexture?{repeat:before.repeat.clone(),offset:before.offset.clone()}:null;
 if(mapping){before.repeat.set(1,1);before.offset.set(0,0);before.updateMatrix();}
 root.position.add(offset);root.updateMatrixWorld(true);
 head.renderer.toneMappingExposure=exposure*look.exposure;
 key.color.setRGB(keyColor.r*(1+look.warmth),keyColor.g, keyColor.b*(1-look.warmth*.70));
 fill.color.setRGB(fillColor.r*(1+look.warmth*.7),fillColor.g,fillColor.b*(1-look.warmth*.55));
 head.scene.traverse(mesh=>{
   const material=mesh.material;
   if(texture&&material?.name==='Rocketbox_Cloth'&&material.map&&!swatches.has(material)){
     swatches.set(material,material.map);
     material.map=texture;
   }
   const d=mesh.morphTargetDictionary,a=mesh.morphTargetInfluences;
   if(!d||!a)return;
   const gaze=look.yaw<0;
   const face=[['eyeBlinkLeft',0],['eyeBlinkRight',0],['eyeLookUpLeft',.34],['eyeLookUpRight',.34],
     ['eyeLookDownLeft',0],['eyeLookDownRight',0],['eyeLookInLeft',gaze?.23:0],['eyeLookOutLeft',gaze?0:.23],
     ['eyeLookInRight',gaze?0:.23],['eyeLookOutRight',gaze?.23:0],
     ['mouthSmileLeft',.49],['mouthSmileRight',.45],['cheekSquintLeft',.17],['cheekSquintRight',.15]];
   for(const [name,value] of face){
     const idx=d[name];
     if(idx===undefined)continue;
     if(!holds.has(a))holds.set(a,[]);
     holds.get(a).push([idx,a[idx]]);a[idx]=name.startsWith('eye')?value:Math.max(a[idx],value);
   }
 });
 try{
   const render=()=>{head.renderer.render(head.scene,camera);return draw();};
   return stage?.withStill?stage.withStill(camera,render):render();
 }finally{
   for(const [a,values] of holds)for(const [idx,value] of values)a[idx]=value;
   for(const [material,map] of swatches)material.map=map;
   root.position.copy(from);root.updateMatrixWorld(true);
   key.color.copy(keyColor);fill.color.copy(fillColor);
   head.renderer.toneMappingExposure=exposure;
   if(mapping){before.repeat.copy(mapping.repeat);before.offset.copy(mapping.offset);before.updateMatrix();}
 }
}
function roomCover(ctx,img,w,h,pan){
 const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight)*1.21;
 const wi=img.naturalWidth*scale,hi=img.naturalHeight*scale;
 ctx.drawImage(img,(w-wi)*(.5+pan), (h-hi)*.46,wi,hi);
}
export function stillCanvas(renderer,room,{look,night=false}={}){
 const canvas=document.createElement('canvas'),source=renderer.domElement;
 canvas.width=630;canvas.height=840;
 const ctx=canvas.getContext('2d',{alpha:false}),w=canvas.width,h=canvas.height;
 if(!ctx||!source.width||!source.height)throw Error('Still render unavailable');
 ctx.fillStyle=night?'#302b35':'#635348';ctx.fillRect(0,0,w,h);
 if(room?.complete&&room.naturalWidth)roomCover(ctx,room,w,h,look?.yaw<0?-.24:.24);
 const ratio=w/h,sw=Math.min(source.width,source.height*ratio),sh=Math.min(source.height,source.width/ratio);
 const sy=(source.height-sh)*.47;
 ctx.drawImage(source,(source.width-sw)*.5,sy,sw,sh,0,0,w,h);
 const vignette=ctx.createRadialGradient(w*.52,h*.46,w*.25,w*.51,h*.50,w*.73);
 vignette.addColorStop(0,'rgba(24,16,14,0)');vignette.addColorStop(1,'rgba(24,16,14,.22)');
 ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
 return new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.89));
}
