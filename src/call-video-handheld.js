import {isKnownPortrait} from '../shared/heroine-config.mjs';
export const videoHandheldKey='tykho:video-handheld-v1';
export function readVideoHandheld(storage){
  try{return storage?.getItem(videoHandheldKey)!=='off';}catch{return true;}
}
export function saveVideoHandheld(storage,enabled){
  try{storage?.setItem(videoHandheldKey,enabled?'on':'off');}catch{}
}

// Keep the verified URLs and order of all previous photographs. Put new
// frames after them so the generic rotation and existing cache still work.
const selfieSceneVersions=Object.freeze({
  park:3,library:3,kitchen:2,window:2,street:2,cafe:2,
  'cafe-new':4,'evening-street':4,office:4,gym:4,
});
const selfiePhotoPlaces=Object.freeze({'cafe-new':'cafe'});
export const videoSelfieScenes=Object.freeze(Object.keys(selfieSceneVersions));
export const videoSelfieMaxBytes=60_000;
export function videoSelfieFiles(portrait){
  return isKnownPortrait(portrait)?videoSelfieScenes.map(scene=>'selfies-v'+selfieSceneVersions[scene]+'/'+portrait+'/'+(selfiePhotoPlaces[scene]??scene)+'.jpg'):[];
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
  'evening-street':/(?<!\p{L})(?:вечірн(?:я|ій|ю|ьої|ьою)\s+вулиц(?:я|і|ю|ею)|(?:evening|nighttime)\s+street|street\s+(?:at\s+night|in\s+the\s+evening|after\s+dark)|wieczorn(?:a|ej|ą|e)\s+ulic(?:a|y|ę|ą)|ulic(?:a|y|ę|ą)\s+wieczorem)(?!\p{L})/iu,
  office:/(?<!\p{L})(?:офіс(?:і|у|ом|а)?|office|biur(?:o|a|ze|em))(?!\p{L})/iu,
  gym:/(?<!\p{L})(?:спортзал(?:і|у|ом)?|тренажерн(?:ий|ому|ій|ого)\s+зал(?:і|у|ом)?|gym|fitness\s+studio|siłowni(?:a|ę|ą)?)(?!\p{L})/iu,
  street:/(?<!\p{L})(?:вулиц(?:я|і|ю|ею)|street|ulic(?:a|y|ę|ą)|ulicy)(?!\p{L})/iu,
  cafe:/(?<!\p{L})(?:кафе|кав[’'ʼ]?ярн(?:я|і|ю|ею)|caf[eé]|coffee shop|kawiarni(?:a|ę|ą)?)(?!\p{L})/iu,
});
const noScene=/(?:^|[\s,])(?:не(?: (?:з|із|зі|у|в|біля|на))?|not(?: (?:in|at|from|by|on))?(?: the)?|nie(?: (?:z|w|na|przy))?)\s+$/iu;
export function selfiePlaceRequest(input){
  const text=String(input??'').normalize('NFKC').trim();
  if(!text||text.length>220)return null;
  const include=new Set(),exclude=new Set();
  const mentions=[];
  for(const [scene,re] of Object.entries(sceneNames)){
    for(const match of text.matchAll(new RegExp(re.source,re.flags+'g'))){
      mentions.push({scene,start:match.index,end:match.index+match[0].length});
    }
  }
  // Prefer one specific phrase such as "evening street" over its
  // nested "street", but keep separately requested/denied alternatives.
  const longestFirst=mentions.sort((a,b)=>(b.end-b.start)-(a.end-a.start)||a.start-b.start);
  const selected=[];
  for(const hit of longestFirst)if(!selected.some(other=>hit.start<other.end&&other.start<hit.end))selected.push(hit);
  for(const {scene,start} of selected){
    const negated=noScene.test(text.slice(0,start));
    (negated?exclude:include).add(scene);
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
  const place=i=>selfiePhotoPlaces[videoSelfieScenes[i]]??videoSelfieScenes[i];
  const matches=(names,scene)=>names.has(scene)||(scene==='evening-street'&&names.has('street'));
  const requested=new Set(allow);
  const allowed=i=>!matches(deny,place(i))&&(!allow.length||matches(requested,place(i)));
  const order=selfieOrder(files.length,previous).filter(allowed);
  // An explicit choice can repeat intentionally, but generic requests don't.
  if(allow.length&&previous>=0&&previous<files.length&&allowed(previous)&&!order.includes(previous))order.push(previous);
  return order;
}
