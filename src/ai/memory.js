import {extractProfile,isProfileKind,isSafeFact,profileKinds} from '../../shared/profile-facts.mjs';

export const defaultMemory=()=>({name:'',profile:{},facts:[]});
const labels={name:'Ім’я',age:'Вік',city:'Місто',birthday:'День народження',occupation:'Професія'};

export function normalizeMemory(raw){
  const name=typeof raw?.name==='string'?raw.name:'';
  const profile=Object.fromEntries(profileKinds.filter(k=>k!=='name'&&typeof raw?.profile?.[k]==='string'&&raw.profile[k]).map(k=>[k,raw.profile[k]]));
  const facts=(Array.isArray(raw?.facts)?raw.facts:[]).filter(f=>typeof f==='string'&&isSafeFact(f)&&!extractProfile(f).length);
  const pending=(Array.isArray(raw?.pending)?raw.pending:[]).filter(k=>isProfileKind(k)&&(k==='name'?name:profile[k]));
  return {name,profile,facts,...(pending.length?{pending:[...new Set(pending)]}:{})};
}

export function updateProfile(memory,text,{offline=false}={}){
  const next=normalizeMemory(memory);
  const pending=new Set(next.pending);
  for(const fact of extractProfile(text)){
    if(fact.kind==='name')next.name=fact.text;
    else next.profile[fact.kind]=fact.text;
    if(offline)pending.add(fact.kind);else pending.delete(fact.kind);
  }
  if(pending.size)next.pending=[...pending];else delete next.pending;
  return next;
}

export function updateMemory(memory,text){
  const next=updateProfile(memory,text,{offline:true});
  if(extractProfile(text).length)return next;
  const fact=text.match(/(?:запам[’'ʼ]?ятай[:,]?\s*(?:що\s+)?|remember[:,]?\s*(?:that\s+)?|я\s+(?:люблю|обожнюю|захоплююсь)\s+|i\s+(?:really\s+)?(?:like|love|enjoy)\s+|(?:ja\s+)?lubię\s+|interesuję się\s+)([^!?\n.]{2,130})/iu)?.[1]?.trim();
  if(fact&&isSafeFact(fact)&&!extractProfile(fact).length)next.facts=[...new Set([...next.facts,fact])].slice(-12);
  return next;
}

export function forgetLocal(memory,id){
  const next=normalizeMemory(memory);
  if(id==='name')next.name='';
  else if(isProfileKind(id))delete next.profile[id];
  else next.facts=next.facts.filter((_,index)=>String(index)!==String(id));
  if(next.pending){next.pending=next.pending.filter(k=>k!==id);if(!next.pending.length)delete next.pending}
  return next;
}

export function memoryRows(memory,remoteFacts,t = value=>value){
  const label=(kind,text)=>t(labels[kind])+': '+text;
  const next=normalizeMemory(memory);
  const remoteSlots=new Set();
  const localSlots={name:next.name,...next.profile};
  const remote=remoteFacts.flatMap(fact=>{
    if(isProfileKind(fact.kind)){
      if(remoteSlots.has(fact.kind))return [];
      remoteSlots.add(fact.kind);
      if(next.pending?.includes(fact.kind))return [{...fact,scope:'remote',source:'local',text:label(fact.kind,localSlots[fact.kind])}];
      return [{...fact,scope:'remote',text:label(fact.kind,fact.text)}];
    }
    return [{...fact,scope:'remote'}];
  });
  const profile=profileKinds.filter(kind=>localSlots[kind]&&!remoteSlots.has(kind)).map(kind=>({id:kind,kind,scope:'local',text:label(kind,localSlots[kind])}));
  return [...remote,...profile,...next.facts.map((text,index)=>({id:String(index),scope:'local',text}))];
}
