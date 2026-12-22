import {getEnabledCompanionSex} from '../shared/companions.mjs';

export function callOptions(search=''){
 const query=new URLSearchParams(search);
 return {language:query.get('lang')==='en'?'en':'uk',rocketbox:query.get('avatar')!=='old'};
}
export function rocketboxPath(gender){
 return 'avatars/'+(gender==='male'?'marko':'mira')+'-rb.glb';
}
export function callModelPath(gender,rocketbox){
 const sex=getEnabledCompanionSex(gender);
 try{
   const plan=JSON.parse(document.getElementById('boot-plan').textContent);
   const path=(rocketbox?plan.rocketboxModels:plan.callModels)?.[sex];
   if(path)return path;
 }catch{}
 return rocketbox?rocketboxPath(sex):'avatars/'+(sex==='male'?'marko':'mira')+'.glb';
}

const outputKey='tykho:call-output';
export function readCallOutput(storage){
 try{
   const saved=JSON.parse(storage.getItem(outputKey));
   return {volume:Number.isInteger(saved?.volume)?Math.min(100,Math.max(0,saved.volume)):100,muted:saved?.muted===true,subtitles:saved?.subtitles!==false};
 }catch{return {volume:100,muted:false,subtitles:true}}
}
export function saveCallOutput(storage,options){
 try{storage.setItem(outputKey,JSON.stringify(options))}catch{}
}
export const isCallMuted=o=>o.muted||o.volume===0;
export const captionsOn=o=>o.subtitles||isCallMuted(o);
export const wordOffsets=text=>Array.from(text.matchAll(/\S+/gu),m=>m.index);
export function captionWindow(text,count,limit=9){
 const words=text.trim().split(/\s+/u);
 const end=Math.min(words.length,count);
 return words.slice(Math.max(0,end-limit),end).join(' ');
}
export function callDuration(ms){
 const n=Math.max(0,Math.floor(ms/1000));
 return [Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
// Keep only a set of known, non-sensitive topics in call state; never repeat the transcript.
export function farewellTopic(message){
 if(/співбесід|\b(?:job )?interview\b/iu.test(message))return /завтра|\btomorrow\b/iu.test(message)?'interviewTomorrow':'interview';
 if(/іспит|екзамен|\bexam\b/iu.test(message))return 'exam';
 if(/втом|бракує сил|\b(?:tired|exhausted)\b/iu.test(message))return 'rest';
 return '';
}
export function callFarewell(lang,gender,topic){
 const generic=lang==='en'?'I’m glad we got to talk.':gender==='male'?'Ще почуємось, бережи себе.':'Було тепло з тобою поговорити.';
 const uk={interviewTomorrow:'Удачі завтра на співбесіді!',interview:'Удачі на співбесіді!',exam:'Нехай іспит пройде спокійно!',rest:'Сподіваюся, вдасться трохи відпочити.'};
 const en={interviewTomorrow:'Good luck with your interview tomorrow!',interview:'Good luck with your interview!',exam:'I hope your exam goes smoothly!',rest:'I hope you get some rest.'};
 return (lang==='en'?en:uk)[topic]??generic;
}
