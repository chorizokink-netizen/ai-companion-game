export const videoHandheldKey='tykho:video-handheld-v1';
export function readVideoHandheld(storage){
  try{return storage?.getItem(videoHandheldKey)!=='off';}catch{return true;}
}
export function saveVideoHandheld(storage,enabled){
  try{storage?.setItem(videoHandheldKey,enabled?'on':'off');}catch{}
}

export const videoSelfieScenes=Object.freeze(['kitchen','window','street','cafe']);
export const videoSelfieMaxBytes=60_000;
export function videoSelfieFiles(portrait){
  return /^(?:mira|marko)-[1-3]$/u.test(portrait)?videoSelfieScenes.map(scene=>'selfies-v2/'+portrait+'/'+scene+'.jpg'):[];
}
export function selfieOrder(count,previous=-1){
  if(count<1)return [];
  const first=(previous+1)%count;
  return Array.from({length:previous<0?count:Math.max(1,count-1)},(_,i)=>(first+i)%count);
}
