import {isKnownPortrait} from '../shared/heroine-config.mjs';
import {selfieOrder,selfiePlaceRequest} from './call-video-handheld.js';

export const continuityPlaces=Object.freeze(['park','library','kitchen','window','street','cafe','office','gym']);
const times=Object.freeze(['day','dusk']);
const timeQualifiers=Object.freeze({
  dusk:/(?<!\p{L})(?:ввечері|увечері|після\s+заходу\s+сонця|вночі|at\s+night|in\s+the\s+evening|after\s+(?:dark|sunset)|evening(?=\s+photo)|wieczorem|po\s+zmroku|w\s+nocy)(?!\p{L})/giu,
  day:/(?<!\p{L})(?:вдень|удень|денн(?:е|ий|а)\s+(?:селфі|фото)|(?:during\s+the\s+day|in\s+daylight|daytime)|w\s+dzień|za\s+dnia)(?!\p{L})/giu,
});
const negatedTime=/(?:^|[\s,])(?:не|not|nie)\s+$/iu;
const normalizeTime=time=>time==='dusk'?'dusk':'day';

export function continuitySelfieFiles(portrait,time){
  if(!isKnownPortrait(portrait))return [];
  return (time===undefined?times:[normalizeTime(time)]).flatMap(period=>
    continuityPlaces.map(place=>'selfies-v5/'+portrait+'/'+period+'-'+place+'.jpg'));
}

export function continuitySelfieRequest(input){
  const text=String(input??'').normalize('NFKC').trim();
  if(!text||text.length>220)return null;
  const place=selfiePlaceRequest(text);
  const agree=new Set(),deny=new Set();
  for(const [time,re] of Object.entries(timeQualifiers)){
    for(const hit of text.matchAll(re)){
      (negatedTime.test(text.slice(0,hit.index))?deny:agree).add(time);
    }
  }
  if(place?.include.includes('evening-street'))agree.add('dusk');
  const change=times.filter(time=>agree.has(time)&&!deny.has(time));
  if(!place&&!agree.size&&!deny.size)return null;
  return {include:place?.include??[],exclude:place?.exclude??[],
    time:change.length===1?change[0]:null,
    // Handle "not at night" without pretending that an unrelated phrase
    // requested a new time. A denied evening street is just a place filter.
    deniedTimes:[...deny],conflictingTimes:agree.size>0&&change.length!==1};
}

export function orderedContinuitySelfies(portrait,continuity,request=null){
  if(!isKnownPortrait(portrait)||request?.conflictingTimes)return [];
  const previousTime=normalizeTime(continuity?.time);
  const unavailable=new Set(request?.deniedTimes??[]);
  let time=request?.time??previousTime;
  if(unavailable.has(time))time=times.find(period=>!unavailable.has(period));
  if(!times.includes(time))return [];
  const include=new Set(request?.include??[]),exclude=new Set(request?.exclude??[]);
  const matches=(names,place)=>names.has(place)||(time==='dusk'&&place==='street'&&names.has('evening-street'));
  const allowed=i=>!matches(exclude,continuityPlaces[i])&&(!include.size||matches(include,continuityPlaces[i]));
  const previous=time===previousTime&&continuityPlaces.includes(continuity?.scene)
    ?continuityPlaces.indexOf(continuity.scene):-1;
  const order=selfieOrder(continuityPlaces.length,previous).filter(allowed);
  if(include.size&&previous>=0&&allowed(previous)&&!order.includes(previous))order.push(previous);
  const files=continuitySelfieFiles(portrait,time);
  // Never fall back to another time, outfit, hairstyle, or requested place.
  return order.map(i=>({file:files[i],time,scene:continuityPlaces[i]}));
}
