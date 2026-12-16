import {isSafeFact} from '../../shared/profile-facts.mjs';

const norm = s => String(s).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const slots = [
  ['pet',/(?:мою\s+)?(?:кішку|кицьку|кота|собаку|пса)\s+(?:звати|звуть)\s+([\p{L}’'-]{2,30})/iu, /кіш|киц|кот|собак|пса|вихован/iu, (v)=>`Ти казав, що твого улюбленця звати ${v}.`],
  ['bike',/(?:мій|мого)\s+велосипед\p{L}*\s*(?:[—–:-]\s*)?([\p{L}’-]{3,30})/iu, /велос|кол[іиоь]+р/iu, (v)=>`Ти казав, що твій велосипед ${v}.`],
  ['dessert',/(?:мій\s+)?улюблен\p{L}*\s+десерт\s*(?:[—–:-]\s*|це\s+)?([\p{L}’-]+(?:\s+[\p{L}’-]+){0,3})(?=[.!?;,]|$)/iu, /десерт|солодк/iu, (v)=>`Ти називав улюбленим десертом ${v}.`],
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
     const m=extract.exec(sentence);
     const text=m?.[1]?.trim().replace(/^(?:який|якого|як|що)\b/iu,'');
     if(safe(text)&&(name!=='bike'||color.test(text)))output.push({kind:'call_'+name,text});
   }
   const worry=/(?:мене турбує|я хвилююся (?:через|за)|мені тривожно через)\s+([^!.?;]{3,80})/iu.exec(sentence)?.[1]?.trim();
   if(safe(worry))output.push({kind:'call_concern',text:worry});
 }
 return output.slice(-4);
}

const tokenize=text=>norm(text).match(/[\p{L}’'-]{4,}/gu)?.map(w=>w.slice(0,5))??[];
const label={call_pet:'ім’я улюбленця',call_bike:'колір велосипеда',call_dessert:'улюблений десерт',call_interview:'співбесіда',call_concern:'що турбує',name:'ім’я',plan:'план',event:'подія',interest:'інтерес',mood:'настрій'};
export function selectCallFacts(current,stored,message){
 const unique=new Map();
 for(const f of [...current,...stored]) {
  if(!label[f.kind]||!safe(f.text))continue;
  const key=isCallValueSlot(f.kind)||f.kind==='name'||f.kind==='mood'?f.kind:f.kind+':'+norm(f.text);
  if(!unique.has(key)||((f.updatedAt??0)>(unique.get(key).updatedAt??0)))unique.set(key,f);
 }
 const words=new Set(tokenize(message));
 return [...unique.values()].map((f,i)=>{
   const topic=slots.find(([name])=>'call_'+name===f.kind)?.[2];
   const score=(topic?.test(message)?15:0)+tokenize(f.text).filter(x=>words.has(x)).length*5+(f.kind==='name'?1:0);
   return {f,score,i};
 }).sort((a,b)=>b.score-a.score||(b.f.updatedAt??0)-(a.f.updatedAt??0)||a.i-b.i).slice(0,5).map(x=>x.f);
}
export const factData=facts=>facts.slice(0,5).map(f=>({kind:label[f.kind]??f.kind,text:f.text}));

export function recallCallValue(message,facts,language){
 if(language!=='uk'||!recall.test(message))return;
 for(const [name,,topic,reply] of slots){
   const f=facts.find(x=>x.kind==='call_'+name&&safe(x.text));
   if(topic.test(message) && (name!=='bike'||/кол|барв|кольору/iu.test(message)) && f)return reply(f.text);
 }
}
