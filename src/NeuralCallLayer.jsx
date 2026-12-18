import React,{useEffect,useRef,useState} from 'react';
import {loadNeuralVideo,loadNeuralVoice,neuralSpeechClips} from './ai/neural-call-pack.js';

export function NeuralCallLayer({gender,phase,item,crop,onReady}){
 const [sources,setSources]=useState(null);
 const [loaded,setLoaded]=useState(false);
 const [thinking,setThinking]=useState(false);
 const listener=useRef(null),thinker=useRef(null);
 useEffect(()=>{
   let active=true;
   const objects=[];
   setSources(null);setLoaded(false);setThinking(false);onReady(false);
   const load=async key=>{
     const clip=await loadNeuralVideo(gender,key);
     if(!active)return null;
     const url=URL.createObjectURL(clip);objects.push(url);return url;
   };
   void load('listen').then(listen=>{
     if(!listen)return;
     setSources({listen});
     return load('think').then(think=>{if(think)setSources({listen,think})});
   }).catch(()=>{});
   // Keep the first face and the current greeting ahead of speculative clips.
   const warm=setTimeout(async()=>{
     for(const key of ['day','night',...neuralSpeechClips.filter(k=>k!=='day'&&k!=='night')]){
       if(!active)break;
       await Promise.allSettled([loadNeuralVideo(gender,key),loadNeuralVoice(gender,key)]);
     }
   },350);
   return ()=>{active=false;clearTimeout(warm);for(const url of objects)URL.revokeObjectURL(url)};
 },[gender,onReady]);
 useEffect(()=>{
   for(const node of [listener.current,thinker.current]){
     if(!node)continue;
     // Keep the listening plate live under the short dissolve.
     if(['off','3d','stream'].includes(phase))node.pause();
     else void node.play().catch(()=>{});
   }
 },[phase,sources]);
 const show=loaded&&['listen','think','speak'].includes(phase);
 return <div className="neural-call-layer" ref={crop} data-visible={show} data-neural-layer={phase} aria-hidden="true">
   {sources?.listen&&<video ref={listener} src={sources.listen} data-neural-listen muted playsInline loop preload="auto"
     onLoadedData={()=>{setLoaded(true);onReady(true)}} onError={()=>{setLoaded(false);onReady(false)}}/>}
   {sources?.think&&<video ref={thinker} src={sources.think} muted playsInline loop preload="auto" data-neural-think
     onLoadedData={()=>setThinking(true)} onError={()=>setThinking(false)} data-shown={thinking&&phase==='think'}/>}
   {item&&<video key={item.id} src={item.url} ref={item.attach} muted playsInline preload="auto"
     data-neural-speech={item.kind} data-shown={item.started} onError={item.fail}/>}
 </div>;
}
