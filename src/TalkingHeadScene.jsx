import React,{useEffect,useRef,useState} from 'react';
import {TalkingHead} from '@met4citizen/talkinghead';
import {Color,MeshLambertMaterial,SRGBColorSpace,TextureLoader} from 'three';
import {voiceContext} from './ai/speech-level.js';
import {browserMouth,LipsyncUk} from './ai/lipsync-uk.mjs';
import {readStartupAsset} from './startup-assets.js';
import {portraitSource} from './startup-portrait.js';
import './talking-head.css';

const moods={happy:'happy',warm:'happy',thoughtful:'neutral',concerned:'sad'};
const hair=[
 {bone:'Ponytail1',type:'mix2',stiffness:100,damping:4,limits:[null,null,[null,.02],null],pivot:true},
 {bone:'Ponytail2',type:'mix2',stiffness:150,damping:4,limits:[null,null,[null,.01],null]},
 {bone:'Ponytail3',type:'mix2',stiffness:200,damping:4,limits:[null,null,[null,.01],null]},
];
const shapes=['PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U'];
const defaults={cameraView:'head',cameraRotateEnable:false,modelFPS:90,modelAntialias:false,modelAlpha:false,modelEnvironment:false,lightAmbientIntensity:.65,lightDirectIntensity:1.5,lightDirectColor:0xffeee0,
 avatarMood:'neutral',avatarIdleEyeContact:.91,avatarSpeakingEyeContact:.94,
 avatarIdleHeadMove:.22,avatarSpeakingHeadMove:.33,lipsyncLang:'uk',lipsyncModules:[]};
const narrow={cameraDistance:.33,cameraX:0,cameraY:.84};
const greeting={cameraDistance:.43,cameraX:-.39,cameraY:.55};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function sceneBridge(head,node,pronunciation){
 let current=null,serial=0;
 const stop=()=>{
   ++serial;current=null;pronunciation.current=null;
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
       const timing=opts.talkingHead;
       // The server owns phonetic mapping and timing. Upstream adds "viseme_".
       const count=timing?.visemes?.length??0;
       const tracks=count&&timing.vtimes?.length===count&&timing.vdurations?.length===count
         &&timing.visemes.every(value=>typeof value==='string'&&value.startsWith('viseme_'))
         ? {visemes:timing.visemes.map(value=>value.slice(7)),vtimes:timing.vtimes,vdurations:timing.vdurations}
         : {};
       head.speakAudio({audio:buffer,words:[],...tracks},{isRaw:true,lipsyncLang:'uk'});
       opts.onStart?.();
       const started=performance.now();
       while(id===serial&&(head.isSpeaking||head.isAudioPlaying||performance.now()-started<120)){
         if(performance.now()-started>buffer.duration*1000+1800)break;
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
   browserBoundary(index){pronunciation.current?.boundary(index,performance.now())},
   browserEnd(){pronunciation.current=null;for(const name of shapes)head.setValue('viseme_'+name,null);head.resetLips()},
   setState(phase,emotion){
     head.lookAtCamera(1800);
     head.setMood(moods[emotion]??'neutral');
     if(phase==='thinking'){head.setValue('browInnerUp',.36,180);head.setValue('headRotateZ',-.10,220)}
     else{head.setValue('browInnerUp',null,180);head.setValue('headRotateZ',null,220)}
     if(phase==='listening'){
       head.setValue('headRotateX',.12,180);
       setTimeout(()=>{if(node.isConnected)head.setValue('headRotateX',null,250)},300);
     }
     node.dataset.headPhase=phase;
   }
 };
}

function assetPath(sex){
 try {return JSON.parse(document.getElementById('boot-plan').textContent).callModels[sex]}
 catch{return 'talkinghead/'+sex+'.glb'}
}

export default function TalkingHeadScene({avatar,call,t=(s)=>s}){
 const mount=useRef(null),bridge=useRef(null),latest=useRef(call);latest.current=call;
 const browserSpeech=useRef(null);
 const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 const gender=avatar?.gender==='male'?'male':'female';
 useEffect(()=>{
   let active=true,head,url,waveTimer,background;
   const waveBeats=[];
   const node=mount.current;
   let rendered=0,lastShape,shortStart=0,shortFrames=0,tier=0,good=0,firstDraw=false;
   const dprs=[.72,.62,.54,.47,.40,.34,.29,.25,.21];
   async function load(){
     try{
       // Await bytes before allocating WebGL; a dismissed call cannot leak a renderer.
       const bytes=await readStartupAsset(assetPath(gender));
       if(!active)return;
       url=URL.createObjectURL(new Blob([bytes],{type:'model/gltf-binary'}));
       const audioCtx=voiceContext();
       if(!audioCtx)throw Error('Web Audio unavailable');
       head=new TalkingHead(node,{...defaults,...narrow,audioCtx,modelRoot:gender==='male'?'Scene':'Armature',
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
       // Upstream's eye callbacks rely on these state slots even on rigs that
       // use bones (rather than shapes) to aim the eyes.
       for(const key of [...head.mtRandomized,'eyeBlinkLeft','eyeBlinkRight','browDownLeft','browDownRight','eyesLookDown','eyesLookUp','eyesClosed',
         'eyeLookInLeft','eyeLookOutLeft','eyeLookInRight','eyeLookOutRight','browInnerUp'])
         if(!head.mtCustoms.includes(key))head.mtCustoms.push(key);
       head.camera.fov=17;head.camera.updateProjectionMatrix();
       await head.showAvatar({url,body:gender==='male'?'M':'F',avatarMood:'neutral',lipsyncLang:'uk',
         ...(gender==='female'?{modelDynamicBones:hair}:{})},null,({scene})=>{
         // The portrait uses diffuse lighting only. Skip per-fragment PBR,
         // derivatives, and reflection lookups on these temporary textures.
         const materials=new Map();
         scene.traverse(mesh=>{
           const orig=mesh.material;
           if(!mesh.isMesh||!orig?.isMeshStandardMaterial)return;
           if(!materials.has(orig)){
             materials.set(orig,new MeshLambertMaterial({name:orig.name,map:orig.map,color:orig.color,
               alphaMap:orig.alphaMap,alphaTest:orig.alphaTest,transparent:orig.transparent,
               opacity:orig.opacity,side:orig.side,depthWrite:orig.depthWrite,vertexColors:orig.vertexColors}));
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
       const leftHand=head.armature.getObjectByName('LeftHand');
       const leftElbow=head.armature.getObjectByName('LeftForeArm');
       const handPos=leftHand?.position.clone(),elbowPos=leftElbow?.position.clone();
       let waved=false,waveOn=true;
       head.render=()=>{
         if(!active||!head.renderer)return;
         const now=performance.now();
         if(!shortStart)shortStart=now;
         shortFrames++;
         if(now-shortStart>520){
           const fps=1000*shortFrames/(now-shortStart);shortStart=now;shortFrames=0;
           if(fps<37&&tier<dprs.length-1){head.renderer.setPixelRatio(dprs[++tier]);good=0}
           else if(fps>51&&tier>0&&++good>=24){head.renderer.setPixelRatio(dprs[--tier]);good=0}
           else if(fps<48)good=0;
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
         }
         if(!firstDraw){
           firstDraw=true;
           performance.mark('tykho:avatar-first-frame');performance.mark('tykho:wave-first-frame');
           setReady(true);
         }
       };
       const api=sceneBridge(head,node,browserSpeech);bridge.current=api;
       latest.current?.onHead?.(api);
       api.setState(latest.current?.phase,latest.current?.emotion);
       head.cameraClock=null;
       head.setView('upper',greeting);
       // Use the built-in raised-hand pose and a small two-beat wrist wave.
       // Fixed values keep the palm inside a narrow portrait crop on reload.
       const pose=Object.fromEntries(Object.entries(head.gestureTemplates.handup).map(([key,fields])=>[
         key,Object.fromEntries(Object.entries(fields).map(([axis,value])=>[
           axis,Array.isArray(value)?(value[0]+value[1])/2:value,
         ])),
       ]));
       for(const [index,angle] of [-.24,.20,-.16,.11].entries()){
         const name='tykho-wave-'+index;
         head.gestureTemplates[name]={...pose,'LeftHand.rotation':{...pose['LeftHand.rotation'],z:angle}};
         if(index===0)head.playGesture(name,1.30,false,160);
         else waveBeats.push(setTimeout(()=>{if(active)head.playGesture(name,1.1,false,105)},index*240));
       }
       head.lookAtCamera(1700);
       waveTimer=setTimeout(()=>{if(active){waveOn=false;head.setView('head',narrow);latest.current?.onWaveComplete?.()}},2000);
     }catch(error){
       if(!active)return;
       console.warn('TalkingHead avatar failed:',String(error));
       setFailed(true);
     }finally{if(url)URL.revokeObjectURL(url)}
   }
   void load();
   return()=>{
     active=false;clearTimeout(waveTimer);waveBeats.forEach(clearTimeout);bridge.current?.stop();
     latest.current?.onHead?.(null);bridge.current=null;
     background?.dispose();
     try{head?.dispose()}catch{}
   };
 },[gender]);
 useEffect(()=>{bridge.current?.setState(call?.phase,call?.emotion)},[call?.phase,call?.emotion]);
 return <div className="companion-canvas talking-head" style={{backgroundImage:'url("'+new URL('models/call-background.webp',document.baseURI).href+'")'}} data-call-scene="true" data-avatar-ready={ready?'true':'false'} data-scene-ready={ready?'true':'false'} aria-label={t('Тривимірний персонаж')}>
   <div className="talking-head-canvas" ref={mount}/>
   {(!ready||failed)&&<img className="scene-startup-portrait call-portrait" src={portraitSource(avatar)} alt=""/>}
 </div>;
}
