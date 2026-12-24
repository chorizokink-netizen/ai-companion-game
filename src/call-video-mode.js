import {femalePortraitIds,ARCHIVED_MALE_IDS} from '../shared/heroine-config.mjs';
import {getEnabledCompanionSex,getEnabledPortraitIds,MARKO_ENABLED,SINGLE_MIRA_PORTRAIT} from '../shared/companions.mjs';

export const callVideoPreferenceKey='tykho:call-video-v1';
export function callVideoStorage(host=globalThis.window){
  try{return host?.localStorage??null;}catch{return null;}
}
export function webCallVideoAvailable(host=globalThis.window){
  try{return ['http:','https:'].includes(host?.location?.protocol)&&host?.Capacitor?.isNativePlatform?.()!==true;}
  catch{return false;}
}
const knownVideoFaces=Object.freeze({
  female:femalePortraitIds,
  male:ARCHIVED_MALE_IDS,
});
// Keep disabled preferences for re-enabling, but never render or request the archived cast.
export const videoFaces=Object.freeze({female:Object.freeze(getEnabledPortraitIds(knownVideoFaces.female)),...(MARKO_ENABLED?{male:knownVideoFaces.male}:{})});
const knownVideoFace=(gender,value)=>Object.hasOwn(knownVideoFaces,gender)&&knownVideoFaces[gender].includes(value)?value:'';
export const validVideoFace=(gender,value)=>Object.hasOwn(videoFaces,gender)&&videoFaces[gender].includes(value)?value:'';
const routeSex=gender=>Object.hasOwn(knownVideoFaces,gender)?getEnabledCompanionSex(gender):'';
const routeFace=face=>{
  if(!knownVideoFace('female',face)&&!knownVideoFace('male',face))return '';
  return getEnabledPortraitIds([face])[0]??videoFaces.female[0];
};
function normalized(prefs){
  return {
    enabled:SINGLE_MIRA_PORTRAIT?true:prefs?.enabled===true,
    faces:{
      female:SINGLE_MIRA_PORTRAIT||validVideoFace('female',prefs?.faces?.female),
      male:knownVideoFace('male',prefs?.faces?.male),
    }
  };
}
export function readCallVideoPrefs(storage,previousGender){
  try{
    const prefs=normalized(JSON.parse(storage?.getItem(callVideoPreferenceKey)??'null'));
    // The single-portrait release pins both fresh and returning callers to the active heroine.
    // The legacy migration still applies when the single-portrait flag is cleared.
    if(!MARKO_ENABLED&&previousGender==='male'&&!prefs.faces.female&&prefs.faces.male)
      prefs.faces.female=videoFaces.female[0];
    return prefs;
  }catch{return normalized();}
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
export const wantsCallVideo=(prefs,override)=>override!==null?override===true:!!SINGLE_MIRA_PORTRAIT||prefs?.enabled===true;
export function callVideoPortrait(prefs,override,gender,blocked=false){
  const sex=routeSex(gender);
  return wantsCallVideo(prefs,override)&&!blocked?(sex==='female'&&SINGLE_MIRA_PORTRAIT||validVideoFace(sex,prefs?.faces?.[sex])):'';
}
// The no-WebGL route is a display fallback, not a saved face/mode change.
export function noWebGLVideoPortrait(prefs,override,gender,blocked=false){
  const sex=routeSex(gender);
  if(blocked||override===false||!sex)return '';
  return validVideoFace(sex,prefs?.faces?.[sex])||videoFaces[sex][0];
}
export function callVideoUrl(face,base,href,origin,{fallback3D=false}={}){
  face=routeFace(face);
  if(!face)return null;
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
