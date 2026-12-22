import {ENABLED_NEURAL_PORTRAIT_IDS,MARKO_ENABLED} from '../shared/companion-roster.mjs';

export const callVideoPreferenceKey='tykho:call-video-v1';
export function callVideoStorage(host=globalThis.window){
  try{return host?.localStorage??null;}catch{return null;}
}
export function webCallVideoAvailable(host=globalThis.window){
  try{return ['http:','https:'].includes(host?.location?.protocol)&&host?.Capacitor?.isNativePlatform?.()!==true;}
  catch{return false;}
}
export const videoFaces=Object.freeze({
  female:Object.freeze(ENABLED_NEURAL_PORTRAIT_IDS.filter(id=>id.startsWith('mira-'))),
  ...(MARKO_ENABLED?{male:Object.freeze(ENABLED_NEURAL_PORTRAIT_IDS.filter(id=>id.startsWith('marko-')))}:{}),
});
export const validVideoFace=(gender,value)=>Object.hasOwn(videoFaces,gender)&&videoFaces[gender].includes(value)?value:'';
function normalized(prefs){
  return {
    enabled:prefs?.enabled===true,
    faces:{
      female:validVideoFace('female',prefs?.faces?.female),
      ...(MARKO_ENABLED?{male:validVideoFace('male',prefs?.faces?.male)}:{}),
    }
  };
}
export function readCallVideoPrefs(storage){
  try{return normalized(JSON.parse(storage?.getItem(callVideoPreferenceKey)??'null'));}
  catch{return normalized();}
}
export function saveCallVideoPrefs(storage,prefs){
  const next=normalized(prefs);
  try{
    const previous=JSON.parse(storage?.getItem(callVideoPreferenceKey)??'null');
    const pausedFace=previous?.faces?.male;
    // Do not reset the dormant face preference while saving Mira controls.
    const persisted=!MARKO_ENABLED&&/^marko-[1-3]$/u.test(pausedFace??'')?{...next,faces:{...next.faces,male:pausedFace}}:next;
    storage?.setItem(callVideoPreferenceKey,JSON.stringify(persisted));
  }catch{try{storage?.setItem(callVideoPreferenceKey,JSON.stringify(next));}catch{}}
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
// The no-WebGL route is a display fallback, not a saved face/mode change.
export function noWebGLVideoPortrait(prefs,override,gender,blocked=false){
  if(blocked||override===false||!Object.hasOwn(videoFaces,gender))return '';
  return validVideoFace(gender,prefs?.faces?.[gender])||videoFaces[gender][0];
}
export function callVideoUrl(face,base,href,origin,{fallback3D=false}={}){
  if(!validVideoFace('female',face)&&!validVideoFace('male',face))return null;
  try{
    const page=new URL(href);
    if(page.origin==='null')return null;
    const url=new URL('video-mode/?game=1&face='+face,new URL(base,page));
    if(fallback3D)url.searchParams.set('fallback','3d');
    return url.origin===(origin??page.origin)?url:null;
  }catch{return null;}
}
const bridge=Object.freeze({'tykho:video-ready':'ready','tykho:video-first-frame':'first-frame','tykho:video-settings':'settings','tykho:video-fallback':'fallback'});
export function callVideoMessage(event,frameWindow,origin){
  if(!frameWindow||!origin||origin==='null'||event?.source!==frameWindow||event.origin!==origin)return null;
  const type=event.data?.type;
  return typeof type==='string'&&Object.hasOwn(bridge,type)?bridge[type]:null;
}
// Run before the next layout is mounted, including after an iframe timeout
// when the child's preview module has not registered its own cleanup yet.
export function releaseEmbeddedVideo(frame,origin){
  const child=frame?.contentWindow;
  try{
    if(!child||!origin||origin==='null'||child.location.origin!==origin)return false;
    child.dispatchEvent(new child.Event('tykho:video-release'));
    for(const media of child.document.querySelectorAll('video,audio')){
      const loaded=media.hasAttribute('src')||media.srcObject||media.readyState;
      media.pause();
      if(!loaded)continue;
      if(media.srcObject){media.srcObject.getTracks?.().forEach(track=>track.stop());media.srcObject=null;}
      media.removeAttribute('src');
      for(const source of media.querySelectorAll('source'))source.remove();
      media.load();
    }
    performance.mark('tykho:video-released');
    return true;
  }catch{return false;}
}
export function syncVideoPause(frameWindow,origin,paused,previous){
  if(paused===previous||!frameWindow||!origin||origin==='null')return previous;
  frameWindow.postMessage({type:paused?'tykho:video-pause':'tykho:video-resume'},origin);
  return paused;
}
