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
// Public calls always start with a photo-real face, including migrated opt-out preferences.
export const realCallLaunch=(search='')=>readCallVideoOverride(search)!==false&&!new URLSearchParams(search).has('call-review');
export function realCallPortrait(prefs,gender,blocked=false){
  return !blocked&&Object.hasOwn(videoFaces,gender)?validVideoFace(gender,prefs?.faces?.[gender])||videoFaces[gender][0]:'';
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
export function realCallPosterUrl(face,base,href){
  if(!validVideoFace('female',face)&&!validVideoFace('male',face))return '';
  try{return new URL('video-mode/portraits-v8/'+face+'.webp',new URL(base,href)).href;}catch{return '';}
}
export function callVideoUrl(face,base,href,origin,{fallback3D=false,real=false,lang='uk'}={}){
  if(!validVideoFace('female',face)&&!validVideoFace('male',face))return null;
  try{
    const page=new URL(href);
    if(page.origin==='null')return null;
    const url=new URL('video-mode/'+(real?'v8.html':'')+'?game=1&face='+face,new URL(base,page));
    if(fallback3D)url.searchParams.set('fallback','3d');
    if(real){url.searchParams.set('real','1');url.searchParams.set('lang',['uk','pl','en'].includes(lang)?lang:'uk');}
    return url.origin===(origin??page.origin)?url:null;
  }catch{return null;}
}
const bridge=Object.freeze({'tykho:video-ready':'ready','tykho:video-first-frame':'first-frame','tykho:video-settings':'settings','tykho:video-answered':'answered','tykho:video-locked':'locked','tykho:video-companions':'companions','tykho:video-fallback':'fallback'});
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
