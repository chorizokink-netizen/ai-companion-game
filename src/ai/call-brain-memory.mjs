import {browserCallFact} from '../../shared/call-life.mjs';
import {isSafeFact} from '../../shared/profile-facts.mjs';
import {factData,missingCallValue,recallCallValue,recallRecentDetail,selectCallFacts,utteranceFacts} from '../../server/call/facts.mjs';

export const brainMemorySlot='tykho:local-brain-facts-v1';
export const brainMemoryPreference='tykho:local-brain-remember-v1';
const maxFacts=12,week=7*86400_000;
const allowed=new Set(['call_pet','call_bike','call_dessert','call_interview','event','plan','interest']);
const safe=fact=>!!fact&&allowed.has(fact.kind)&&typeof fact.text==='string'&&fact.text.length>=2&&fact.text.length<=96&&
 isSafeFact(fact.text)&&!/[<>@\p{N}]|паспорт|парол|секрет|діагноз|хвороб|телефон|адрес|системн|інструкц/iu.test(fact.text);
const key=fact=>fact.kind.startsWith('call_')?fact.kind:fact.kind+':'+fact.text.toLocaleLowerCase('uk');

export function recentBrainFacts(values,now=Date.now()){
 if(!Array.isArray(values))return [];
 const all=values.filter(fact=>safe(fact)&&Number.isFinite(fact.updatedAt)&&fact.updatedAt<=now&&now-fact.updatedAt<=week)
  .sort((a,b)=>b.updatedAt-a.updatedAt);
 const keys=new Set();
 return all.filter(fact=>{const id=key(fact);if(keys.has(id))return false;keys.add(id);return true;}).slice(0,maxFacts)
  .map(({kind,text,updatedAt})=>({kind,text,updatedAt}));
}
export function brainFactsFrom(phrase,now=Date.now()){
 if(/[?«“„"]|(?:^|\s)ніби\s/iu.test(phrase))return [];
 const special=utteranceFacts(phrase,'uk');
 const generic=browserCallFact(phrase,now);
 return [...special,...(!special.length&&generic?.kind==='event'&&!/(?:^|\s)не\s/iu.test(phrase)?[generic]:[])]
  .filter(safe).map(({kind,text})=>({kind,text,updatedAt:now}));
}
export function readBrainFacts(store,now=Date.now()){
 try{return recentBrainFacts(JSON.parse(store?.getItem(brainMemorySlot)??'[]'),now)}catch{return []}
}
export function rememberBrainFacts(store,facts,now=Date.now()){
 try{store?.setItem(brainMemorySlot,JSON.stringify(recentBrainFacts(facts,now)))}catch{}
}
export function selectedBrainFacts(facts,phrase,now=Date.now()){
 return selectCallFacts([],recentBrainFacts(facts,now),phrase);
}
export function brainFactPrompt(selected){return factData(selected)}
export function recallBrainFact(phrase,selected){
 return recallCallValue(phrase,selected,'uk')||missingCallValue(phrase,selected,'uk')||recallRecentDetail(phrase,selected,'uk')||'';
}
