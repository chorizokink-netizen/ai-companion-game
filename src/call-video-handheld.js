export const videoHandheldKey='tykho:video-handheld-v1';
export function readVideoHandheld(storage){
  try{return storage?.getItem(videoHandheldKey)!=='off';}catch{return true;}
}
export function saveVideoHandheld(storage,enabled){
  try{storage?.setItem(videoHandheldKey,enabled?'on':'off');}catch{}
}

// The two new photographs are offered first. The original verified frames
// keep their exact URLs so existing offline copies and fallback still work.
const selfieSceneVersions=Object.freeze({park:3,library:3,kitchen:2,window:2,street:2,cafe:2});
export const videoSelfieScenes=Object.freeze(Object.keys(selfieSceneVersions));
export const videoSelfieMaxBytes=60_000;
export function videoSelfieFiles(portrait){
  return /^(?:mira|marko)-[1-3]$/u.test(portrait)?videoSelfieScenes.map(scene=>'selfies-v'+selfieSceneVersions[scene]+'/'+portrait+'/'+scene+'.jpg'):[];
}
export function selfieOrder(count,previous=-1){
  if(count<1)return [];
  const first=(previous+1)%count;
  return Array.from({length:previous<0?count:Math.max(1,count-1)},(_,i)=>(first+i)%count);
}
