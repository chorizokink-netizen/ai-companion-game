export const callVideoPreferenceKey='tykho:call-video-v1';
export function callVideoStorage(host=globalThis.window){
  try{return host?.localStorage??null;}catch{return null;}
}
export function webCallVideoAvailable(host=globalThis.window){
  try{return ['http:','https:'].includes(host?.location?.protocol)&&host?.Capacitor?.isNativePlatform?.()!==true;}
  catch{return false;}
}
export const videoFaces=Object.freeze({
  female:Object.freeze(['mira-1','mira-2','mira-3']),
  male:Object.freeze(['marko-1','marko-2','marko-3']),
});
export const validVideoFace=(gender,value)=>Object.hasOwn(videoFaces,gender)&&videoFaces[gender].includes(value)?value:'';
function normalized(prefs){
  return {
    enabled:prefs?.enabled===true,
    faces:{
      female:validVideoFace('female',prefs?.faces?.female),
      male:validVideoFace('male',prefs?.faces?.male),
    }
  };
}
export function readCallVideoPrefs(storage){
  try{return normalized(JSON.parse(storage?.getItem(callVideoPreferenceKey)??'null'));}
  catch{return normalized();}
}
export function saveCallVideoPrefs(storage,prefs){
  const next=normalized(prefs);
  try{storage?.setItem(callVideoPreferenceKey,JSON.stringify(next));}catch{}
  return next;
}
export function readCallVideoOverride(search=''){
  const value=new URLSearchParams(search).get('video');
  return value==='1'?true:value==='0'?false:null;
}
export const wantsCallVideo=(prefs,override)=>override!==null?override===true:prefs?.enabled===true;
export function callVideoPortrait(prefs,override,gender,blocked=false){
  return wantsCallVideo(prefs,override)&&!blocked?validVideoFace(gender,prefs?.faces?.[gender]):'';
}
export function callVideoUrl(face,base,href,origin){
  if(!validVideoFace('female',face)&&!validVideoFace('male',face))return null;
  try{
    const page=new URL(href);
    if(page.origin==='null')return null;
    const url=new URL('video-mode/?game=1&face='+face,new URL(base,page));
    return url.origin===(origin??page.origin)?url:null;
  }catch{return null;}
}
const bridge=Object.freeze({'tykho:video-ready':'ready','tykho:video-settings':'settings','tykho:video-fallback':'fallback'});
export function callVideoMessage(event,frameWindow,origin){
  if(!frameWindow||!origin||origin==='null'||event?.source!==frameWindow||event.origin!==origin)return null;
  const type=event.data?.type;
  return typeof type==='string'&&Object.hasOwn(bridge,type)?bridge[type]:null;
}
export function syncVideoPause(frameWindow,origin,paused,previous){
  if(paused===previous||!frameWindow||!origin||origin==='null')return previous;
  frameWindow.postMessage({type:paused?'tykho:video-pause':'tykho:video-resume'},origin);
  return paused;
}
