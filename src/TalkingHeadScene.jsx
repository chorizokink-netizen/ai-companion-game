import React,{useEffect,useRef,useState} from 'react';
import {TalkingHead} from '@met4citizen/talkinghead';
import {applyCallMood,callMood,installCallMoods} from './call-moods.js';
import {MeshLambertMaterial,Vector3} from 'three';
import {createPortraitRender,FOCUS,portraitBudget} from './portrait-render.js';
import {lightPortraitMaterial} from './portrait-light.js';
import {voiceContext} from './ai/speech-level.js';
import {browserMouth,serverMouth,serverTiming,LipsyncUk} from './ai/lipsync-uk.mjs';
import {readStartupAsset} from './startup-assets.js';
import {portraitSource} from './startup-portrait.js';
import './talking-head.css';

const shapes=['PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U'];
const defaults={cameraView:'head',cameraRotateEnable:false,modelFPS:90,modelAntialias:false,modelAlpha:true,modelEnvironment:false,lightAmbientIntensity:1.40,lightDirectIntensity:1.82,lightDirectColor:0xfff8f2,lightDirectPhi:.82,lightDirectTheta:.28,
 avatarMood:'neutral',avatarIdleEyeContact:.91,avatarSpeakingEyeContact:.94,
 avatarIdleHeadMove:.22,avatarSpeakingHeadMove:.33,lipsyncLang:'uk',lipsyncModules:[]};
const narrow={cameraDistance:.33,cameraX:0,cameraY:.84};
const greeting={cameraDistance:.86,cameraX:-.27,cameraY:.55};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// TalkingHead's realtime morph channel is exact and already supports priority
// and blend limits. These clocks interpolate their own cues; a second 24 ms
// render-dependent smoothing pass can erase the mouth movement on slow frames.
function setClockMouth(head,name,value){
 const morph=head.mtAvatar['viseme_'+name];
 if(morph){morph.realtime=value;morph.needsUpdate=true}
}
const clearClockMouth=head=>{for(const name of shapes)setClockMouth(head,name,null)};

function sceneBridge(head,node,pronunciation,frameGesture){
 let current=null,serial=0,lastMood,lastPhase,played=null;
 let beats=[],framed=false;
 const restoreView=()=>{if(framed){framed=false;frameGesture(null)}};
 const stopGesture=()=>{
   for(const timer of beats)clearTimeout(timer);
   beats=[];
   if(played!==null)head.stopGesture(190);
   restoreView();
 };
 function gesture(kind,id){
   if(!kind||played===id)return;
   stopGesture();played=id;
   node.dataset.headGesture=kind;
   if(kind==='wave'||kind==='shrug')framed=frameGesture(kind);
   if(kind==='wave'){
     head.playGesture('tykho-wave-0',0,false,150);
     [1,2,3,2,3].forEach((beat,index)=>beats.push(setTimeout(()=>head.playGesture('tykho-wave-'+beat,0,false,120),230*(index+1))));
     beats.push(setTimeout(()=>{head.stopGesture(210);restoreView()},1490));
   }else if(kind==='shrug'){
     head.playGesture('shrug',1.0,false,205);
     beats.push(setTimeout(restoreView,1050));
   }
   else if(kind==='nod')head.playGesture('tykho-nod',.31,false,160);
 }
 const stop=()=>{
   ++serial;current=null;pronunciation.current=null;stopGesture();
   clearClockMouth(head);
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
       const tracks=serverTiming(opts.talkingHead,opts.visemeCues,buffer.duration*1000,text,lang);
       head.speakAudio({audio:buffer,words:[],...tracks},{isRaw:true,lipsyncLang:'uk'});
       opts.onStart?.();
       const started=performance.now();
       while(id===serial&&(head.isSpeaking||head.isAudioPlaying||performance.now()-started<120)){
         if(performance.now()-started>buffer.duration*1000+1250){head.stopSpeaking();break;}
         await sleep(45);
       }
       if(id===serial){current=null;opts.onEnd?.()}
     }catch(error){if(id===serial){current=null;if(opts.onError)opts.onError(error);else opts.onEnd?.()}}
   })();
   return true;
 };
 return {
   audio,stop,
   silentGreeting(text,lang){
     const clock=browserMouth(text,lang);
     // No sound begins before a gesture. Pace this visual-only greeting by
     // drawable frames so shader compilation can't skip the whole utterance.
     let elapsed=0,previous;
     clock.start(0);
     pronunciation.current={sample(now){
       if(previous!==undefined)elapsed+=Math.min(50,Math.max(0,now-previous));
       previous=now;
       if(elapsed>=1850){pronunciation.current=null;clearClockMouth(head);return {from:'sil',to:'sil',mix:1}}
       return clock.sample(elapsed);
     }};
     head.lookAtCamera(1400);
   },
   browserStart(text,lang,at=performance.now()){const clock=browserMouth(text,lang);clock.start(at);pronunciation.current=clock;head.lookAtCamera(1400)},
   serverStart(item){pronunciation.current=serverMouth(item.track,item.cues,item.clock,item.durationMs,item.text,item.lang);head.lookAtCamera(1400)},
   browserBoundary(index){pronunciation.current?.boundary?.(index,performance.now())},
   browserEnd(){pronunciation.current=null;clearClockMouth(head);head.resetLips()},
   setState(phase,reaction,greetingActive){
     const mood=phase==='thinking'?'thinking':callMood(reaction?.mood);
     if(mood!==lastMood||phase!==lastPhase){
       head.lookAtCamera(1800);
       applyCallMood(head,phase,mood);
       head.setValue('headRotateZ',mood==='thinking'?-.105:null,220);
       lastMood=mood;lastPhase=phase;
       node.dataset.headPhase=phase;
       node.dataset.headMood=mood;
     }
     if(!greetingActive&&reaction?.gesture)gesture(reaction.gesture,reaction.id);
     else delete node.dataset.headGesture;
   }
 };
}

function assetPath(sex){
 try {return JSON.parse(document.getElementById('boot-plan').textContent).callModels[sex]}
 catch{return 'avatars/'+(sex==='male'?'marko':'mira')+'.glb'}
}

export default function TalkingHeadScene({avatar,call,t=(s)=>s}){
 const mount=useRef(null),bridge=useRef(null),latest=useRef(call);latest.current=call;
 const browserSpeech=useRef(null);
 const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 const gender=avatar?.gender==='male'?'male':'female';
 useEffect(()=>{
   let active=true,head,url,fxaa;
   const node=mount.current;
   let rendered=0,lastShape,firstDraw=false;
   // Keep the avatar at a fixed Retina density. The preblurred room is CSS.
   const settings=import.meta.env.MODE==='review'?(window.__portraitProfileSettings??{}):{};
   const budget=portraitBudget();
   const backingRatio=settings.ratio??Math.min(1.5,Math.max(1,window.devicePixelRatio||1));
   let normalLayers=0,hairMeshes=0,lastPose=0,lastDrawPose=-1;
   const headOnly=[];
   async function load(){
     try{
       // Await bytes before allocating WebGL; a dismissed call cannot leak a renderer.
       const bytes=await readStartupAsset(assetPath(gender));
       if(!active)return;
       url=URL.createObjectURL(new Blob([bytes],{type:'model/gltf-binary'}));
       const audioCtx=voiceContext();
       if(!audioCtx)throw Error('Web Audio unavailable');
       head=new TalkingHead(node,{...defaults,...narrow,audioCtx,modelRoot:'Armature',
         modelPixelRatio:backingRatio/(window.devicePixelRatio||1),
         update(){
           lastPose++;
           const clock=browserSpeech.current;
           if(!clock){lastShape=null;return;}
           const {from,to,mix}=clock.sample(performance.now());
           if(browserSpeech.current!==clock){lastShape=null;return;}
           const key=from+' '+to+' '+Math.round(mix*8);
           if(key!==lastShape){lastShape=key;
             for(const name of shapes)setClockMouth(head,name,(name===from?(1-mix)*.62:0)+(name===to?mix*.62:0));
           }
         }});
       head.lipsync.uk=new LipsyncUk();
       installCallMoods(head);
       // Upstream's eye callbacks rely on these state slots even on rigs that
       // use bones (rather than shapes) to aim the eyes.
       for(const key of [...head.mtRandomized,'eyeBlinkLeft','eyeBlinkRight','browDownLeft','browDownRight','eyesLookDown','eyesLookUp','eyesClosed',
         'eyeLookInLeft','eyeLookOutLeft','eyeLookInRight','eyeLookOutRight','browInnerUp'])
         if(!head.mtCustoms.includes(key))head.mtCustoms.push(key);
       head.camera.fov=17;head.camera.updateProjectionMatrix();
       await head.showAvatar({url,body:gender==='male'?'M':'F',avatarMood:'neutral',lipsyncLang:'uk'},null,({scene})=>{
         // The portrait uses diffuse lighting only. Skip per-fragment PBR,
         // derivatives, and reflection lookups on the call textures.
         const materials=new Map();
         scene.traverse(mesh=>{
           const orig=mesh.material;
           if(!mesh.isMesh||!orig?.isMeshStandardMaterial)return;
           if(mesh.geometry.morphAttributes.normal){
             normalLayers+=mesh.geometry.morphAttributes.normal.length;
             if(settings.morphNormals!==true)delete mesh.geometry.morphAttributes.normal;
           }
           // These small pieces and the short v7 grooms never extend below the neck.
           if(/hair|fringe|locks|tips|bob|brows|lashes|teeth|tongue|iris|sclera/i.test(orig.name+' '+mesh.name))headOnly.push(mesh);
           const hair=orig.transparent&&/hair|fringe|locks|tips|franja|bob/i.test(orig.name+' '+mesh.name);
           const clip=hair&&settings.hairBlend!==true;
           if(hair){hairMeshes++;if(settings.hideHair)mesh.visible=false}
           if(!materials.has(orig)){
             const material=new MeshLambertMaterial({name:orig.name,map:orig.map,color:orig.color,
               alphaMap:orig.alphaMap,alphaTest:clip?Math.max(.36,orig.alphaTest):orig.alphaTest,transparent:clip?false:orig.transparent,
               opacity:orig.opacity,side:orig.side,forceSinglePass:true,depthWrite:clip?true:orig.depthWrite,vertexColors:orig.vertexColors});
             materials.set(orig,settings.vertexLight===false?material:lightPortraitMaterial(material,head.lightAmbient,head.lightDirect));
           }
           mesh.material=materials.get(orig);
         });
         for(const material of materials.keys())material.dispose();
       });
       if(!active){head.dispose();return}
       // Only the diagnostic no-morph control removes position deltas,
       // after the library has built its dictionary and animation slots.
       if(settings.morphPositions===false)
         head.armature.traverse(mesh=>{if(mesh.isMesh)delete mesh.geometry.morphAttributes.position});
       const morphCpu=[];
       if(settings.sync){
         const update=head.updateMorphTargets.bind(head);
         head.updateMorphTargets=(...args)=>{
           const began=performance.now();
           const value=update(...args);
           if(morphCpu.length<420)morphCpu.push(performance.now()-began);
           return value;
         };
       }
       head.scene.background=null;
       head.renderer.setClearAlpha(0);
       head.renderer.toneMappingExposure=1.38;
       const draw=head.render.bind(head);
       if(settings.hideRoom){node.parentElement.style.backgroundImage='none'}
       head.renderer.shadowMap.enabled=false;
       fxaa=createPortraitRender(head.renderer,head.camera,{split:settings.split!==false,aa:settings.aa!==false,profile:settings.sync===true});
       const eyeCenter=new Vector3(),rightEye=new Vector3(),neckScreen=new Vector3(),lowerOmit=[];
       const readEyeCenter=()=>head.objectLeftEye.getWorldPosition(eyeCenter)
         .lerp(head.objectRightEye.getWorldPosition(rightEye),.5);
       const headView=()=>({...narrow,cameraX:-readEyeCenter().x/(Math.tan(head.camera.fov*Math.PI/360)*(2+narrow.cameraDistance))});
       let faceX=readEyeCenter().x;
       const leftHand=head.armature.getObjectByName('LeftHand');
       const leftElbow=head.armature.getObjectByName('LeftForeArm');
       const handPos=leftHand?.position.clone(),elbowPos=leftElbow?.position.clone();
       let waved=false,waveOn=true,waveAge=0,waveLast=0,waveBeat=-1,lastOrbit=0,lastGaze=0,gazeYaw=Infinity,gazePitch=Infinity;
       const radians=Math.PI/180;
       const wristAngles=[-.24,.20,-.16,.11];
       head.render=()=>{
         if(!active||!head.renderer||document.hidden)return;
         if(firstDraw&&lastDrawPose===lastPose)return;
         lastDrawPose=lastPose;
         const now=performance.now();
         if(waveOn&&firstDraw){
           // Shader compilation and tab stalls must not skip the greeting.
           waveAge+=waveLast?Math.min(50,now-waveLast):0;
           const beat=Math.min(wristAngles.length-1,Math.floor(waveAge/230));
           if(beat!==waveBeat){waveBeat=beat;head.playGesture('tykho-wave-'+beat,0,false,beat===0?145:105)}
           if(waveAge>=1700){
             waveOn=false;head.stopGesture(220);head.setView('head',headView());latest.current?.onWaveComplete?.();
           }
         }
         waveLast=now;
         const orbit=latest.current?.orbit?.current;
         const view=orbit?.tick(lastOrbit?now-lastOrbit:16);
         const sinceOrbit=lastOrbit?now-lastOrbit:16;
         lastOrbit=now;
         if(orbit?.engaged||(!waveOn&&head.viewName==='head')){
           // Idle poses move the rig root after the initial bind pose. Keep its
           // eyes in frame without changing the existing swipe gestures.
           const live=readEyeCenter();
           faceX+=(live.x-faceX)*(1-Math.exp(-Math.min(sinceOrbit,80)/95));
         }
         if(orbit?.engaged&&view){
           // Rotate in true 3D around the established face framing target.
           head.cameraClock=1000;
           const base=head.controlsEnd;
           const radius=head.cameraEnd.distanceTo(base)*view.zoom*(waveOn?.58:1);
           const y=view.yaw*radians, p=view.pitch*radians;
           head.controls.target.copy(base);
           head.controls.target.x=faceX;
           head.controls.target.z=eyeCenter.z-.08;
           // If the user swipes during the wave, pivot at the face, not the chest.
           if(waveOn)head.controls.target.y=head.avatarHeight*.8+.06;
           head.camera.position.copy(head.controls.target);
           head.camera.position.x+=radius*Math.cos(p)*Math.sin(y);
           head.camera.position.y+=radius*Math.sin(p);
           head.camera.position.z+=radius*Math.cos(p)*Math.cos(y);
           head.camera.lookAt(head.controls.target);
           if(now-lastGaze>115&&(Math.abs(view.yaw-gazeYaw)>1||Math.abs(view.pitch-gazePitch)>1)){head.lookAtCamera(200);lastGaze=now;gazeYaw=view.yaw;gazePitch=view.pitch}
         }else if(!waveOn&&head.viewName==='head'&&head.cameraClock>=1000){
           head.camera.position.x+=faceX-head.controls.target.x;
           head.controls.target.x=faceX;
           head.camera.lookAt(head.controls.target);
         }
         if(firstDraw&&backingRatio>=1.5&&settings.fixed!==true&&budget.frame(now)){
           head.renderer.setPixelRatio(budget.ratio);
         }
         lowerOmit.length=0;
         if(!waveOn&&head.viewName==='head'&&head.objectNeck&&!settings.noTileCull){
           head.camera.updateMatrixWorld();
           head.objectNeck.getWorldPosition(neckScreen).project(head.camera);
           // Leave a margin above the cut for head tilt and loose hair.
           if(neckScreen.y>1-2*FOCUS+.07&&Math.abs(neckScreen.z)<=1)
             for(const mesh of headOnly)if(mesh.visible)lowerOmit.push(mesh);
         }
         if(!fxaa.draw(draw,head.scene,lowerOmit))return;
         const canvas=head.renderer.domElement;
         canvas.__callRenderedFrames=++rendered;
         if(waveOn&&!waved&&leftHand&&leftElbow){
           leftHand.getWorldPosition(handPos);leftElbow.getWorldPosition(elbowPos);
           const rise=handPos.y-elbowPos.y;
           handPos.project(head.camera);
           if(import.meta.env.MODE==='review'){
             const handTrace=canvas.__callHandTrace??=[];
             if(handTrace.length<120)handTrace.push([rise,handPos.x,handPos.y]);
           }
           if(rise>.035&&Math.abs(handPos.x)<.94&&handPos.y>-.44&&handPos.y<.85){
             waved=true;performance.mark('tykho:wave-hand-visible');
           }
         }
         if(import.meta.env.MODE==='review'){
           let viseme=shapes[0],open=0;
           for(const name of shapes){const strength=head.getValue('viseme_'+name)??0;if(strength>open){viseme=name;open=strength}}
           canvas.__callMouthProbe={rigReady:true,source:open>.08?'viseme':'idle',viseme,open};
           canvas.__callOrbit=view&&{...view};
           canvas.__callFXAA=fxaa.size;
           canvas.__portraitBands=fxaa.bands;
           if(settings.sync)canvas.__portraitReadProfile=()=>({
             ...fxaa.profile,normalLayers,hairMeshes,shadowEnabled:head.renderer.shadowMap.enabled,
             morphCpuMedian:morphCpu.length?morphCpu.slice().sort((a,b)=>a-b)[Math.floor(morphCpu.length/2)]:null,
             gpu:head.renderer.getContext().getParameter(head.renderer.getContext().RENDERER),
           });
           canvas.__callBlink=Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0);
           canvas.__callHeadFramed=!waveOn&&head.cameraClock>=1000;
           canvas.__callExpression={browInnerUp:head.getValue('browInnerUp')??0,view:head.viewName};

         }
         if(!firstDraw){
           firstDraw=true;
           performance.mark('tykho:avatar-first-frame');performance.mark('tykho:wave-first-frame');
           setReady(true);
           latest.current?.onGreetingDraw?.();
         }
       };
       const api=sceneBridge(head,node,browserSpeech,kind=>{
         if(waveOn)return false;
         if(kind&&latest.current?.orbit?.current?.engaged)return false;
         if(kind==='wave')head.setView('upper',{cameraDistance:1.03,cameraX:-.17,cameraY:.68});
         else if(kind==='shrug')head.setView('upper',{cameraDistance:1.09,cameraX:.12,cameraY:.63});
         else head.setView('head',headView());
         return true;
       });bridge.current=api;
       latest.current?.onHead?.(api);
       head.cameraClock=null;
       head.setView('upper',greeting);
       // Use the built-in raised-hand pose and a small two-beat wrist wave.
       // Fixed values keep the palm inside a narrow portrait crop on reload.
       const pose=Object.fromEntries(Object.entries(head.gestureTemplates.handup).map(([key,fields])=>[
         key,Object.fromEntries(Object.entries(fields).map(([axis,value])=>[
           axis,Array.isArray(value)?(value[0]+value[1])/2:value,
         ])),
       ]));
       for(const [index,angle] of wristAngles.entries())
         head.gestureTemplates['tykho-wave-'+index]={...pose,'LeftHand.rotation':{...pose['LeftHand.rotation'],z:angle}};
       head.gestureTemplates['tykho-nod']={'Head.rotation':{x:.22,y:0,z:0}};
       api.setState(latest.current?.phase,latest.current?.reaction,waveOn);
       head.lookAtCamera(1700);
     }catch(error){
       if(!active)return;
       console.warn('TalkingHead avatar failed:',String(error));
       setFailed(true);
     }finally{if(url)URL.revokeObjectURL(url)}
   }
   void load();
   return()=>{
     active=false;bridge.current?.stop();
     latest.current?.onHead?.(null);bridge.current=null;
     fxaa?.dispose();
     try{head?.dispose()}catch{}
   };
 },[gender]);
 useEffect(()=>{bridge.current?.setState(call?.phase,call?.reaction,call?.greeting)},[call?.phase,call?.reaction,call?.greeting]);
 return <div className="companion-canvas talking-head" style={{backgroundImage:'url("'+new URL('models/call-background.webp',document.baseURI).href+'")'}} data-call-scene="true" data-avatar-ready={ready?'true':'false'} data-scene-ready={ready?'true':'false'} aria-label={t('Тривимірний персонаж')}>
   <div className="talking-head-canvas" ref={mount}/>
   {(!ready||failed)&&<img className="scene-startup-portrait call-portrait" src={portraitSource(avatar)} alt=""/>}
 </div>;
}
