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

// Called only for affirmative requests already classified as selfies.
// Use exact word forms so "park" cannot match "parking" and "cafe" cannot
// accidentally select a location mentioned in unrelated words.
const sceneNames=Object.freeze({
  park:/(?<!\p{L})(?:парк(?:у|ом|ові)?|парці|park(?:u|iem)?)(?!\p{L})/iu,
  library:/(?<!\p{L})(?:бібліотек(?:а|и|у|ою)|бібліотеці|library|bibliotek(?:a|i|ę|ą)|bibliotece)(?!\p{L})/iu,
  kitchen:/(?<!\p{L})(?:кухн(?:я|і|ю|ею)|kitchen|kuchni(?:a|ę|ą)?)(?!\p{L})/iu,
  window:/(?<!\p{L})(?:вікн(?:о|а|і|ом)|window|okn(?:o|a|ie|em)|oknie)(?!\p{L})/iu,
  street:/(?<!\p{L})(?:вулиц(?:я|і|ю|ею)|street|ulic(?:a|y|ę|ą)|ulicy)(?!\p{L})/iu,
  cafe:/(?<!\p{L})(?:кафе|кав[’'ʼ]?ярн(?:я|і|ю|ею)|caf[eé]|coffee shop|kawiarni(?:a|ę|ą)?)(?!\p{L})/iu,
});
const noScene=/(?:^|[\s,])(?:не(?: (?:з|із|зі|у|в|біля|на))?|not(?: (?:in|at|from|by))?(?: the)?|nie(?: (?:z|w|na|przy))?)\s+$/iu;
export function selfiePlaceRequest(input){
  const text=String(input??'').normalize('NFKC').trim();
  if(!text||text.length>220)return null;
  const include=new Set(),exclude=new Set();
  for(const scene of videoSelfieScenes){
    const re=sceneNames[scene];
    for(const match of text.matchAll(new RegExp(re.source,re.flags+'g'))){
      const negated=noScene.test(text.slice(0,match.index));
      (negated?exclude:include).add(scene);
    }
  }
  if(!include.size&&!exclude.size)return null;
  return {include:[...include],exclude:[...exclude]};
}
export function orderedVideoSelfies(portrait,previous=-1,request=null){
  const files=videoSelfieFiles(portrait);
  if(!request)return selfieOrder(files.length,previous);
  const allow=Array.isArray(request.include)?request.include:[];
  const deny=new Set(Array.isArray(request.exclude)?request.exclude:[]);
  // Keep the entire rotation when there is no positive constraint, but never
  // substitute an unrequested location nor select a specifically excluded one.
  const allowed=i=>!deny.has(videoSelfieScenes[i])&&(!allow.length||allow.includes(videoSelfieScenes[i]));
  const order=selfieOrder(files.length,previous).filter(allowed);
  // An explicit choice can repeat intentionally, but generic requests don't.
  if(allow.length&&previous>=0&&previous<files.length&&allowed(previous)&&!order.includes(previous))order.push(previous);
  return order;
}
