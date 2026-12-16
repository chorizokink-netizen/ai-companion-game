import React,{useEffect,useRef,useState} from 'react';
import {TalkingHead} from '@met4citizen/talkinghead';
import {HalfFloatType,MeshLambertMaterial,NoBlending,OrthographicCamera,Scene,ShaderMaterial,Mesh,PlaneGeometry,Vector2,Vector3,WebGLRenderTarget} from 'three';
import {voiceContext} from './ai/speech-level.js';
import {browserMouth,serverMouth,serverTiming,LipsyncUk} from './ai/lipsync-uk.mjs';
import {readStartupAsset} from './startup-assets.js';
import {portraitSource} from './startup-portrait.js';
import './talking-head.css';

const moods={happy:'happy',warm:'happy',thoughtful:'neutral',concerned:'sad'};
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

function makeFXAA(renderer){
 const target=new WebGLRenderTarget(1,1,{type:HalfFloatType,generateMipmaps:false});
 const pixel=new Vector2(1,1), size=new Vector2();
 const material=new ShaderMaterial({
   uniforms:{picture:{value:target.texture},pixel:{value:pixel}},
   depthTest:false,depthWrite:false,blending:NoBlending,
   vertexShader:`
    varying vec2 uv0;
    void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}
   `,
   fragmentShader:`
    varying vec2 uv0;
    uniform sampler2D picture;
    uniform vec2 pixel;
    float luma(vec4 c){return dot(c.rgb,vec3(.299,.587,.114))+.20*c.a;}
    void main(){
      vec4 c=texture2D(picture,uv0);
      // Fully transparent room pixels are CSS; only filter avatar coverage.
      if(c.a<=.0001){gl_FragColor=vec4(0.);return;}
      float nw=luma(texture2D(picture,uv0+vec2(-1.,1.)*pixel));
      float ne=luma(texture2D(picture,uv0+pixel));
      float sw=luma(texture2D(picture,uv0-pixel));
      float se=luma(texture2D(picture,uv0+vec2(1.,-1.)*pixel));
      float m=luma(c),lo=min(m,min(min(nw,ne),min(sw,se))),hi=max(m,max(max(nw,ne),max(sw,se)));
      if(hi-lo>max(.04,hi*.11)){
        vec2 dir=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se));
        float reduce=max((nw+ne+sw+se)*.03125,.0078);
        dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+reduce),vec2(-4.),vec2(4.))*pixel;
        vec4 a=.5*(texture2D(picture,uv0-dir/6.)+texture2D(picture,uv0+dir/6.));
        vec4 b=.5*a+.25*(texture2D(picture,uv0-dir*.5)+texture2D(picture,uv0+dir*.5));
        c=luma(b)<lo||luma(b)>hi?a:b;
      }
      gl_FragColor=vec4(c.rgb/max(c.a,.0001),c.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb*=gl_FragColor.a;
    }
   `,
 });
 const scene=new Scene(), camera=new OrthographicCamera(-1,1,1,-1,0,1), plane=new PlaneGeometry(2,2);
 const quad=new Mesh(plane,material);quad.frustumCulled=false;scene.add(quad);
 return {
   draw(base){
     renderer.getDrawingBufferSize(size);
     if(target.width!==size.x||target.height!==size.y){
       target.setSize(size.x,size.y);pixel.set(1/size.x,1/size.y);
     }
     renderer.setRenderTarget(target);base();renderer.setRenderTarget(null);
     renderer.render(scene,camera);
   },
   get size(){return [target.width,target.height]},
   dispose(){target.dispose();material.dispose();plane.dispose()},
 };
}

function sceneBridge(head,node,pronunciation){
 let current=null,serial=0;
 const stop=()=>{
   ++serial;current=null;pronunciation.current=null;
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
   let rendered=0,lastShape,shortStart=0,shortFrames=0,tier=0,good=0,firstDraw=false;
   // Preserve Retina detail on the entire character, including while orbiting.
   // The preblurred room is CSS, never part of the animated WebGL buffer.
   const dprs=devicePixelRatio>=2?[2,1.75,1.5]:[Math.max(1,devicePixelRatio)];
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
           if(browserSpeech.current!==clock){lastShape=null;return;}
           const key=from+' '+to+' '+Math.round(mix*8);
           if(key!==lastShape){lastShape=key;
             for(const name of shapes)setClockMouth(head,name,(name===from?(1-mix)*.62:0)+(name===to?mix*.62:0));
           }
         }});
       head.lipsync.uk=new LipsyncUk();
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
       head.scene.background=null;
       head.renderer.setClearAlpha(0);
       // Lift skin mids in the existing ACES curve without tinting the room layer.
       head.renderer.toneMappingExposure=1.38;
       const draw=head.render.bind(head);
       fxaa=makeFXAA(head.renderer);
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
           if(fps<34&&tier<dprs.length-1){head.renderer.setPixelRatio(dprs[++tier]);good=0}
           else if(fps>55&&tier>0&&++good>=16){head.renderer.setPixelRatio(dprs[--tier]);good=0}
           else if(fps<52)good=0;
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
         fxaa.draw(draw);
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
           canvas.__callBlink=Math.max(head.getValue('eyeBlinkLeft')??0,head.getValue('eyeBlinkRight')??0);
           canvas.__callHeadFramed=!waveOn&&head.cameraClock>=1000;

         }
         if(!firstDraw){
           firstDraw=true;
           performance.mark('tykho:avatar-first-frame');performance.mark('tykho:wave-first-frame');
           setReady(true);
           latest.current?.onGreetingDraw?.();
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
       for(const [index,angle] of wristAngles.entries())
         head.gestureTemplates['tykho-wave-'+index]={...pose,'LeftHand.rotation':{...pose['LeftHand.rotation'],z:angle}};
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
 useEffect(()=>{bridge.current?.setState(call?.phase,call?.emotion)},[call?.phase,call?.emotion]);
 return <div className="companion-canvas talking-head" style={{backgroundImage:'url("'+new URL('models/call-background.webp',document.baseURI).href+'")'}} data-call-scene="true" data-avatar-ready={ready?'true':'false'} data-scene-ready={ready?'true':'false'} aria-label={t('Тривимірний персонаж')}>
   <div className="talking-head-canvas" ref={mount}/>
   {(!ready||failed)&&<img className="scene-startup-portrait call-portrait" src={portraitSource(avatar)} alt=""/>}
 </div>;
}
