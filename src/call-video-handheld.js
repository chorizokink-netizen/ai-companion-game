export const videoHandheldKey='tykho:video-handheld-v1';
export function readVideoHandheld(storage){
  try{return storage?.getItem(videoHandheldKey)!=='off';}catch{return true;}
}
export function saveVideoHandheld(storage,enabled){
  try{storage?.setItem(videoHandheldKey,enabled?'on':'off');}catch{}
}

export const selfieLooks=Object.freeze([
  Object.freeze({id:'smile',state:'smile',seconds:.92,x:77,y:85,width:564,height:752,roll:-.031}),
  Object.freeze({id:'hello',state:'greet',seconds:.64,x:55,y:47,width:612,height:816,roll:.022}),
  Object.freeze({id:'soft',state:'empathy',seconds:1.04,x:118,y:115,width:540,height:720,roll:.012}),
]);
export function videoSelfieFiles(portrait){
  return /^(?:mira|marko)-[1-3]$/u.test(portrait)?selfieLooks.map(look=>'selfies-v1/'+portrait+'/'+look.id+'.jpg'):[];
}
export function selfieOrder(count,previous=-1){
  if(count<1)return [];
  const first=(previous+1)%count;
  return Array.from({length:previous<0?count:Math.max(1,count-1)},(_,i)=>(first+i)%count);
}
