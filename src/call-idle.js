import {Quaternion} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {idleClip,idleCupPath,createIdleSchedule,cupAllowed} from './call-idle-catalog.js';
import {idleCupSocket,rocketboxCupSocket} from './call-idle-cup.js';

const ease=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t)};
const joints=/^(?:Hips|Spine[12]?|Neck|Head|(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand(?:(?:Thumb|Index|Middle|Ring|Pinky)[123])?))$/;
const fadeIn=.50,fadeOut=.64;
function disposeCup(cup){
 cup.removeFromParent();
 const geometries=new Set(),materials=new Set();
 cup.traverse(mesh=>{
   if(mesh.isMesh){geometries.add(mesh.geometry);for(const mat of [mesh.material].flat())materials.add(mat)}
 });
 for(const geo of geometries)geo.dispose();
 for(const mat of materials)mat.dispose();
}
async function gltf(path,signal){
 let version=path;
 try{version=JSON.parse(document.getElementById('boot-plan').textContent).idleAnims?.[path]??path}catch{}
 const url=new URL(version,document.baseURI);
 const response=await fetch(url,{signal,priority:'low'});
 if(!response.ok)throw Error('Idle asset unavailable: '+path);
 const bytes=await response.arrayBuffer();
 if(bytes.byteLength>150_000)throw Error('Oversized idle asset: '+path);
 return new GLTFLoader().parseAsync(bytes,new URL('.',url).href);
}
export function prepareIdleClip(armature,animations){
 if(animations.length!==1)throw Error('Expected exactly one idle action');
 const [clip]=animations;
 if(clip.duration<3.999||clip.duration>8.001||!clip.tracks.length)throw Error('Invalid idle duration or tracks');
 const used=new Set();
 const tracks=clip.tracks.map(track=>{
   const name=track.name.replace(/\.quaternion$/,'');
   // The compact release may retain an intermediate joint as an Object3D
   // rather than tagging it as a weighted Bone. It is still on the same rig.
   const bone=armature.getObjectByName(name);
   if(!track.name.endsWith('.quaternion')||!joints.test(name)||!bone?.isObject3D||used.has(name)||
      track.ValueTypeName!=='quaternion'||!track.validate())throw Error('Invalid idle joint '+track.name);
   used.add(name);
   return {bone,track:track.createInterpolant(new Float32Array(4)),saved:new Quaternion()};
 });
 return {duration:clip.duration,tracks};
}

/** Apply only to the draw, after TalkingHead has driven its rig. Restoring
 * the originals keeps its speech, gestures and dynamic bone state intact. */
export function createCallIdle({head,gender,rocketbox=false,material,read=gltf,onPose=null}){
 const armature=head.armature;
 const controller=new AbortController(),cache=new Map();
 const sample=new Quaternion();
 const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 const schedule=createIdleSchedule(rocketbox);
 let cup=null,cupLoad=null,active=null,outgoing=null,fixed=null,desired=null,lastNow,quietStart=null;
 let held=false,serial=0;
 const waitForCup=()=>{
   if(!cupLoad)cupLoad=(async()=>{
     const socket=(rocketbox?rocketboxCupSocket:idleCupSocket)[gender];
     const hand=armature.getObjectByName('RightHand');
     if(!socket||!hand?.isObject3D)throw Error('No authored cup grip');
     const {scene}=await read(idleCupPath,controller.signal);
     if(controller.signal.aborted){disposeCup(scene);throw Error('Idle scene ended')}
     const old=new Map();
     scene.traverse(mesh=>{
       if(!mesh.isMesh)return;
       const original=mesh.material;
       if(!old.has(original))old.set(original,material(original));
       mesh.material=old.get(original);mesh.castShadow=false;mesh.receiveShadow=false;
     });
     for(const original of old.keys())original.dispose();
     scene.position.fromArray(socket.position);
     scene.quaternion.fromArray(socket.quaternion);
     scene.visible=false;
     cup=scene;hand.add(cup);
   })();
   return cupLoad;
 };
 const get=async (id,hair)=>{
   const spec=idleClip(gender,id,hair,rocketbox);
   if(!spec)throw Error('Unknown idle action');
   if(!cache.has(spec.path))cache.set(spec.path,(async()=>{
     const [doc]=await Promise.all([read(spec.path,controller.signal),spec.cup?waitForCup():null]);
     return {...spec,...prepareIdleClip(armature,doc.animations)};
   })());
   return cache.get(spec.path);
 };
 function queue(id,hair){
   const {path}=idleClip(gender,id,hair,rocketbox);
   if(desired===path)return;
   desired=path;const token=++serial;
   void get(id,hair).then(clip=>{
     if(controller.signal.aborted||token!==serial||held||fixed||motion.matches)return;
     if(active?.clip===clip&&active.exit===null)return;
     if(active?.clip.loop&&active.exit===null)outgoing={...active,mixAge:0};
     active={clip,age:0,exit:null};
   }).catch(()=>{
     if(token!==serial)return;
     // Optional art or a disconnected network must never stop the live call.
     if(id!=='breath-shift')queue('breath-shift',hair);
   });
 }
 function step(now,phase,reaction,block,hair,startedAt){
   const dt=lastNow===undefined?0:Math.min(.075,Math.max(0,(now-lastNow)/1000));
   const elapsed=lastNow===undefined?0:Math.max(0,(now-lastNow)/1000);
   lastNow=now;
   if(fixed)return;
   // A pony-to-waves swap must not leave the tighter ear path active.
   if(active&&idleClip(gender,active.clip.id,hair,rocketbox)?.path!==active.clip.path){
     active=null;outgoing=null;desired=null;++serial;
   }
   held=block||phase==='speaking'||motion.matches;
   if(!cupAllowed(now,startedAt)&&(active?.clip.cup||desired?.endsWith('-sip-cup.glb'))){
     active=null;outgoing=null;desired=null;++serial;
   }
   if(outgoing){
     outgoing.age+=dt;
     outgoing.mixAge+=dt*(held?2:1);
     if(outgoing.mixAge>=fadeIn)outgoing=null;
   }
   const action=schedule.pick(now,phase,reaction,held,!active||active.clip.loop,startedAt);
   if(held){
     quietStart=null;
     if(desired!==null){desired=null;++serial;}
     // Don't apply a pose over speech, even on the first frame of an interruption.
     active=null;outgoing=null;
     return;
   }
   quietStart??=now;
   if(active){
     active.age+=active.clip.cup?elapsed*(rocketbox?1:1.55):dt;
     if(!active.clip.loop&&active.age>=active.clip.duration){active=null;desired=null}
   }
   if(action)queue(action,hair);
   else if(!desired&&now-quietStart>=1250)queue('breath-shift',hair);

 }
 function apply(clip,t,weight){
   for(const {bone,track,saved} of clip.tracks){
     saved.copy(bone.quaternion);
     sample.fromArray(track.evaluate(t)).normalize();
     if(clip.additive)sample.multiplyQuaternions(saved,sample);
     bone.quaternion.slerp(sample,weight);
   }
 }
 function restore(clip){
   for(const {bone,saved} of clip.tracks)bone.quaternion.copy(saved);
 }
 function draw(render){
   const item=fixed??active;
   if(!item||motion.matches&&!fixed){onPose?.(null);return render();}
   const {clip,age,exit}=item;
   const t=fixed?Math.max(0,Math.min(clip.duration,age)):clip.loop?age%clip.duration:Math.min(clip.duration,age);
   const weight=fixed?1:ease(age/fadeIn)*(clip.loop?1:ease((clip.duration-t)/fadeOut))*
     (exit!==null?1-ease(exit/.34):1);
   const prior=fixed?null:outgoing;
   if(prior)apply(prior.clip,prior.age%prior.clip.duration,1-ease(prior.mixAge/fadeIn));
   if(weight>0)apply(clip,t,weight);
   if(cup)cup.visible=clip.cup&&weight>.22&&(!rocketbox||(t>=1.05&&t<=4.2));
   try{onPose?.(weight>0?{id:clip.id,time:t,duration:clip.duration,weight,cup:!!cup?.visible}:null);return render()}
   finally{
     if(weight>0)restore(clip);
     if(prior)restore(prior.clip);
     if(cup)cup.visible=false;
   }
 }

 return {
   step,draw,
   resetQuiet(){quietStart=null;schedule.resetQuiet()},
   async seek(id,fraction,hair){
     const clip=await get(id,hair);
     if(controller.signal.aborted)return;
     desired=null;++serial;
     outgoing=null;fixed={clip,age:Math.max(0,Math.min(1,fraction))*clip.duration,exit:null};
     return {id,path:clip.path,duration:clip.duration};
   },
   clear(){fixed=null;active=null;outgoing=null;desired=null;quietStart=null;schedule.resetQuiet();++serial;},
   dispose(){controller.abort();++serial;cache.clear();if(cup)disposeCup(cup);cup=null;fixed=null;active=null;outgoing=null;},
 };
}
