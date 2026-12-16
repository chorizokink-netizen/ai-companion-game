import React,{useEffect,useRef,useState} from 'react';
import {TalkingHead} from '@met4citizen/talkinghead';
import {Color,MeshLambertMaterial,SRGBColorSpace,TextureLoader,Vector3} from 'three';
import {voiceContext} from './ai/speech-level.js';
import {browserMouth,serverMouth,serverTiming,LipsyncUk} from './ai/lipsync-uk.mjs';
import {readStartupAsset} from './startup-assets.js';
import {portraitSource} from './startup-portrait.js';
import './talking-head.css';

const expressiveMoods={
  surprised:{browInnerUp:.71,browOuterUpLeft:.56,browOuterUpRight:.56,eyeWideLeft:.49,eyeWideRight:.49,mouthFunnel:.19},
  thinking:{browInnerUp:.29,browDownRight:.22,eyesLookUp:.21,mouthPressLeft:.12},
};
const shapes=['PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U'];
const defaults={cameraView:'head',cameraRotateEnable:false,modelFPS:60,modelAntialias:false,modelAlpha:false,modelEnvironment:false,lightAmbientIntensity:1.12,lightDirectIntensity:2.05,lightDirectColor:0xffeee0,
 avatarMood:'neutral',avatarIdleEyeContact:.91,avatarSpeakingEyeContact:.94,
 avatarIdleHeadMove:.22,avatarSpeakingHeadMove:.33,lipsyncLang:'uk',lipsyncModules:[]};
const narrow={cameraDistance:.33,cameraX:0,cameraY:.84};
const greeting={cameraDistance:.86,cameraX:-.27,cameraY:.55};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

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
   for(const name of shapes)head.setValue('viseme_'+name,null);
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
   browserStart(text,lang,at=performance.now()){const clock=browserMouth(text,lang);clock.start(at);pronunciation.current=clock;head.lookAtCamera(1400)},
   serverStart(item){pronunciation.current=serverMouth(item.track,item.cues,item.clock,item.durationMs,item.text,item.lang);head.lookAtCamera(1400)},
   browserBoundary(index){pronunciation.current?.boundary?.(index,performance.now())},
   browserEnd(){pronunciation.current=null;for(const name of shapes)head.setValue('viseme_'+name,null);head.resetLips()},
   setState(phase,reaction,greetingActive){
     const mood=phase==='thinking'?'thinking':reaction?.mood??'neutral';
     if(mood!==lastMood||phase!==lastPhase){
       head.lookAtCamera(1800);
       if(mood!==lastMood)head.setMood(mood);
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
   let active=true,head,url,background;
   const node=mount.current;
   let rendered=0,lastShape,shortStart=0,shortFrames=0,tier=0,good=0,firstDraw=false;
   const dprs=[.65,.55,.47,.39,.33,.28,.24,.20,.17,.14];
   async function load(){
     try{
       // Await bytes before allocating WebGL; a dismissed call cannot leak a renderer.
       const bytes=await readStartupAsset(assetPath(gender));
       if(!active)return;
       url=URL.createObjectURL(new Blob([bytes],{type:'model/gltf-binary'}));
       const audioCtx=voiceContext();
       if(!audioCtx)throw Error('Web Audio unavailable');
       head=new TalkingHead(node,{...defaults,...narrow,audioCtx,modelRoot:'Armature',
         modelPixelRatio:dprs[0]/devicePixelRatio,
         update(){
           const clock=browserSpeech.current;
           if(!clock){lastShape=null;return;}
           const {from,to,mix}=clock.sample(performance.now());
           const key=from+' '+to+' '+Math.round(mix*8);
           if(key!==lastShape){lastShape=key;
             for(const name of shapes)head.setValue('viseme_'+name,(name===from?(1-mix)*.62:0)+(name===to?mix*.62:0),24);
           }
         }});
       head.lipsync.uk=new LipsyncUk();
       head.animMoods.happy={...head.animMoods.happy,baseline:{...head.animMoods.happy.baseline,mouthSmile:.40,cheekSquintLeft:.16,cheekSquintRight:.16}};
       for(const [name,baseline] of Object.entries(expressiveMoods)){
         const neutral=head.animMoods.neutral;
         head.animMoods[name]={...neutral,baseline:{...neutral.baseline,...baseline},
           anims:neutral.anims.filter(a=>a.name!=='misc')};
       }
       // Upstream's eye callbacks rely on these state slots even on rigs that
       // use bones (rather than shapes) to aim the eyes.
       for(const key of [...head.mtRandomized,'eyeBlinkLeft','eyeBlinkRight','browDownLeft','browDownRight','eyesLookDown','eyesLookUp','eyesClosed',
         'eyeLookInLeft','eyeLookOutLeft','eyeLookInRight','eyeLookOutRight','browInnerUp',...Object.values(expressiveMoods).flatMap(Object.keys)])
         if(!head.mtCustoms.includes(key))head.mtCustoms.push(key);
       head.camera.fov=17;head.camera.updateProjectionMatrix();
       await head.showAvatar({url,body:gender==='male'?'M':'F',avatarMood:'neutral',lipsyncLang:'uk'},null,({scene})=>{
         // The portrait uses diffuse lighting only. Skip per-fragment PBR,
         // derivatives, and reflection lookups on the call textures.
         const materials=new Map();
         scene.traverse(mesh=>{
           const orig=mesh.material;
           if(!mesh.isMesh||!orig?.isMeshStandardMaterial)return;
           if(!materials.has(orig)){
             materials.set(orig,new MeshLambertMaterial({name:orig.name,map:orig.map,color:orig.color,
               alphaMap:orig.alphaMap,alphaTest:orig.alphaTest,transparent:orig.transparent,
               opacity:orig.opacity,side:orig.side,forceSinglePass:true,depthWrite:orig.depthWrite,vertexColors:orig.vertexColors}));
           }
           mesh.material=materials.get(orig);
         });
         for(const material of materials.keys())material.dispose();
       });
       if(!active){head.dispose();return}
       head.scene.background=new Color('#43504a');
       void new TextureLoader().loadAsync(new URL('models/call-background.webp',document.baseURI).href).then(texture=>{
         if(!active){texture.dispose();return}
         background=texture;texture.colorSpace=SRGBColorSpace;head.scene.background=texture;
       }).catch(()=>{});
       const draw=head.render.bind(head);
       const eyeCenter=head.objectLeftEye.getWorldPosition(new Vector3())
         .lerp(head.objectRightEye.getWorldPosition(new Vector3()),.5);
       const headView={...narrow,cameraX:-eyeCenter.x/(Math.tan(head.camera.fov*Math.PI/360)*(2+narrow.cameraDistance))};
       const leftHand=head.armature.getObjectByName('LeftHand');
       const leftElbow=head.armature.getObjectByName('LeftForeArm');
       const handPos=leftHand?.position.clone(),elbowPos=leftElbow?.position.clone();
       let waved=false,waveOn=true,waveAge=0,waveLast=0,waveBeat=-1,lastOrbit=0,lastGaze=0,gazeYaw=Infinity,gazePitch=Infinity;
       const radians=Math.PI/180;
       const wristAngles=[-.24,.20,-.16,.11];
       head.render=()=>{
         if(!active||!head.renderer)return;
         const now=performance.now();
         if(waveOn&&firstDraw){
           // Shader compilation and tab stalls must not skip the greeting.
           waveAge+=waveLast?Math.min(50,now-waveLast):0;
           const beat=Math.min(wristAngles.length-1,Math.floor(waveAge/230));
           if(beat!==waveBeat){waveBeat=beat;head.playGesture('tykho-wave-'+beat,0,false,beat===0?145:105)}
           if(waveAge>=1700){
             waveOn=false;head.stopGesture(220);head.setView('head',headView);latest.current?.onWaveComplete?.();
           }
         }
         waveLast=now;
         if(!shortStart)shortStart=now;
         shortFrames++;
         if(now-shortStart>520){
           const fps=1000*shortFrames/(now-shortStart);shortStart=now;shortFrames=0;
           if(fps<37&&tier<dprs.length-1){head.renderer.setPixelRatio(dprs[++tier]);good=0}
           else if(fps>51&&tier>0&&++good>=24){head.renderer.setPixelRatio(dprs[--tier]);good=0}
           else if(fps<48)good=0;
         }
         const orbit=latest.current?.orbit?.current;
         const view=orbit?.tick(lastOrbit?now-lastOrbit:16);
         lastOrbit=now;
         if(orbit?.engaged&&view){
           // Rotate in true 3D around the established face framing target.
           head.cameraClock=1000;
           const base=head.controlsEnd;
           const radius=head.cameraEnd.distanceTo(base)*view.zoom*(waveOn?.58:1);
           const y=view.yaw*radians, p=view.pitch*radians;
           head.controls.target.copy(base);
           head.controls.target.x=eyeCenter.x;
           head.controls.target.z=eyeCenter.z-.08;
           // If the user swipes during the wave, pivot at the face, not the chest.
           if(waveOn)head.controls.target.y=head.avatarHeight*.8+.06;
           head.camera.position.copy(head.controls.target);
           head.camera.position.x+=radius*Math.cos(p)*Math.sin(y);
           head.camera.position.y+=radius*Math.sin(p);
           head.camera.position.z+=radius*Math.cos(p)*Math.cos(y);
           head.camera.lookAt(head.controls.target);
           if(now-lastGaze>115&&(Math.abs(view.yaw-gazeYaw)>1||Math.abs(view.pitch-gazePitch)>1)){head.lookAtCamera(200);lastGaze=now;gazeYaw=view.yaw;gazePitch=view.pitch}
         }
         // Changing the backing size clears WebGL. Always do it before the draw.
         draw();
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
         else head.setView('head',headView);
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
     background?.dispose();
     try{head?.dispose()}catch{}
   };
 },[gender]);
 useEffect(()=>{bridge.current?.setState(call?.phase,call?.reaction,call?.greeting)},[call?.phase,call?.reaction,call?.greeting]);
 return <div className="companion-canvas talking-head" style={{backgroundImage:'url("'+new URL('models/call-background.webp',document.baseURI).href+'")'}} data-call-scene="true" data-avatar-ready={ready?'true':'false'} data-scene-ready={ready?'true':'false'} aria-label={t('Тривимірний персонаж')}>
   <div className="talking-head-canvas" ref={mount}/>
   {(!ready||failed)&&<img className="scene-startup-portrait call-portrait" src={portraitSource(avatar)} alt=""/>}
 </div>;
}
