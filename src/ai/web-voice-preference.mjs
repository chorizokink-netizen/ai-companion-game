export const qualityVoiceKey='tykho:quality-voice';
export function mobileWebKit(nav=globalThis.navigator){
  const ua=nav?.userAgent??'';
  return /AppleWebKit\//.test(ua)&&(/\b(iPhone|iPod|iPad)\b/.test(ua)||
    /Macintosh/.test(ua)&&nav.maxTouchPoints>1&&!/Chrome|Chromium|Edg\//.test(ua));
}
export function qualityVoiceEnabled(host=globalThis.window){
  try{return host?.localStorage?.getItem(qualityVoiceKey)==='true';}catch{return false;}
}
export function preferSystemVoice(host=globalThis.window){
  return mobileWebKit(host?.navigator);
}
export function preferPairedVoice(host=globalThis.window){
  return preferSystemVoice(host)&&qualityVoiceEnabled(host);
}
export function setQualityVoice(host,value){
  try{host?.localStorage?.setItem(qualityVoiceKey,value?'true':'false');}catch{}
}
