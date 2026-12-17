import {isSafeFact} from '../../shared/profile-facts.mjs';

const norm = s => String(s).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
const interviewWord = /(?<!\p{L})сп[іи]в\s*б[еаиі](?:з(?=\s))?\s*с[іи]?д[ауиі](?!\p{L})/giu;
const normalizeInterview = text => text.replace(interviewWord,raw=>'співбесід'+(raw.at(-1).toLowerCase()==='у'?'у':'а'));
const slots = [
  ['pet',/^\s*(?:(?:а|і|тепер)\s+)*(?:(?:мою\s+(?:кішку|кицьку|собаку))|(?:мого\s+(?:кота|пса)))\s+(?:звати|звуть)\s+([\p{L}’'-]{2,30})(?=[\s.!;,]|$)/iu, /кіш|киц|кот|собак|пса|вихован/iu, (v)=>`Ти казав, що твого улюбленця звати ${v}.`],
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
     if(safe(text)&&(name!=='bike'||color.test(text))){
       const rawNoun=name==='interview'?[...sentence.matchAll(interviewWord)][0]?.[0]:undefined;
       const original=rawNoun?text.replace(/співбесід[ау]/u,()=>rawNoun):text;
       output.push({kind:'call_'+name,text,...(original!==text&&safe(original)?{original}:{})});
     }
   }
   const worry=/(?:мене турбує|я хвилююся (?:через|за)|мені тривожно через)\s+([^!.?;]{3,80})/iu.exec(sentence)?.[1]?.trim();
   if(safe(worry))output.push({kind:'call_concern',text:worry});
 }
 return output.slice(-4);
}


const stems=text=>norm(text).replace(/[\u2019\u02bc']/gu,'').match(/[\p{L}]{4,}/gu)?.map(w=>w.replace(/(?:ування|ювання|ського|ському|ення|ання|ого|ому|ами|ями|ові|еві|ою|ею|[аеєиіїоуяюь])$/u,''))??[];
// Restricted Damerau–Levenshtein: a swapped adjacent pair is one ASR error.
export const LEMMA_MATCH_THRESHOLD = 0.7;
export function lemmaSimilarity(a,b) {
 if (a===b) return 1;
 const longer=Math.max(a.length,b.length);
 if (Math.min(a.length,b.length)<4 || longer>48) return 0;
 let prevPrev, prev=Array.from({length:b.length+1},(_,j)=>j);
 for(let i=1;i<=a.length;i++){
   const row=[i];
   for(let j=1;j<=b.length;j++){
     row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
     if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]) row[j]=Math.min(row[j],prevPrev[j-2]+1);
   }
   [prevPrev,prev]=[prev,row];
 }
 return (longer-prev[b.length])/longer;
}
const lexicalMatch=(a,b)=>lemmaSimilarity(a,b)>=LEMMA_MATCH_THRESHOLD;
// Bounded lexical matching: no network or model call, and no guessing stored values.
const alias = new Map([
 ['співбесід','співбесіда'],['інтерв','співбесіда'],
 ['кішк','кішка'],['кішку','кішка'],['кицьк','кішка'],['кошен','кішка'],
 ['десерт','десерт'],['велосипед','велосипед']
]);
const lemmaWords=text=>stems(normalizeInterview(text)).map(x=>alias.get(x)??x);
export const factLemma=text=>[...new Set(lemmaWords(text))].slice(0,20).join(' ');
const topicWords=Object.fromEntries(Object.entries({pet:'кішка кицька кішку кошеня котик собака песик улюбленець',bike:'велосипед ровер',dessert:'десерт солодощі',interview:'співбесіда інтерв’ю'}).map(([k,v])=>[k,[...new Set([...stems(v),...lemmaWords(v)])]]));
const topicMatch=(name,pattern,message,words)=>pattern.test(message)||words.some(a=>topicWords[name].some(b=>lexicalMatch(a,b)));
const spokenSlots=(message,words)=>{
 const named=slots.filter(([, , pattern])=>pattern.test(message));
 if(named.length) return named.length===1?named:[];
 const fuzzy=slots.filter(([name,,pattern])=>topicMatch(name,pattern,message,words));
 return fuzzy.length===1?fuzzy:[];
};
const recallCue=message=>/(?:нагадай|згадай|пам.{0,3}ята)|^(?:а\s+)?гада[йє][,\s]/iu.test(message.trim());
const asksRecall=message=>recall.test(message)||recallCue(message)||/коли\s+(?:(?:в|у)\s+)?мене\s+сп[іи]вб[еаиі]с[іи]д/iu.test(message)||(/[?]/u.test(message)&&(norm(message).replace(/[’ʼ']/gu,'').match(/[\p{L}]{4,}/gu)??[]).some(a=>['нагадай','памятаєш','згадай','який','коли','звати','звуть','називається'].some(b=>lexicalMatch(a,b))));

const label={call_pet:'ім’я улюбленця',call_bike:'колір велосипеда',call_dessert:'улюблений десерт',call_interview:'співбесіда',call_concern:'що турбує',name:'ім’я',plan:'план',event:'подія',interest:'інтерес',mood:'настрій'};
export function selectCallFacts(current,stored,message){
 const unique=new Map();
 for(const f of [...current,...stored]) {
  if(!label[f.kind]||!safe(f.text))continue;
  const key=isCallValueSlot(f.kind)||f.kind==='name'||f.kind==='mood'?f.kind:f.kind+':'+norm(f.text);
  if(!unique.has(key)||((f.updatedAt??0)>(unique.get(key).updatedAt??0)))unique.set(key,f);
 }
 const words=lemmaWords(message).slice(0,48);
 return [...unique.values()].map((f,i)=>{
   const slot=slots.find(([name])=>'call_'+name===f.kind);
   const score=(slot&&topicMatch(slot[0],slot[2],message,words)?15:0)+(f.lemma||factLemma(f.text)).split(' ').filter(Boolean).reduce((n,x)=>n+(words.includes(x)?6:words.some(w=>lexicalMatch(x,w))?3:0),0)+(f.kind==='name'?1:0);
   return {f,score,i};
 }).sort((a,b)=>b.score-a.score||(b.f.updatedAt??0)-(a.f.updatedAt??0)||a.i-b.i).slice(0,5).map(x=>x.f);
}
// Pin a genuinely related event, plan, or concern. Never nudge based on age alone.
const weakWords=new Set('мене мною мене моїй хочу план планую дума думати зустрінуся говорив сьогодн завтра післязавтра тепер буде було подобаєтьс дуже через трох хвилююс улюблен'.split(' '));
const meaningful=text=>lemmaWords(text).filter(w=>w.length>=4&&!weakWords.has(w));
export function memoryFocus(facts,message,history){
 const query=meaningful(message);
 const recent=history.filter(x=>x.role==='assistant').slice(-2).flatMap(x=>meaningful(x.content));
 const important=new Set(['call_interview','event','plan','call_concern']);
 for(const f of facts){
  if(!important.has(f.kind)||!safe(f.text))continue;
  const words=meaningful(f.text);
  if(words.some(x=>query.some(w=>lexicalMatch(w,x)))&&!words.some(x=>recent.some(w=>lexicalMatch(w,x))))return {kind:label[f.kind],text:f.text};
 }
}
export function memoryNeedsDetail(focus,response,message){
 if(!focus)return false;
 const source=lemmaWords(focus.text);
 const query=lemmaWords(message);
 const distinctive=source.filter(w=>w.length>=4&&!query.some(q=>lexicalMatch(q,w))&&!/^(?:планую|маю|турбує|хвилююс|сьоген|було)$/u.test(w));
 const expected=distinctive.length?distinctive:meaningful(focus.text);
 const spoken=lemmaWords(response);
 return expected.length>0&&!expected.some(x=>spoken.some(w=>lexicalMatch(x,w)));
}
export const factData=facts=>facts.slice(0,5).filter(f=>label[f.kind]&&safe(f.text)).map(f=>({topic:label[f.kind],said:f.text}));
const generalRecall=/^(?:(?:а|і)\s+)?(?:що\s+(?:ми\s+(?:обговорювали|говорили)|я\s+(?:казав|казала|тобі розповідав|тобі розповідала))|про що ми говорили|що ти пам[’'ʼ]?ятаєш)(?:\s+(?:раніше|сьогодні))?[.!?\s]*$/iu;
export function recallRecentDetail(message,facts,language){
 if(language!=='uk'||!generalRecall.test(message.trim()))return;
 const [latest]=facts.filter(f=>label[f.kind]&&safe(f.text)&&f.kind!=='name'&&f.kind!=='mood')
   .sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0));
 if(latest)return `Ти згадував чи згадувала: «${latest.text.replace(/[«»]/gu,'')}».`;
}

export function recallCallValue(message,facts,language){
 message=normalizeInterview(message);
 const words=[...lemmaWords(message),...stems(message)];
 if(language!=='uk'||!asksRecall(message))return;
 for(const [name,,topic,reply] of spokenSlots(message,words)){
   const f=facts.find(x=>x.kind==='call_'+name&&safe(x.text));
   if(topicMatch(name,topic,message,words) && (name!=='bike'||/кол|барв|кольору/iu.test(message)) && f)return reply(f.text);
 }
}

// The fallback asks a clarification for a plausible ASR question, not a guessed value.
// Require both a tight question pattern and missing reliable memory.
const noisyRecallQuestion={
 pet:/як\s+з\s*ва\s*ти\s*м[оу]ю\s+[\p{L}]+\?/iu,
 dessert:/(?<!\p{L})якими\s+улюблений\s+десерт(?!\p{L})/iu
};
export function missingCallValue(message,facts,language){
 if(language!=='uk')return;
 message=normalizeInterview(message);
 const noisy=Object.entries(noisyRecallQuestion).find(([,pattern])=>pattern.test(message))?.[0];
 if(!asksRecall(message)&&!noisy)return;
 const words=[...lemmaWords(message),...stems(message)];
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
 for(const [name,,topic] of spokenSlots(message,words)){
   if(next[name]&&(explicit||noisy===name||ownQuestion[name].test(message))&&topicMatch(name,topic,message,words)
       &&!facts.some(f=>f.kind==='call_'+name&&safe(f.text)))return next[name];
 }
}
