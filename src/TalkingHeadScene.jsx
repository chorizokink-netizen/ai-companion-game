import {drawSelfieAvatar,selfieCamera,selfieLook,selfieLooks,stillCanvas} from './call-photo-still.js';
import {getEnabledCompanionSex} from '../shared/companions.mjs';
import {callModelPath} from './call-experience.js';
import {tryCallModel} from './startup-model.js';
import {bindRocketboxRenderer,releaseRocketboxRenderer,warmRocketboxTranscoder} from './rocketbox-textures.js';
import {isNightCall} from './night-call.js';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {TalkingHead} from '@met4citizen/talkinghead';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {applyCallMood,callMood,installCallMoods} from './call-moods.js';
import {Color,Euler,MeshLambertMaterial,Quaternion,Vector2,Vector3} from 'three';
import {compactPortraitViewport,createPortraitRender,iphoneFallbackDPR,portraitBudget} from './portrait-render.js';
import {createPortraitLight,lightPortraitMaterial} from './portrait-light.js';
import {createCallWardrobe} from './call-wardrobe.js';
import {createRocketboxWardrobe,fetchSwatch} from './rocketbox-wardrobe-texture.js';
import {rocketboxTopKeys,rocketboxTopTexture} from './rocketbox-wardrobe.js';
import {callBackdrop,callRoomLighting} from './call-backdrop.js';
import {voiceContext} from './ai/speech-level.js';
import {browserMouth,serverMouth,LipsyncUk} from './ai/lipsync-uk.mjs';
import {readStartupAsset} from './startup-assets.js';
import {fallbackPortrait,posterBackdrop,wardrobePortrait} from './call-poster.js';
import {callHairRestInverse,createCallHairStage} from './call-hair.js';
import {createCallIdle} from './call-idle.js';
import {createFaceRhythm,rocketboxRoundedMouth,refineRocketboxRoundVowels} from './call-face-life.js';
import {createCallEmotions,expressionChannels,EXPRESSION_LIMIT,JOY_LIMIT,refineRocketboxSmile} from './call-emotions.js';
import {createCallMocap} from './call-mocap.js';
import {bindHairInertia,createCallLifeRig,REPLY_INHALE_MS} from './call-alive-details.js';
import {refineRocketboxHair} from './rocketbox-hair.js';
import {createRocketboxLightVectors,rocketboxRoomLight,shadeRocketboxPortrait} from './rocketbox-lighting.js';
import {refineRocketboxFaceDetail} from './rocketbox-face-detail.js';
import {applyPhoneOptics,blendPhoneMeter,createPhoneLens,phoneMeter,PHONE_DIAGONAL_FOV} from './call-phone-camera.js';
import {createHandheldCamera,createHandheldStory,handheldRoom} from './call-handheld.js';
import {HANDHELD_ROOM_LAYOUT,loadHandheldRoom,disposeHandheldRoom} from './call-handheld-room.js';
import {createHandheldPose} from './call-handheld-pose.js';
import {createHandheldRoomStage} from './call-handheld-render.js';
import './talking-head.css';

const shapes=['PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U'];
const defaults={cameraView:'head',cameraRotateEnable:false,modelFPS:90,modelAntialias:false,modelAlpha:true,modelEnvironment:false,lightAmbientIntensity:1.40,lightDirectIntensity:1.82,lightDirectColor:0xfff8f2,lightDirectPhi:.82,lightDirectTheta:.28,
 avatarMood:'neutral',avatarIdleEyeContact:1,avatarSpeakingEyeContact:1,
 avatarIdleHeadMove:.22,avatarSpeakingHeadMove:.33,lipsyncLang:'uk',lipsyncModules:[]};
const narrow={cameraDistance:.38,cameraX:0,cameraY:.84};
const wristAngles=[0,-.17,.16,-.15,.12,0];
const listeningPoses=[[-.025,-.044],[.011,.052],[-.018,-.028],[.018,.034]];
const listeningIntervals=[2600,3400,2900,3700];
const depthAxis=new Vector3(0,0,1);

// Fit the raised hand to the portrait rather than changing the camera for it.
// Keep TalkingHead's wrist/finger pose; solve the two arm bones once on load.
function fitWave(head,eyeCenter,pose){
 const shoulder=head.armature.getObjectByName('RightShoulder');
 const arm=head.armature.getObjectByName('RightArm');
 const elbow=head.armature.getObjectByName('RightForeArm');
 const hand=head.armature.getObjectByName('RightHand');
 if(!shoulder||!arm||!elbow||!hand)return pose;
 const bones=[shoulder,arm,elbow,hand];
 const saved=bones.map(bone=>bone.quaternion.clone());
 try{
   for(const bone of bones){
     const {x,y,z}=pose[bone.name+'.rotation'];
     bone.rotation.set(x,y,z);
   }
   const wrist=hand.getWorldQuaternion(new Quaternion());
   const root=arm.getWorldPosition(new Vector3());
   const mid=elbow.getWorldPosition(new Vector3());
   const end=hand.getWorldPosition(new Vector3());
   const side=Math.sign(root.x-eyeCenter.x)||1;
   const goal=eyeCenter.clone().add(new Vector3(-side*.013,-.111,.060));
   const a=root.distanceTo(mid),b=mid.distanceTo(end);
   const v=goal.sub(root),distance=Math.min(a+b-.001,Math.max(Math.abs(a-b)+.001,v.length()));
   v.normalize();
   const pole=new Vector3(side*.72,-1,.16);
   pole.addScaledVector(v,-pole.dot(v)).normalize();
   const along=(a*a+distance*distance-b*b)/(2*distance);
   const bent=root.clone().addScaledVector(v,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
   goal.copy(root).addScaledVector(v,distance);
   const aim=(bone,child,target)=>{
     const from=bone.getWorldPosition(new Vector3());
     const current=child.getWorldPosition(new Vector3()).sub(from).normalize();
     const wanted=target.clone().sub(from).normalize();
     const rotation=new Quaternion().setFromUnitVectors(current,wanted).multiply(bone.getWorldQuaternion(new Quaternion()));
     bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion()).invert().multiply(rotation));
   };
   aim(arm,elbow,bent);aim(elbow,hand,goal);
   hand.quaternion.copy(hand.parent.getWorldQuaternion(new Quaternion()).invert().multiply(wrist));
   const fitted={...pose};
   for(const bone of [arm,elbow,hand]){
     const {x,y,z}=new Euler().setFromQuaternion(bone.quaternion);
     fitted[bone.name+'.rotation']={x,y,z};
   }
   return fitted;
 }finally{bones.forEach((bone,i)=>bone.quaternion.copy(saved[i]))}
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// TalkingHead's realtime morph channel is exact and already supports priority
// and blend limits. These clocks interpolate their own cues; a second 24 ms
// render-dependent smoothing pass can erase the mouth movement on slow frames.
function setClockMouth(head,name,value){
 const morph=head.mtAvatar['viseme_'+name];
 if(morph){morph.realtime=value;morph.needsUpdate=true}
}
const rbMouthChannels=['jawOpen','mouthFunnel','mouthPucker'];
function setMouthChannel(head,name,value){
 const morph=head.mtAvatar[name];
 if(morph&&morph.realtime!==value){morph.realtime=value;morph.needsUpdate=true;}
}
function clearClockMouth(head,rocketbox){
 for(const name of shapes)setClockMouth(head,name,rocketbox?0:null);
 if(rocketbox)for(const name of rbMouthChannels)setMouthChannel(head,name,0);
}

function shoulderLift(head){
 const pose={};
 for(const side of ['Left','Right']){
   const shoulder=head.armature.getObjectByName(side+'Shoulder');
   if(!shoulder)continue;
   const rotation=shoulder.getWorldQuaternion(new Quaternion());
   rotation.premultiply(new Quaternion().setFromAxisAngle(depthAxis,side==='Left'?.22:-.22));
   rotation.premultiply(shoulder.parent.getWorldQuaternion(new Quaternion()).invert());
   const {x,y,z}=new Euler().setFromQuaternion(rotation);
   pose[side+'Shoulder.rotation']={x,y,z};
 }
 return pose;
}
function sceneBridge(head,node,pronunciation,rocketbox,onListeningNod,details){
 const rhythm=rocketbox?createFaceRhythm():null;
 const emotions=rocketbox?createCallEmotions():null;
 let audioEmotion=null,humanMood=null;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const lens=new Vector3(),eyeFrom=new Vector3(),eyeTo=new Vector3(),eyeWorld=new Quaternion();
 const clampEyes=x=>Math.max(-.72,Math.min(.72,x));
 const lastFace={};
 let life=null,lastQuestion,lastSpokenQuestion;
 const realtime=(name,value)=>{
   const m=head.mtAvatar[name];
   if(m&&m.realtime!==value){m.realtime=value;m.needsUpdate=true;}
 };
 const aim=(name,value)=>{
   if(Math.abs((lastFace[name]??99)-value)>.012){
     lastFace[name]=value;head.setFixedValue(name,value);
   }
 };
 function faceTick(now){
   if(!rhythm)return;
   if(lastPhase==='speaking'&&lastQuestion!=null&&lastSpokenQuestion!==lastQuestion){
     lastSpokenQuestion=lastQuestion;rhythm.question(now);
   }
   if(lastPhase==='listening'&&speechAt!==null&&!acknowledged&&now-speechAt>750&&now-lastNod>3900){
     acknowledged=true;lastNod=now;onListeningNod?.(now,humanMood==='sad');
   }
   if(audioEmotion&&now>=audioEmotion.at){
     const {text,mood,style,duration}=audioEmotion;
     audioEmotion=null;emotions.speak(text,mood,style,now,duration);
   }
   const expression=emotions.sample(now,reduce.matches);
   life={...rhythm.sample(now,reduce.matches,lastPhase==='listening'&&speechAt===null),expression};
   const left=head.objectLeftEye,right=head.objectRightEye;
   if(left?.isObject3D&&right?.isObject3D&&head.camera){
     left.getWorldPosition(eyeFrom).lerp(right.getWorldPosition(eyeTo),.5);
     (details?left.parent:left).getWorldQuaternion(eyeWorld).invert();
     head.camera.getWorldPosition(lens).sub(eyeFrom).applyQuaternion(eyeWorld);
     const natural=1-expression.gaze;
     const horizontal=clampEyes(2.15*Math.atan2(lens.x,Math.max(.15,lens.z))+life.yaw*natural+expression.yaw);
     const vertical=clampEyes(1.7*Math.atan2(-lens.y,Math.hypot(lens.x,lens.z))+life.pitch*natural+expression.pitch);
     aim('eyesRotateY',horizontal);
     aim('eyesRotateX',vertical);
   }
   for(const name of ['eyeBlinkLeft','eyeBlinkRight'])realtime(name,.035+.94*life.blink);
   const brow=lastPhase==='speaking'&&lastQuestion!=null?life.brow:0;
   const question={browInnerUp:.25,browOuterUpLeft:.17,browOuterUpRight:.13};
   const mouthBusy=pronunciation.current!=null||lastPhase==='speaking';
   const joyful=expression.kind==='joy';
   for(const name of expressionChannels){
     let weight=expression.morphs[name]??0;
     if(name.startsWith('brow'))weight=Math.max(weight,brow*(question[name]??0));
     if(name.startsWith('mouthSmile'))weight=Math.max(weight*(mouthBusy?(joyful?.98:.79):1),life.smile*(mouthBusy?.30:.40));
     if(name.startsWith('cheekSquint'))weight=Math.max(weight,life.smile*.14);
     if(name.startsWith('eyeWide')||name.startsWith('eyeSquint'))weight*=1-life.blink;
     realtime(name,Math.min(joyful||name.startsWith('mouthSmile')||name.startsWith('cheekSquint')||name.startsWith('eyeSquint')?JOY_LIMIT:EXPRESSION_LIMIT,weight));
   }

 }
 let current=null,serial=0,lastMood,lastPhase,played=null,gestureUntil=0;
 let beats=[],poseIndex=0,poseAt=Infinity,tiltX=null;
 let speechAt=null,acknowledged=false,lastNod=-Infinity,nodUntil=0,glanceUntil=0,glanceStart=0,glancing=false,glanceSide=1,glanceFrom=0;
 const focus=ms=>{if(!rhythm&&!glancing)head.lookAtCamera(ms)};
 const gaze=value=>head.setFixedValue('eyesRotateY',value);
 const clearGlance=()=>{
   if(glancing){glancing=false;gaze(null);focus(480);head.makeEyeContact(1000)}
   glanceStart=0;glanceUntil=0;
 };
 const moveListening=now=>{
   const [x,z]=listeningPoses[poseIndex%listeningPoses.length];
   tiltX=x;poseAt=now+listeningIntervals[poseIndex++%listeningIntervals.length];
   if(!nodUntil)head.setFixedValue('headRotateX',x);
   head.setFixedValue('headRotateZ',z);
 };
 const stopGesture=()=>{
   for(const timer of beats)clearTimeout(timer);
   beats=[];
   if(played!==null)head.stopGesture(190);
 };
 function gesture(kind,id){
   if(rocketbox||!kind||played===id)return;
   stopGesture();played=id;
   gestureUntil=performance.now()+(kind==='wave'?1900:kind==='shrug'?1350:750);
   node.dataset.headGesture=kind;
   if(kind==='wave'){
     head.playGesture('tykho-wave-0',0,false,150);
     [1,2,3,2,3].forEach((beat,index)=>beats.push(setTimeout(()=>head.playGesture('tykho-wave-'+beat,0,false,120),230*(index+1))));
     beats.push(setTimeout(()=>head.stopGesture(210),1490));
   }else if(kind==='shrug'){
     head.playGesture('tykho-shrug',.94,false,240);
   }
   else if(kind==='nod')head.playGesture('tykho-nod',.31,false,160);
 }
 const stop=()=>{
   ++serial;current=null;pronunciation.current=null;head.onCallAudioStart=null;head.callAudioLeadMs=0;stopGesture();
   clearClockMouth(head,rocketbox);
   audioEmotion=null;emotions?.clear(performance.now());details?.cancel();
   head.stopSpeaking();
 };
 const audio=(text,lang,opts)=>{
   const ctx=head.audioCtx;
   if(!ctx||!opts.wave||opts.signal?.aborted)return false;
   const id=++serial;
   current={id};
   (async()=>{
     try{
       if(ctx.state!=='running')await Promise.race([ctx.resume(),sleep(425)]);
       if(id!==serial)return;
       if(ctx.state!=='running')throw Error('gestural audio permission required');
       const buffer=await ctx.decodeAudioData(opts.wave.slice(0));
       if(id!==serial||opts.signal?.aborted)return;
       // Keep the installed voice and Web Audio path untouched. Sample
       // the phonemes from the actual buffer's scheduled playback clock.
       let started=performance.now(),seen=false;
       head.onCallAudioStart=(scheduled,at)=>{
         if(scheduled!==buffer||id!==serial||opts.signal?.aborted)return;
         seen=true;head.onCallAudioStart=null;
         const trace=import.meta.env.MODE==='review'?{duration:buffer.duration,rate:buffer.sampleRate,start:at,max:0,samples:0}:null;
         if(trace)node.__callAudioClock=trace;
         const clock=()=>{
           const elapsed=Math.max(0,ctx.currentTime-at);
           if(trace){trace.max=Math.max(trace.max,elapsed);trace.samples++;}
           return elapsed;
         };
         const mouth=serverMouth(opts.talkingHead,opts.visemeCues,clock,buffer.duration*1000,text,lang,buffer);
         pronunciation.current={time:()=>mouth.time?.(),sample:now=>ctx.currentTime<at
           ?{from:'sil',to:'sil',mix:1}:mouth.sample(now)};
         started=performance.now();
         if(rocketbox&&!opts.filler)audioEmotion={text,mood:opts.faceMood,at:started+Math.max(0,at-ctx.currentTime)*1000,duration:buffer.duration*1000};
         opts.onStart?.();
         opts.onAudioClock?.(clock,buffer.duration*1000);
       };
       head.callAudioLeadMs=opts.filler?0:prepareReply(REPLY_INHALE_MS);
       head.speakAudio({audio:buffer,words:[]},{isRaw:true,lipsyncLang:'uk'});
       while(id===serial&&(head.isSpeaking||head.isAudioPlaying||performance.now()-started<120)){
         if(performance.now()-started>buffer.duration*1000+1250){head.stopSpeaking();break;}
         await sleep(45);
       }
       if(id===serial){
         current=null;head.onCallAudioStart=null;pronunciation.current=null;clearClockMouth(head,rocketbox);
         if(!seen)throw Error('Call audio did not start');
         opts.onEnd?.();
       }
     }catch(error){if(id===serial){current=null;head.onCallAudioStart=null;pronunciation.current=null;clearClockMouth(head,rocketbox);if(opts.onError)opts.onError(error);else opts.onEnd?.()}}
   })();
   return true;
 };
 const prepareReply=ms=>{
   if(!details||reduce.matches||document.hidden)return 0;
   const now=performance.now();details.prepare(now,now+ms);return ms;
 };
 return {
   audio,stop,focus,faceTick,prepareReply,gestureMotion:()=>life,
   think:()=>emotions?.think(performance.now()),
   humanWords(reaction){
     if(!rocketbox||lastPhase!=='listening')return;
     if(reaction?.mood==='sad')humanMood='sad';
     if(humanMood==='sad'&&reaction?.mood!=='sad')return;
     emotions.listen(reaction,performance.now());
   },
   resetFace:()=>rhythm?.reset(),
   greet:()=>rhythm?.warm('greeting',performance.now()),
   farewell:()=>rhythm?.warm('farewell',performance.now()),
   gestureActive:now=>now<gestureUntil,
   speechActive:()=>Boolean(current||pronunciation.current),
   silentGreeting(text,lang){
     const clock=browserMouth(text,lang);
     // No sound begins before a gesture. Pace this visual-only greeting by
     // drawable frames so shader compilation can't skip the whole utterance.
     let elapsed=0,previous;
     clock.start(0);
     pronunciation.current={sample(now){
       if(previous!==undefined)elapsed+=Math.min(50,Math.max(0,now-previous));
       previous=now;
       if(elapsed>=1850){pronunciation.current=null;clearClockMouth(head,rocketbox);return {from:'sil',to:'sil',mix:1}}
       return clock.sample(elapsed);
     }};
     focus(1400);
   },
   expression:()=>({glancing,poseIndex,glanceFrom}),
   humanActivity(active,now=performance.now()){
     if(active){if(speechAt===null){speechAt=now;humanMood=null;acknowledged=false;}return}
     if(speechAt===null)return;
     const duration=now-speechAt;speechAt=null;
     if(lastPhase!=='listening'||duration<280||acknowledged||now-lastNod<(rocketbox?3900:1800))return;
     lastNod=now;
     if(rocketbox){onListeningNod?.(now,humanMood==='sad');return;}
     nodUntil=now+280;
     head.setFixedValue('headRotateX',(tiltX??0)+.068);
   },
   tick(now){
     if(rocketbox)return;
     if(poseAt<=now)moveListening(now);
     if(nodUntil&&now>=nodUntil){nodUntil=0;head.setFixedValue('headRotateX',tiltX)}
     if(glanceStart&&now>=glanceStart){
       glanceStart=0;glancing=true;
       const aim=(head.getValue('eyeLookOutLeft')??0)-(head.getValue('eyeLookInLeft')??0);
       const direction=Math.abs(aim)>.27?-Math.sign(aim):glanceSide;
       glanceFrom=aim;gaze(aim+.54*direction);glanceSide*=-1;
     }
     if(glanceUntil&&now>=glanceUntil)clearGlance();
   },
   browserStart(text,lang,at=performance.now(),mood,allow=true){
     const clock=browserMouth(text,lang);clock.start(at);pronunciation.current=clock;focus(1000);
     if(rocketbox&&allow)audioEmotion={text,mood,at,duration:0};
   },
   serverStart(item){
     pronunciation.current=serverMouth(item.track,item.cues,item.clock,item.durationMs,item.text,item.lang,item.buffer);focus(1000);
     if(rocketbox&&!item.filler)audioEmotion={text:item.text,mood:item.faceMood,style:item.style,
       at:performance.now()+(item.startsIn??0),duration:item.durationMs};
   },
   capturePhoto(key,signal){return head.captureCallStill?.(key,signal)},
   browserBoundary(index){pronunciation.current?.boundary?.(index,performance.now())},
   browserEnd(){details?.cancel();pronunciation.current=null;clearClockMouth(head,rocketbox);head.resetLips()},
   setState(phase,reaction,greetingActive){
     const mood=phase==='thinking'?'thinking':callMood(rocketbox&&reaction?.opening?'neutral':reaction?.mood);
     if(rhythm)lastQuestion=reaction?.question?reaction.id:null;
     if(mood!==lastMood||phase!==lastPhase){
       const now=performance.now();
       focus(750);
       if(!rocketbox)applyCallMood(head,phase,mood);
       if(phase==='listening'){
         if(!rocketbox&&lastPhase!=='listening'){poseIndex=0;moveListening(now)}
       }else{
         poseAt=Infinity;tiltX=null;
         if(!nodUntil)head.setFixedValue('headRotateX',null);
         head.setFixedValue('headRotateZ',!rocketbox&&mood==='thinking'?-.069:null);
         if(lastPhase==='listening')speechAt=null;
       }
       if(mood==='thinking'&&lastMood!=='thinking'){
         glanceStart=now+120;glanceUntil=now+900;
       }else if(mood!=='thinking'&&lastMood==='thinking')clearGlance();
       lastMood=mood;lastPhase=phase;
       node.dataset.headPhase=phase;
       node.dataset.headMood=mood;
     }
     if(!rocketbox&&!greetingActive&&reaction?.gesture)gesture(reaction.gesture,reaction.id);
     else delete node.dataset.headGesture;
   }
 };
}

function backdropPath(path){
 try{return new URL(JSON.parse(document.getElementById('boot-plan').textContent).callBackdrops?.[path]??path,document.baseURI).href}
 catch{return new URL(path,document.baseURI).href}
}

// Start parsing while React loads or the incoming call rings.
const startupParses=new Map();
async function parseCallModel(url,reload=false){
 const model=readStartupAsset(url,{reload});
 const textures=/-rb\.glb(?:\?|$)/u.test(url)?warmRocketboxTranscoder():null;
 const bytes=await model;
 performance.mark('tykho:avatar-bytes-ready');
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
 if(textures)loader.setKTX2Loader(await textures);
 const gltf=await loader.parseAsync(bytes,new URL('.',new URL(url,document.baseURI)).href);
 performance.mark('tykho:avatar-parse-ready');
 return gltf;
}
export function warmCallAvatar(sex,rocketbox=false){
 const url=callModelPath(sex,rocketbox);
 if(startupParses.has(url))return;
 const pending=tryCallModel(()=>parseCallModel(url),()=>parseCallModel(url,true));
 startupParses.set(url,pending);
 void pending.catch(()=>{});
}
function disposeUnusedAvatar(gltf){
 const resources=new Set();
 gltf.scene.traverse(mesh=>{
   if(mesh.geometry)resources.add(mesh.geometry);
   if(mesh.skeleton)resources.add(mesh.skeleton);
   for(const material of [mesh.material].flat().filter(Boolean)){
     resources.add(material);
     for(const value of Object.values(material))if(value?.isTexture)resources.add(value);
   }
 });
 for(const resource of resources)resource.dispose();
}
function callAsset(sex,rocketbox=false){
 const url=callModelPath(sex,rocketbox);
 warmCallAvatar(sex,rocketbox);
 const load=startupParses.get(url);
 startupParses.delete(url);
 return load;
}

async function loadCallHair(path,signal){
 let file=path;
 try{file=JSON.parse(document.getElementById('boot-plan').textContent).callHair?.[path]??path}catch{}
 const url=new URL(file,document.baseURI);
 const response=await fetch(url,{signal,priority:'low'});
 if(!response.ok)throw Error('Hairstyle download failed');
 return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await response.arrayBuffer(),new URL('.',url).href);
}

export default function TalkingHeadScene({avatar,call,t=(s)=>s,hairstyle=null,onHairStatus,room='default',roomHour,onRoomStatus,rocketbox=false,fallbackBudget=false}){
 const mount=useRef(null),bridge=useRef(null),latest=useRef(call);latest.current=call;
 const selection=useRef(null);selection.current={hairstyle,onHairStatus};
 const roomImage=useRef(null),applyRoomLight=useRef(null);
 const browserSpeech=useRef(null),wardrobe=useRef(null);
 const hairRig=useRef(null),hairStage=useRef(null);
 const [hairId,setHairId]=useState(null);
 const visibleHair=useRef(null);visibleHair.current=hairId;
 const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 const [renderRetry,setRenderRetry]=useState(0);
 const [shownTop,setShownTop]=useState('tee');
 const gender=getEnabledCompanionSex(avatar?.gender);
 const [fallbackHour]=useState(()=>new Date().getHours());
 const hour=roomHour??fallbackHour,night=isNightCall(hour);
 const [roomDiagnostics]=useState(()=>import.meta.env.MODE==='review'&&window.__portraitProfileSettings?.hideRoom===true);
 const [shownRoom,setShownRoom]=useState(room);
 const backdrop=callBackdrop(gender,hour,shownRoom);
 const requested=callBackdrop(gender,hour,room);
 const pendingRoom=requested.id!==backdrop.id;
 const want=useRef(requested.id);want.current=requested.id;
 const roomLight={...callRoomLighting(backdrop.id,__CALL_BACKGROUND_LIGHTING__,night),daylight:backdrop.variant==='day'?1:0};
 const latestRoomLight=useRef(roomLight);latestRoomLight.current=roomLight;
 const liveBackdrop=useRef(backdrop);liveBackdrop.current=backdrop;
 useLayoutEffect(()=>applyRoomLight.current?.(latestRoomLight.current),[backdrop.id,night]);
 const poster=useRef(null);
 if(!ready||failed)poster.current=wardrobePortrait(avatar,call?.top,hairstyle?.id,hour,shownRoom);
 useEffect(()=>{
   let active=true,head,fxaa,closet,idle,mocap,details,handheldPose,modelPending,model,rbRenderer,initialWardrobeReady=false;
   const reportHair=result=>{
     if(active){setHairId(result.id);selection.current.onHairStatus?.(result)}
   };
   const backdropReady=roomImage.current?.decode?.().catch(()=>{});
   const node=mount.current;
   let rendered=0,lastShape,lastCue,firstDraw=false,lastPose=0,lastDrawPose=-1;
   let metricStart,metricFrames=0,metricCpu=0,normalLayers=0,hairMeshes=0;
   let still=null;
   const morphCpu=[];
   const settings=import.meta.env.MODE==='review'?(window.__portraitProfileSettings??{}):{};
   const animateDetails=rocketbox&&settings.aliveDetails!==false;
   const handheld=rocketbox&&settings.handheld!==false&&settings.phoneCamera!==false&&!settings.roomProbe&&!roomDiagnostics;
   let story=handheld?createHandheldStory():null;
   let roomGroup=null,roomRequest=null,roomSince=0,roomToken=0,roomAbort,roomStage;
   const roomLayout=HANDHELD_ROOM_LAYOUT[gender];
   function clearRoom(){
     roomStage?.clear();
     if(roomGroup){roomGroup.removeFromParent();disposeHandheldRoom(roomGroup);roomGroup=null}
     delete node.parentElement?.dataset.callHandheld;
   }
   function syncHandheldRoom(){
     const wanted=liveBackdrop.current;
     if(!handheld||!roomLayout||roomRequest===wanted.id)return;
     roomRequest=wanted.id;
     const token=++roomToken;
     roomAbort?.abort();
     clearRoom();
     story=createHandheldStory();
     if(wanted.room!==handheldRoom(gender))return;
     // Keep the accepted poster/first animation frame on the critical path.
     // A failed 3D download leaves the existing pre-rendered room intact.
     roomAbort=new AbortController();
     void loadHandheldRoom(gender,wanted.variant,{signal:roomAbort.signal}).then(group=>{
       if(!active||roomToken!==token){disposeHandheldRoom(group);return;}
       roomStage.attach(group,wanted.variant);
       roomGroup=group;roomSince=performance.now();
       node.parentElement.dataset.callHandheld='true';
       performance.mark('tykho:handheld-room-ready',{detail:{gender,variant:wanted.variant}});
     }).catch(()=>{});
   }
   const hairInertia={value:new Vector2()};
   const compactScene=rocketbox&&compactPortraitViewport(node.clientWidth,node.clientHeight);
   const budget=portraitBudget({compact:compactScene});
   // Paint once through the poster fade at CSS resolution; restore the
   // normal adaptive sharpness budget from the next rendered frame.
   let firstFrameDirect=rocketbox&&settings.ratio===undefined&&!settings.holdFirstFrame;
   const capFallback=fallbackBudget&&rocketbox&&settings.ratio===undefined&&/\biPhone\b/i.test(navigator.userAgent);
   const ratioFor=(ratio,width,height)=>capFallback?iphoneFallbackDPR(ratio,width,height):ratio;
   const backingRatio=ratioFor(firstFrameDirect?1:settings.ratio??budget.ratio,node.clientWidth,node.clientHeight);
   const viewport=new Vector2();
   const visibility=()=>{bridge.current?.resetFace();idle?.resetQuiet();details?.reset();story?.reset();budget.reset();metricStart=undefined;metricFrames=metricCpu=0;};
   document.addEventListener('visibilitychange',visibility);
   async function load(){
     let exhaustedModel=false;
     try{
       const url=callModelPath(gender,rocketbox),usesRocketbox=rocketbox;
       // WebGL setup and GLB parsing can overlap. Wrap rejection now so an
       // early device failure cannot leave an unhandled parsing rejection.
       modelPending=callAsset(gender,rocketbox).then(gltf=>({gltf}),error=>({error}));
       const audioCtx=voiceContext();
       if(!audioCtx)throw Error('Web Audio unavailable');
       head=new TalkingHead(node,{...defaults,...narrow,...roomLight.lighting,audioCtx,modelRoot:'Armature',
         modelPixelRatio:backingRatio/(window.devicePixelRatio||1),
         update(){
           lastPose++;
           if(firstDraw)bridge.current?.faceTick(performance.now());
           const clock=browserSpeech.current;
           if(!clock){if(lastShape&&usesRocketbox)clearClockMouth(head,true);lastShape=null;lastCue=null;return;}
           const {from,to,mix}=clock.sample(performance.now());
           if(import.meta.env.MODE==='review')lastCue={from,to,mix,audioMs:clock.time?.()};
           if(browserSpeech.current!==clock){lastShape=null;return;}
           const key=from+' '+to+' '+Math.round(mix*20);
           if(key!==lastShape){lastShape=key;
             for(const name of shapes){
               const strength=usesRocketbox?(name==='PP'?.96:name==='FF'?.92:name==='O'?.72:name==='U'?.97:.74):.62;
               setClockMouth(head,name,(name===from?(1-mix)*strength:0)+(name===to?mix*strength:0));
             }
             if(usesRocketbox)for(const [name,value] of Object.entries(rocketboxRoundedMouth(from,to,mix)))
               setMouthChannel(head,name,value);
           }
         }});
       if(usesRocketbox){rbRenderer=head.renderer;bindRocketboxRenderer(rbRenderer);}
       const phone=usesRocketbox&&settings.phoneCamera!==false;
       const lensAspect={value:1};
       const phoneLens=phone?createPhoneLens(head.camera):null;
       const meter={exposure:1,warmth:0};
       const keyBase=new Color(),fillBase=new Color();
       let meterAt, meterRoom;
       const vertexLights=createPortraitLight(head.lightAmbient,head.lightDirect,roomLight.rim);
       const rocketboxLights=usesRocketbox?createRocketboxLightVectors(vertexLights):null;
       const faceDaylight={value:roomLight.daylight};
       applyRoomLight.current=profile=>{
         const {lighting,exposure,rim,daylight}=usesRocketbox?rocketboxRoomLight(profile):profile;
         meterRoom={exposure,rim,daylight,sourceX:Math.sin(lighting.lightDirectTheta)};
         faceDaylight.value=daylight;
         head.setLighting(lighting);
         head.renderer.toneMappingExposure=exposure;
         vertexLights.update(rim);rocketboxLights?.updatePortraitFill();
         keyBase.copy(head.lightDirect.color);fillBase.copy(head.lightAmbient.color);
       };
       applyRoomLight.current(latestRoomLight.current);
       head.lipsync.uk=new LipsyncUk();
       installCallMoods(head,usesRocketbox);
       // Upstream's eye callbacks rely on these state slots even on rigs that
       // use bones (rather than shapes) to aim the eyes.
       for(const key of [...head.mtRandomized,'eyeBlinkLeft','eyeBlinkRight','browDownLeft','browDownRight','eyesLookDown','eyesLookUp','eyesClosed',
         'eyeLookInLeft','eyeLookOutLeft','eyeLookInRight','eyeLookOutRight','browInnerUp'])
         if(!head.mtCustoms.includes(key))head.mtCustoms.push(key);
       head.camera.fov=17;head.camera.updateProjectionMatrix();
       const {gltf,error}=await modelPending;
       // The fallback GLB has finished transcoding all KTX2 maps. Keep the
       // loaded textures, not both Basis WASM workers, while the call renders.
       if(fallbackBudget)releaseRocketboxRenderer(rbRenderer,modelPending);
       if(!active){if(gltf)disposeUnusedAvatar(gltf);return;}
       model=gltf;
       if(error){exhaustedModel=true;throw error;}
       const restInverse=callHairRestInverse(gltf.scene);
       const makePortraitMaterial=(original,clip=false)=>{
         const material=new MeshLambertMaterial({name:original.name,map:original.map,color:original.color,
           alphaMap:original.alphaMap,alphaTest:clip?Math.max(.36,original.alphaTest):original.alphaTest,
           transparent:clip?false:original.transparent,opacity:original.opacity,side:original.side,
           forceSinglePass:true,depthWrite:clip?true:original.depthWrite,vertexColors:original.vertexColors});
         return settings.vertexLight===false?material:lightPortraitMaterial(material,vertexLights);
       };
       await head.showAvatar({url,gltf,body:gender==='male'?'M':'F',avatarMood:'neutral',lipsyncLang:'uk'},null,({scene})=>{
         if(usesRocketbox){
           // The export retains 67 placeholder targets on the body and hair
           // because its primitives share a source mesh. They are all
           // zero or <0.25 µm import noise. Do not skin/mix those targets on
           // every frame; keep the full facial rig.
           scene.traverse(mesh=>{
             const original=mesh.material;
             if(mesh.isMesh){
               refineRocketboxRoundVowels(mesh,gender);
               refineRocketboxSmile(mesh,gender);
               refineRocketboxFaceDetail(mesh,{gender,keyDirection:vertexLights.keyDir,keyColor:vertexLights.key,daylight:faceDaylight});
               refineRocketboxHair(mesh,gender);
               shadeRocketboxPortrait(mesh.material,rocketboxLights);
               if(animateDetails)bindHairInertia(mesh,hairInertia,gender==='male');
               if(phone)applyPhoneOptics(mesh.material,lensAspect);
               if(original?.name==='Rocketbox_Cloth'&&original.map){
                 original.map.anisotropy=Math.min(4,head.renderer.capabilities.getMaxAnisotropy());
                 original.map.needsUpdate=true;
               }
             }
             if(!mesh.isMesh||!/^Rocketbox_(?:Body|Cloth|Hair)$/.test(original?.name))return;
             const layers=Object.values(mesh.geometry.morphAttributes).flat();
             if(layers.length&&layers.every(target=>target.array.every(v=>Math.abs(v)<.000001))){
               mesh.geometry.morphAttributes={};
               mesh.morphTargetInfluences=undefined;mesh.morphTargetDictionary=undefined;
             }
           });
           return;
         }
         // The portrait uses diffuse lighting only. Skip per-fragment PBR,
         // derivatives, and reflection lookups on the call textures.
         const materials=new Map();
         scene.traverse(mesh=>{
           const orig=mesh.material;
           if(!mesh.isMesh||!orig?.isMeshStandardMaterial)return;
           normalLayers+=mesh.geometry.morphAttributes.normal?.length??0;
           if(settings.morphNormals!==true)delete mesh.geometry.morphAttributes.normal;
           const hair=orig.transparent&&/hair|fringe|locks|tips|franja|bob/i.test(orig.name+' '+mesh.name);
           if(hair){hairMeshes++;if(settings.hideHair)mesh.visible=false;}
           const clip=hair&&settings.hairBlend!==true;
           if(!materials.has(orig))materials.set(orig,makePortraitMaterial(orig,clip));
           mesh.material=materials.get(orig);
         });
         for(const material of materials.keys())material.dispose();
       });
       if(!active){head.dispose();return}
       hairRig.current={
         head:head.objectHead,armature:head.armature,inverseRest:restInverse,
         portraitMaterial:orig=>{
           const clip=orig.transparent;
           const material=new MeshLambertMaterial({name:orig.name,map:orig.map,color:orig.color,alphaMap:orig.alphaMap,
             alphaTest:clip?Math.max(.36,orig.alphaTest):orig.alphaTest,transparent:false,
             opacity:orig.opacity,side:orig.side,forceSinglePass:true,depthWrite:true,vertexColors:orig.vertexColors});
           return settings.vertexLight===false?material:lightPortraitMaterial(material,vertexLights);
         }
       };
       performance.mark('tykho:avatar-model-ready');
       if(settings.morphPositions===false)
         head.armature.traverse(mesh=>{if(mesh.isMesh)delete mesh.geometry.morphAttributes.position});
       if(settings.sync){
         const update=head.updateMorphTargets.bind(head);
         head.updateMorphTargets=(...args)=>{
           const began=performance.now();const value=update(...args);
           if(morphCpu.length<420)morphCpu.push(performance.now()-began);
           return value;
         };
       }
       head.scene.background=null;
       head.renderer.setClearAlpha(0);
       applyRoomLight.current(latestRoomLight.current);
       head.renderer.shadowMap.enabled=false;
       if(handheld)roomStage=createHandheldRoomStage(head.renderer,head.scene,{compact:compactScene});
       const renderHead=head.render.bind(head);
       const draw=()=>{roomStage?.useBand(head.camera);renderHead();};
       fxaa=createPortraitRender(head.renderer,head.camera,{split:settings.split!==false,aa:settings.aa!==false,profile:settings.sync===true,directAtMinimum:usesRocketbox});
       const eyeCenter=head.objectLeftEye.getWorldPosition(new Vector3())
         .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
       const orbitPivot=eyeCenter.clone(),liveEye=new Vector3(),rightEye=new Vector3(),phoneEye=new Vector3(),phoneEyeRight=new Vector3();
       handheldPose=handheld?createHandheldPose(head.armature,gender):null;
       let handheldLens,handheldLocomotion=false;
       void handheldPose?.ready.then(available=>{handheldLocomotion=available;});
       const armatureOrigin=head.armature.position.clone(),roomKeyDirection=new Vector3();

       const probeHandheld=import.meta.env.MODE==='review'&&settings.handheldProbe;
       let windowLight=0,swipeAt=-Infinity,gestureYaw=0,gesturePitch=0,gestureZoom=1;
       const headView={...narrow,cameraX:-(eyeCenter.x+.025)/(Math.tan(head.camera.fov*Math.PI/360)*(2+narrow.cameraDistance))};
       const raisedHand=head.armature.getObjectByName('RightHand');
       const raisedElbow=head.armature.getObjectByName('RightForeArm');
       const palm=head.armature.getObjectByName('RightHandMiddle1');
       const handPos=raisedHand?.position.clone(),elbowPos=raisedElbow?.position.clone();
       const idleReview=import.meta.env.MODE==='review'&&settings.idleProbe===true;
       let idleReviewDrawn=false,idleReviewAt=0;
       const idlePresentation=idleReview&&settings.idlePresentation===true;
       const idlePoint=new Vector3();
       const reviewPose=idleReview?(frame)=>{
         if(!frame){delete node.dataset.idleAction;return;}
         node.dataset.idleAction=frame.id;
         const anchors=['RightHand','RightHandMiddle3','RightHandThumb3','RightForeArm'];
         const screen=Object.fromEntries(anchors.map(name=>{
           const position=head.armature.getObjectByName(name)?.getWorldPosition(idlePoint).project(head.camera);
           return [name,position&&[(position.x+1)*.5,(1-position.y)*.5]];
         }));
         node.__idleFrame={...frame,screen};
       }:null;
       const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
       if(animateDetails)details=createCallLifeRig(head.armature,[head.objectLeftEye,head.objectRightEye],hairInertia,gender==='male');
       const chest=animateDetails?head.armature.getObjectByName('Spine1'):null;
       const lifeProbe=import.meta.env.MODE==='review'&&settings.aliveProbe?s=>{head.renderer.domElement.__callAlive={...s,chestDepth:chest?.scale.z,at:performance.now()};}:null;
       if(usesRocketbox)mocap=createCallMocap({armature:head.armature,gender,
         reduced:()=>reduceMotion.matches,
         onPose:import.meta.env.MODE==='review'?pose=>{node.__callMocap=pose;}:null});
       else idle=createCallIdle({head,gender,material:makePortraitMaterial,onPose:reviewPose});
       if(idleReview&&idle)node.__seekIdle=async(id,fraction=.5)=>{
         delete node.dataset.idleFrozen;
         if(idlePresentation&&settings.idleSettle)applyCallMood(head,'idle',id==='soft-laugh'?'happy':'neutral');
         const result=await idle.seek(id,fraction,visibleHair.current);
         idleReviewAt=performance.now();
         idleReviewDrawn=false;
         return result;
       };

       // The dedicated motion review needs bone projections; the FPS probe does not.
       const motionReview=import.meta.env.MODE==='review'&&window.__callMotionReview===true;
       const shoulders=motionReview?['LeftArm','RightArm'].map(name=>head.armature.getObjectByName(name)):null;
       const probePoint=new Vector3();
       let blinkCount=0,wasBlinking=false;
       let smiled=false,waved=false,waveOn=!usesRocketbox&&!idlePresentation&&!night,waveAge=0,waveLast=0,waveBeat=-1,lastOrbit=0,lastGaze=0,gazeYaw=Infinity,gazePitch=Infinity;
       const radians=Math.PI/180;
       let previousSelfie=-1;
       async function capturePhoto(key,signal){
         if(key!=='selfie'||!active||signal?.aborted)return null;
         const lookId=selfieLook(previousSelfie),look=selfieLooks[lookId];
         let texture=null;
         if(usesRocketbox&&look.outfit){
           const other=rocketboxTopKeys(gender,night).filter(k=>k!==latest.current?.top&&k!=='tee');
           const path=other.length&&rocketboxTopTexture(gender,other[Math.floor(Math.random()*other.length)]);
           if(path){
             const deadline=AbortSignal.timeout(850);
             const scope=signal?AbortSignal.any([signal,deadline]):deadline;
             texture=await fetchSwatch(path,scope,document.baseURI).catch(()=>null);
           }
         }
         return new Promise(resolve=>{
           if(!active||signal?.aborted||still){texture?.dispose();resolve(null);return;}
           let done=false;
           const finish=blob=>{
             if(done)return;done=true;
             signal?.removeEventListener('abort',cancel);clearTimeout(timeout);
             texture?.dispose();if(blob&&!signal?.aborted)previousSelfie=lookId;
             resolve(signal?.aborted?null:blob);
           };
           const cancel=()=>{
             if(still?.finish===finish)still=null;
             finish(null);
           };
           const timeout=setTimeout(cancel,3300);
           still={look,finish,texture,cancel};
           signal?.addEventListener('abort',cancel,{once:true});
         });
       }
       function renderPhoto(job){
         try{
           const eyes=head.objectLeftEye.getWorldPosition(new Vector3()).lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
           const offset=new Vector3(job.look.offset[0],0,job.look.offset[1]);
           const view=selfieCamera(head.camera,eyes,job.look,offset);
           const draw=()=>stillCanvas(head.renderer,roomImage.current,{look:job.look,night});
           void drawSelfieAvatar(head,view,job.look,{offset,texture:job.texture,stage:roomStage,draw}).then(job.finish,()=>job.finish(null));
         }catch{job.finish(null)}
       }
       head.captureCallStill=capturePhoto;
       head.render=()=>{
         if(!active||!head.renderer||document.hidden||idleReviewDrawn||!initialWardrobeReady||(firstDraw&&(settings.holdFirstFrame||lastDrawPose===lastPose)))return;
         lastDrawPose=lastPose;
         const now=performance.now();
         if(waveOn&&firstDraw){
           // Shader compilation and tab stalls must not skip the greeting.
           waveAge+=waveLast?Math.min(50,now-waveLast):0;
           const beat=Math.min(wristAngles.length-1,Math.floor(waveAge/230));
           if(beat!==waveBeat){waveBeat=beat;head.playGesture('tykho-wave-'+beat,0,false,beat===0?145:105)}
           if(waveAge>=1700){
             waveOn=false;head.stopGesture(220);latest.current?.onWaveComplete?.();
           }
         }
         waveLast=now;
         bridge.current?.tick(now);
         const orbit=latest.current?.orbit?.current;
         const view=orbit?.tick(lastOrbit?now-lastOrbit:16);
         lastOrbit=now;
         if(orbit?.engaged&&view){
           // Rotate in true 3D around the established face framing target.
           head.cameraClock=1000;
           const base=head.controlsEnd;
           const radius=head.cameraEnd.distanceTo(base)*view.zoom;
           const y=view.yaw*radians, p=view.pitch*radians;
           head.controls.target.copy(base);
           if(usesRocketbox){
             // The tight crop must follow head translation as the live
             // character turns to look at the viewer during the swipe.
             head.objectLeftEye.getWorldPosition(liveEye)
               .lerp(head.objectRightEye.getWorldPosition(rightEye),.5);
             orbitPivot.lerp(liveEye,.55);
             head.controls.target.x=orbitPivot.x;
             head.controls.target.z=orbitPivot.z;
           }else{
             head.controls.target.x=eyeCenter.x;
             head.controls.target.z=eyeCenter.z-.08;
           }
           head.camera.position.copy(head.controls.target);
           head.camera.position.x+=radius*Math.cos(p)*Math.sin(y);
           head.camera.position.y+=radius*Math.sin(p);
           head.camera.position.z+=radius*Math.cos(p)*Math.cos(y);
           head.camera.lookAt(head.controls.target);
           if(now-lastGaze>115&&(Math.abs(view.yaw-gazeYaw)>1||Math.abs(view.pitch-gazePitch)>1)){bridge.current?.focus(200);lastGaze=now;gazeYaw=view.yaw;gazePitch=view.pitch}
         }
         // Changing the backing size clears WebGL. Always do it before the draw.
         const leaveFirstFrame=firstDraw&&firstFrameDirect;
         if(leaveFirstFrame)firstFrameDirect=false;
         const changeTier=firstDraw&&settings.fixed!==true&&budget.frame(now);
         if(firstDraw&&(leaveFirstFrame||changeTier||capFallback)){
           head.renderer.getSize(viewport);
           const ratio=ratioFor(budget.ratio,viewport.x,viewport.y);
           if(ratio!==head.renderer.getPixelRatio())head.renderer.setPixelRatio(ratio);
         }
         const beforeRender=performance.now();
         const callState=latest.current,phase=callState?.phase;
         const greeting=waveOn||callState?.greeting||callState?.farewell;
         const voiced=phase==='speaking'||head.isSpeaking||head.isAudioPlaying;
         const speaking=voiced||bridge.current?.speechActive()||callState?.speechPending?.(now);
         const allowMocap=firstDraw&&!callState?.farewell;
         // Human input also suppresses legacy idle accents, but must never
         // move the avatar into the *companion* talking/hand gesture phase.
         const actualPhase=voiced?'speaking':phase;
         const seconds=now*.001;
         if(firstDraw)syncHandheldRoom();
         const spatial=Boolean(roomGroup);
         if(spatial&&view&&(Math.abs(view.yaw-gestureYaw)>.4||Math.abs(view.pitch-gesturePitch)>.3||Math.abs(view.zoom-gestureZoom)>.007)){
           swipeAt=now;gestureYaw=view.yaw;gesturePitch=view.pitch;gestureZoom=view.zoom;
         }
         const phoneState=spatial&&handheldLens&&story?story.tick(now,{
           speaking:Boolean(speaking),spatial,locomotion:handheldLocomotion,reduced:reduceMotion.matches,swiping:now-swipeAt<2200,
           holdFrame:compactScene,
           override:import.meta.env.MODE==='review'?settings.handheldScenario:undefined,
           at:import.meta.env.MODE==='review'?settings.handheldAt:undefined,
         },roomLayout):null;
         if(phone){
           lensAspect.value=head.camera.aspect;
           if(meterAt===undefined||now-meterAt>=135){
             const survey=phoneMeter({daylight:meterRoom.daylight,night,movement:(view?.yaw??0)+38*(phoneState?.show??0),sourceX:meterRoom.sourceX,seconds});
             const walkLight=roomLayout?.[meterRoom.daylight?'dayLight':'eveningLight'];
             if(phoneState&&walkLight){
               const distance=Math.hypot(walkLight[0]-phoneState.x,walkLight[2]-phoneState.z);
               windowLight=Math.min(.65,Math.max(0,(meterRoom.daylight?2.05:1.30)-distance)*.74);
               survey.exposure+=windowLight*(meterRoom.daylight?.10:.042);
               survey.warmth+=windowLight*(meterRoom.daylight?-.034:.052);
             }else windowLight=0;
             blendPhoneMeter(meter,survey,meterAt===undefined?135:now-meterAt);
             meterAt=now;
             head.renderer.toneMappingExposure=meterRoom.exposure*meter.exposure;
             const w=meter.warmth, key=head.lightDirect.color, fill=head.lightAmbient.color;
             key.setRGB(keyBase.r*(1+w),keyBase.g*(1-w*.23),keyBase.b*(1-w));
             fill.setRGB(fillBase.r*(1+w*.70),fillBase.g,fillBase.b*(1-w*.70));
             vertexLights.update(meterRoom.rim);
             if(phoneState&&walkLight&&windowLight>.0001){
               roomKeyDirection.set(walkLight[0]-phoneState.x,walkLight[1]-eyeCenter.y-phoneState.y,walkLight[2]-phoneState.z).normalize();
               vertexLights.keyDir.lerp(roomKeyDirection,windowLight*.47).normalize();
             }
             rocketboxLights?.updatePortraitFill();
           }
         }
         const frameEye=()=>head.objectLeftEye.getWorldPosition(phoneEye).lerp(head.objectRightEye.getWorldPosition(phoneEyeRight),.5);
         const renderScene=reframe=>{reframe?.();return fxaa.draw(draw,head.scene);};
         const throughLens=drawFrame=>{
           if(!phoneState){
             if(!phone)return drawFrame();
             return phoneLens(head.controls.target,seconds,orbit?.engaged,reduceMotion.matches,
               follow=>drawFrame(()=>follow(frameEye())),frameEye());
           }
           const rig=head.armature;
           const reveal=Math.min(1,(now-roomSince)/620);
           // Render offsets are temporary. TalkingHead's gaze targets, bind
           // poses and animation clocks never accumulate world displacement.
           rig.position.set(armatureOrigin.x+phoneState.x,armatureOrigin.y+phoneState.y,armatureOrigin.z+phoneState.z);
           try{
             return handheldLens(phoneState,{seconds,view:orbit?.engaged?view:null,spatial,reduced:reduceMotion.matches,warmStart:reveal,
               probe:probeHandheld?frame=>{ head.renderer.domElement.__callHandheld={...frame,stage:phoneState.stage,scenario:phoneState.scenario,elapsed:phoneState.elapsed,
                 roomReady:spatial,speaking:Boolean(speaking),side:phoneState.side,driftScale:phoneState.driftScale,windowLight}; }:null,
             },follow=>handheldPose(phoneState,head.camera,()=>{
               follow(frameEye());
               // The face-life pose applies transient head turns after the
               // locomotion pose. Reframe the *final* eyes at draw time; do
               // not adjust that rig, its gaze, expressions or skin.
               return drawFrame(()=>{
                 follow(frameEye());
                 roomStage.sample(head.camera,now,now-swipeAt<2200||phoneState.stage!=='held');
               });
             }));
           }finally{rig.position.copy(armatureOrigin);}
         };
         const drawScene=()=>throughLens(renderScene);
         let drew;
         const drawWithPhoto=reframe=>{
           reframe?.();
           if(firstDraw&&still){const pending=still;still=null;renderPhoto(pending);}
           return renderScene();
         };
         const defaultPhotoFrame=()=>firstDraw&&still?throughLens(drawWithPhoto):drawScene();
         if(mocap){
           mocap.step(now,actualPhase,allowMocap);
           const afterMocap=details&&firstDraw?()=>throughLens(reframe=>details.draw(now,actualPhase,orbit?.engaged?view:null,head.camera,bridge.current?.gestureMotion(),reduceMotion.matches,()=>drawWithPhoto(reframe),lifeProbe)):defaultPhotoFrame;
           drew=mocap.draw(now,afterMocap,allowMocap);
         }else{
           // Legacy portraits retain their quieter idle path, but no mug.
           idle?.step(now,phase,callState?.reaction,!firstDraw||greeting||speaking||
             phase==='speaking'||phase==='thinking'||bridge.current?.gestureActive(now),visibleHair.current,undefined);
           drew=idle?idle.draw(defaultPhotoFrame):defaultPhotoFrame();
         }
         if(!drew)return;
         if(idlePresentation&&idle){
           const action=node.dataset.idleAction;
           const blinking=(head.getValue('eyeBlinkLeft')??0)>.16||(head.getValue('eyeBlinkRight')??0)>.16;
           idleReviewDrawn=!action||!settings.idleSettle||(!blinking&&now-idleReviewAt>=320)||now-idleReviewAt>=1700;
           if(action&&idleReviewDrawn)node.dataset.idleFrozen=action;
         }
         const canvas=head.renderer.domElement;
         const renderMs=performance.now()-beforeRender;
         canvas.__callRenderedFrames=++rendered;
         if(metricStart===undefined){metricStart=now;}
         else{metricFrames++;metricCpu+=renderMs;}
         if(!canvas.__callRenderMetrics||now-metricStart>=500){
           canvas.__callRenderMetrics={
             fps:now>metricStart?1000*metricFrames/(now-metricStart):null,
             dpr:head.renderer.getPixelRatio(),renderMs:metricFrames?metricCpu/metricFrames:renderMs
           };
           metricStart=now;metricFrames=metricCpu=0;
         }else if(canvas.__callRenderMetrics.dpr!==head.renderer.getPixelRatio()){
           canvas.__callRenderMetrics={...canvas.__callRenderMetrics,dpr:head.renderer.getPixelRatio()};
         }
         if(usesRocketbox&&!smiled&&bridge.current?.gestureMotion()?.warm==='greeting'&&
           (head.getValue('mouthSmileLeft')??0)>.16){
           smiled=true;performance.mark('tykho:greeting-smile-visible');
         }
         if(waveOn&&!waved&&raisedHand&&raisedElbow){
           raisedHand.getWorldPosition(handPos);raisedElbow.getWorldPosition(elbowPos);
           const rise=handPos.y-elbowPos.y;
           handPos.project(head.camera);
           if(import.meta.env.MODE==='review'){
             const handTrace=canvas.__callHandTrace??=[];
             if(handTrace.length<120)handTrace.push([rise,handPos.x,handPos.y]);
           }
           const visible=palm?.getWorldPosition(probePoint).project(head.camera)??handPos;
           if(rise>.025&&Math.abs(visible.x)<.96&&visible.y>-.43&&visible.y<.88){
             waved=true;performance.mark('tykho:wave-hand-visible');
           }
         }
         if(import.meta.env.MODE==='review'){
           if(idleReview)canvas.__callIdleGuard={now,phase,greeting:Boolean(greeting),
             speaking:Boolean(speaking||phase==='speaking'),cup:node.dataset.idleAction==='sip-cup'&&node.__idleFrame?.cup===true,
             age:node.dataset.idleAction==='sip-cup'?node.__idleFrame?.time:null};
           let viseme=shapes[0],open=0;
           for(const name of shapes){const strength=head.getValue('viseme_'+name)??0;if(strength>open){viseme=name;open=strength}}
           canvas.__callMouthProbe={rigReady:true,source:open>.08?'viseme':'idle',viseme,open,cue:lastCue};
           canvas.__callOrbit=view&&{...view};
           canvas.__callPhoneCamera=phone?{diagonalFov:PHONE_DIAGONAL_FOV,exposure:meter.exposure,warmth:meter.warmth}:null;
           canvas.__callFXAA=fxaa.size;canvas.__portraitBands=fxaa.bands;
           if(usesRocketbox)canvas.__callFaceLife={...bridge.current?.gestureMotion(),motion:node.__callMocap,
             lip:Object.fromEntries(shapes.map(k=>[k,head.getValue('viseme_'+k)??0])),
             smileLeft:head.getValue('mouthSmileLeft')??0,brow:head.getValue('browInnerUp')??0,
             brows:['browInnerUp','browOuterUpLeft','browOuterUpRight'].map(k=>head.getValue(k)??0),
             mouthRefinement:Object.fromEntries(rbMouthChannels.map(k=>[k,head.getValue(k)??0]))};
           canvas.__callBlink=Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0);
           if(settings.sync)canvas.__portraitReadProfile=()=>({
             ...fxaa.profile,normalLayers,hairMeshes,shadowEnabled:head.renderer.shadowMap.enabled,
             morphCpuMedian:morphCpu.length?morphCpu.slice().sort((a,b)=>a-b)[Math.floor(morphCpu.length/2)]:null,
             gpu:head.renderer.getContext().getParameter(head.renderer.getContext().RENDERER),
           });
           canvas.__callHeadFramed=!waveOn&&head.cameraClock>=1000;
           const expression={browInnerUp:head.getValue('browInnerUp')??0,view:head.viewName};
           if(motionReview){
             const hand=raisedHand?.getWorldPosition(handPos).project(head.camera);
             const isBlinking=(head.getValue('eyeBlinkLeft')??0)>.55;
             if(isBlinking&&!wasBlinking)blinkCount++;
             wasBlinking=isBlinking;
             Object.assign(expression,{
               radius:head.camera.position.distanceTo(head.controls.target),hand:hand&&[hand.x,hand.y],
               headX:head.getValue('headRotateX')??0,headZ:head.getValue('headRotateZ')??0,
               blinkCount,gazeOverride:head.getFixedValue('eyesRotateY'),...bridge.current?.expression(),
               shoulders:shoulders?.map(bone=>bone?.getWorldPosition(probePoint).project(head.camera).y),
               gaze:(head.getValue('eyeLookOutLeft')??0)-(head.getValue('eyeLookInLeft')??0)});
           }
           canvas.__callExpression=expression;
           if(usesRocketbox)window.__callEmotionReviewFrame?.(head,canvas,node,now);
         }
         if(!firstDraw){
           firstDraw=true;
           performance.mark('tykho:avatar-first-frame');
           if(!usesRocketbox)performance.mark('tykho:wave-first-frame');
           if(import.meta.env.MODE==='review'&&settings.roomProbe){
             // The matching close-up must keep the actual first-frame pose,
             // rather than advancing to a blink while the screenshot saves.
             if(settings.holdFirstFrame)head.stop();
             canvas.__roomProbe=()=>{
               const light=latestRoomLight.current;
               return {exposure:head.renderer.toneMappingExposure,rim:light.rim,
                 fill:{color:'#'+head.lightAmbient.color.getHexString(),intensity:head.lightAmbient.intensity},
                 front:{color:'#'+head.lightDirect.color.getHexString(),intensity:head.lightDirect.intensity,
                   direction:head.lightDirect.position.clone().normalize().toArray()}};
             };
             canvas.__roomClose=()=>{
               const camera=head.camera;
               const focus=head.objectLeftEye.getWorldPosition(new Vector3())
                 .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
               focus.y-=.042;
               camera.position.lerp(focus,.30);camera.lookAt(focus);camera.updateMatrixWorld(true);
               fxaa.draw(()=>head.renderer.render(head.scene,camera),head.scene);
             };
           }
           setReady(true);
           if(usesRocketbox)bridge.current?.greet();
           if(!idlePresentation)latest.current?.onGreetingDraw?.();
         }
       };
       const api=sceneBridge(head,node,browserSpeech,usesRocketbox,(now,slow)=>mocap?.nod(now,slow),details);bridge.current=api;
       head.cameraClock=null;
       head.setView('head',headView);
       if(handheld){
         handheldLens=createHandheldCamera(head.camera,eyeCenter,head.controlsEnd,head.cameraEnd.distanceTo(head.controlsEnd));
         api.showRoom=onPoint=>{
           if(!roomGroup||reduceMotion.matches||!story?.show(()=>{
             performance.mark('tykho:handheld-room-tour-pointing',{detail:{gender}});
             queueMicrotask(onPoint);
           }))return false;
           performance.mark('tykho:handheld-room-tour-requested',{detail:{gender}});
           return true;
         };
         api.cancelRoomTour=()=>story?.cancelTour();
       }
       latest.current?.onHead?.(api);
       // Use the built-in raised-hand pose and a small two-beat wrist wave.
       // Fixed values keep the palm inside a narrow portrait crop on reload.
       if(!usesRocketbox){
       const baseWave=Object.fromEntries(Object.entries(head.gestureTemplates.handup).map(([key,fields])=>[
         key.replace(/^Left/,'Right'),Object.fromEntries(Object.entries(fields).map(([axis,value])=>[
           axis,(Array.isArray(value)?(value[0]+value[1])/2:value)*(axis==='x'?1:-1),
         ])),
       ]));
       const pose=fitWave(head,eyeCenter,baseWave);
       for(const [index,angle] of wristAngles.entries())
         head.gestureTemplates['tykho-wave-'+index]={...pose,'RightHand.rotation':{...pose['RightHand.rotation'],z:pose['RightHand.rotation'].z+angle}};
       head.gestureTemplates['tykho-shrug']={...shoulderLift(head),'Head.rotation':{x:.014,y:0,z:-.038}};
       head.gestureTemplates['tykho-nod']={'Head.rotation':{x:.22,y:0,z:0}};
       }
       const outfitEvents={armature:head.armature,gender,
         onChange:key=>{if(active){setShownTop(key);latest.current?.onTopChange?.(key)}},
         onError:key=>{if(active)latest.current?.onTopError?.(key)}};
       closet=usesRocketbox?createRocketboxWardrobe({...outfitEvents,renderer:head.renderer}):
         createCallWardrobe({...outfitEvents,portraitMaterial:makePortraitMaterial});
       wardrobe.current=closet;
       api.setState(latest.current?.phase,latest.current?.reaction,waveOn);
       api.focus(1700);
       // Keep the poster up until the first draw has the saved clothes,
       // hair and room. A failed optional garment still lets the call open.
       let initialTop,initialHair;
       do{
         initialTop=latest.current?.top;
         initialHair=selection.current.hairstyle;
         if(initialHair&&!hairStage.current)
           hairStage.current=createCallHairStage({...hairRig.current,load:loadCallHair});
         await Promise.all([closet?.select(initialTop),hairStage.current?.set(initialHair,reportHair),backdropReady]);
       }while(active&&(initialTop!==latest.current?.top||initialHair!==selection.current.hairstyle));
       initialWardrobeReady=active;
     }catch(error){
       if(!active)return;
       if(!exhaustedModel&&renderRetry===0){setRenderRetry(1);return;}
       console.warn('TalkingHead avatar failed:',String(error));
       setFailed(true);
     }
   }
   void load();
   return()=>{
     active=false;bridge.current?.stop();
     still?.cancel();
     latest.current?.onHead?.(null);bridge.current=null;
     document.removeEventListener('visibilitychange',visibility);
     closet?.dispose();wardrobe.current=null;
     hairStage.current?.dispose();hairStage.current=null;hairRig.current=null;
     idle?.dispose();mocap?.dispose();handheldPose?.dispose?.();roomAbort?.abort();clearRoom();roomStage?.dispose();
     fxaa?.dispose();applyRoomLight.current=null;
     releaseRocketboxRenderer(rbRenderer,modelPending);
     if(model)disposeUnusedAvatar(model);
     try{head?.dispose()}catch{}
     if(head)performance.mark('tykho:3d-disposed');
   };
 },[gender,rocketbox,renderRetry,fallbackBudget]);
 useEffect(()=>{if(ready)void wardrobe.current?.select(call?.top)},[call?.top,ready]);
 useEffect(()=>{bridge.current?.setState(call?.phase,call?.reaction,call?.greeting)},[call?.phase,call?.reaction,call?.greeting]);
 useEffect(()=>{
   if(!ready||!hairRig.current||(!hairstyle&&!hairStage.current))return;
   hairStage.current??=createCallHairStage({...hairRig.current,load:loadCallHair});
   void hairStage.current.set(hairstyle,result=>{
     setHairId(result.id);onHairStatus?.(result);
   });
 },[hairstyle,onHairStatus,ready]);
 return <div className="companion-canvas talking-head" data-call-hair={hairId??'default'} data-call-top={shownTop} style={{backgroundColor:roomLight.fallback}} data-call-backdrop={backdrop.id} data-room-variant={backdrop.variant} data-call-scene="true" data-avatar-variant={rocketbox?'rb':'standard'} data-avatar-ready={ready?'true':'false'} data-scene-ready={ready?'true':'false'} aria-label={t('Тривимірний персонаж')}>
   {!roomDiagnostics&&[backdrop,...(pendingRoom?[requested]:[])].map(item=>{
     const incoming=item.id!==backdrop.id;
     return <img key={item.id} ref={incoming?undefined:roomImage} className="talking-head-room"
       data-room-staged={incoming?'true':undefined} style={incoming?{visibility:'hidden'}:undefined}
       alt="" aria-hidden="true" src={backdropPath(item.regular)}
       srcSet={backdropPath(item.regular)+' 390w, '+backdropPath(item.large)+' 1170w'}
       sizes="max(100vw, 46.21dvh)" decoding="async" fetchPriority="low"
       onLoad={incoming?async({currentTarget:img})=>{
         try{await img.decode()}catch{if(img.isConnected&&want.current===item.id)onRoomStatus?.(shownRoom,false);return}
         if(img.isConnected&&want.current===item.id){
           setShownRoom(item.room);onRoomStatus?.(item.room,true);
         }
       }:undefined}
       onError={({currentTarget:img})=>{
         if(img.hasAttribute('srcset')&&img.currentSrc!==img.src){img.removeAttribute('srcset');return}
         if(incoming){if(want.current===item.id)onRoomStatus?.(shownRoom,false);}
         else img.style.visibility='hidden';
       }}/>;
   })}
   {rocketbox&&!(import.meta.env.MODE==='review'&&window.__portraitProfileSettings?.phoneCamera===false)&&
     <div className="call-phone-sensor" data-dark={night?'night':backdrop.variant==='day'?'day':'evening'} aria-hidden="true"/>}
   <div className="talking-head-canvas" ref={mount}/>
   <img className="scene-startup-portrait call-portrait call-portrait-fade" data-poster-visible={!ready||failed} src={poster.current} {...posterBackdrop(poster.current,avatar,hour,shownRoom)} onError={({currentTarget})=>fallbackPortrait(currentTarget,avatar)} alt=""/>
 </div>;
}
