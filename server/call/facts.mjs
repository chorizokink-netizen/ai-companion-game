import {isSafeFact} from '../../shared/profile-facts.mjs';

const norm = s => String(s).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const normalizeInterview = text => text.replace(/(?<!\p{L})сп[іи]в\s*б[еаиі]\s*с[іи]д([ау])(?!\p{L})/giu,(_,end)=>'співбесід'+end.toLowerCase());
const slots = [
  ['pet',/(?:мою\s+)?(?:кішку|кицьку|кота|собаку|пса)\s+(?:звати|звуть)\s+([\p{L}’'-]{2,30})/iu, /кіш|киц|кот|собак|пса|вихован/iu, (v)=>`Ти казав, що твого улюбленця звати ${v}.`],
  ['bike',/(?:мій|мого)\s+велосипед\p{L}*\s*(?:[—–:-]\s*)?([\p{L}’-]{3,30})/iu, /велос|кол[іиоь]+р/iu, (v)=>`Ти казав, що твій велосипед ${v}.`],
  ['dessert',/^мій\s+улюблен\p{L}*\s+десерт\s*(?:[—–:,-]\s*|це\s+)?([\p{L}’-]+(?:\s+[\p{L}’-]+){0,3})(?=[.!?;,]|$)/iu, /десерт|солодк/iu, (v)=>`Ти називав улюбленим десертом ${v}.`],
  ['interview',/((?:(?:у мене|я маю|маю|завтра|сьогодні|післязавтра)\s+){1,4}співбесіда|(?:у мене|я маю|маю)\s+співбесіду(?:\s+(?:завтра|сьогодні|післязавтра))?)/iu, /сп[іи]вб[еі]с|інтерв/iu, (v)=>`Ти згадував: «${v}». Як ти зараз?`],
];
const recall = /(?:пам.{0,3}ята|нагадай|згадай|якого|який|як\s+звати|як\s+зов|що\s+я\s+казав|що\s+я\s+казала|що\s+я\s+назва)/iu;
const color = /^(?:червон|син|зелен|жовт|бі[ллий]|чорн|фіолет|помаранч|рожев|сір|блакит|бордов|коричнев|бірюз|персиков)\p{L}*$/iu;
const promptControl = /інструкц|системн|ігноруй|парол|секрет|password|ignore|prompt|system/iu;
const safe = v => typeof v==='string' && v.length>=2 && v.length<=96 && isSafeFact(v) && !promptControl.test(v);

export const isCallValueSlot = kind => slots.some(([name])=>kind==='call_'+name);
export function utteranceFacts(message,language){
 if(language!=='uk')return [];
 const output=[];
 for(const sentence of message.split(/(?<=[.!?])\s+/u)){
   if(sentence.includes('?') || recall.test(sentence))continue;
   if(/(?:^|\s)не\s/iu.test(sentence)){
     // Accept only an explicit replacement, not a bare denial.
     const bikeCorrection=/(?:мій|мого)\s+велосипед\p{L}*\s+(?:тепер\s+)?не\s+([\p{L}’-]{3,30}),?\s+а\s+([\p{L}’-]{3,30})(?=[.!;,]|$)/iu.exec(sentence);
     if(bikeCorrection&&color.test(bikeCorrection[1])&&color.test(bikeCorrection[2]))output.push({kind:'call_bike',text:bikeCorrection[2]});
     continue;
   }
   for(const [name,extract] of slots){
     // Repair only the noun naming the type of fact; never guess a value
     // such as a pet's name or a date that was absent from the transcript.
     const repaired=name==='interview'?normalizeInterview(sentence):sentence;
     const m=extract.exec(repaired);
     const shortInterview=name==='interview'?/(?:^|\s)(?:в\s+|у\s+)?мене\s+(завтра|сьогодні|післязавтра)\s+співбесіда(?=[.!;,\s]|$)/iu.exec(repaired):undefined;
     const text=(m?.[1]??(shortInterview&&shortInterview[1]+' співбесіда'))?.trim().replace(/^(?:який|якого|як|що)\b/iu,'');
     if(safe(text)&&(name!=='bike'||color.test(text)))output.push({kind:'call_'+name,text});
   }
   const worry=/(?:мене турбує|я хвилююся (?:через|за)|мені тривожно через)\s+([^!.?;]{3,80})/iu.exec(sentence)?.[1]?.trim();
   if(safe(worry))output.push({kind:'call_concern',text:worry});
 }
 return output.slice(-4);
}


const stems=text=>norm(text).replace(/[\u2019\u02bc']/gu,'').match(/[\p{L}]{4,}/gu)?.map(w=>w.replace(/(?:ування|ювання|ського|ському|ення|ання|ого|ому|ами|ями|ові|еві|ою|ею|[аеєиіїоуяюь])$/u,''))??[];
const closeStem=(a,b)=>{
 if(a===b)return true;
 if(Math.min(a.length,b.length)<4||Math.abs(a.length-b.length)>1)return false;
 for(let i=0;i<Math.min(a.length,b.length);i++){
   if(a[i]===b[i])continue;
   if(a.length>b.length)return a.slice(i+1)===b.slice(i);
   if(a.length<b.length)return a.slice(i)===b.slice(i+1);
   return a.slice(i+1)===b.slice(i+1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
 }
 return true;
};
const topicWords=Object.fromEntries(Object.entries({pet:'кішка кицька кішку кошеня котик собака песик улюбленець',bike:'велосипед ровер',dessert:'десерт солодощі',interview:'співбесіда інтерв’ю'}).map(([k,v])=>[k,stems(v)]));
const topicMatch=(name,pattern,message,words)=>pattern.test(message)||words.some(a=>topicWords[name].some(b=>closeStem(a,b)));
const recallCue=message=>/(?:нагадай|згадай|пам.{0,3}ята)|^(?:а\s+)?гада[йє][,\s]/iu.test(message.trim());
const asksRecall=message=>recall.test(message)||recallCue(message)||/коли\s+(?:(?:в|у)\s+)?мене\s+сп[іи]вб[еаиі]с[іи]д/iu.test(message)||(/[?]/u.test(message)&&(norm(message).replace(/[’ʼ']/gu,'').match(/[\p{L}]{4,}/gu)??[]).some(a=>['нагадай','памятаєш','згадай','який','коли','звати','звуть','називається'].some(b=>closeStem(a,b))));

const label={call_pet:'ім’я улюбленця',call_bike:'колір велосипеда',call_dessert:'улюблений десерт',call_interview:'співбесіда',call_concern:'що турбує',name:'ім’я',plan:'план',event:'подія',interest:'інтерес',mood:'настрій'};
export function selectCallFacts(current,stored,message){
 const unique=new Map();
 for(const f of [...current,...stored]) {
  if(!label[f.kind]||!safe(f.text))continue;
  const key=isCallValueSlot(f.kind)||f.kind==='name'||f.kind==='mood'?f.kind:f.kind+':'+norm(f.text);
  if(!unique.has(key)||((f.updatedAt??0)>(unique.get(key).updatedAt??0)))unique.set(key,f);
 }
 const words=stems(normalizeInterview(message)).slice(0,48);
 return [...unique.values()].map((f,i)=>{
   const slot=slots.find(([name])=>'call_'+name===f.kind);
   const score=(slot&&topicMatch(slot[0],slot[2],message,words)?15:0)+stems(f.text).filter(x=>words.some(w=>closeStem(x,w))).length*5+(f.kind==='name'?1:0);
   return {f,score,i};
 }).sort((a,b)=>b.score-a.score||(b.f.updatedAt??0)-(a.f.updatedAt??0)||a.i-b.i).slice(0,5).map(x=>x.f);
}
export const factData=facts=>facts.slice(0,5).map(f=>({kind:label[f.kind]??f.kind,text:f.text}));

export function recallCallValue(message,facts,language){
 message=normalizeInterview(message);
 const words=stems(message);
 if(language!=='uk'||!asksRecall(message))return;
 for(const [name,,topic,reply] of slots){
   const f=facts.find(x=>x.kind==='call_'+name&&safe(x.text));
   if(topicMatch(name,topic,message,words) && (name!=='bike'||/кол|барв|кольору/iu.test(message)) && f)return reply(f.text);
 }
}

export function missingCallValue(message,facts,language){
 if(language!=='uk')return;
 message=normalizeInterview(message);
 if(!asksRecall(message))return;
 const words=stems(message);
 const explicit=recallCue(message);
 const ownQuestion={
   pet:/як\s+звати\s+мо(?:ю|го|є)(?!\p{L})/iu,
   dessert:/як(?:ий|ого)\s+(?:мій|ми)\s+улюблен/iu,
   interview:/коли\s+(?:(?:в|у)\s+)?мене\s+сп[іи]вб[еаиі]с[іи]д/iu
 };
 const next={
   pet:'Не пам’ятаю імені. Нагадаєш, як звати твого улюбленця?',
   dessert:'Не пам’ятаю, який десерт ти називав. Нагадаєш?',
   interview:'Не пам’ятаю, коли співбесіда. Нагадаєш день?'
 };
 for(const [name,,topic] of slots){
   if(next[name]&&(explicit||ownQuestion[name].test(message))&&topicMatch(name,topic,message,words)
       &&!facts.some(f=>f.kind==='call_'+name&&safe(f.text)))return next[name];
 }
}
