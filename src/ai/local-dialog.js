import topics from './local-dialog/topics.json' with {type:'json'};
import {browserCallFact,callReaction,recallCallFact,requestsQuiet} from '../../shared/call-life.mjs';
import {extractProfile,isNameQuestion,isSafeFact} from '../../shared/profile-facts.mjs';

export const localNameSlot='tykho:local-dialog-name';
const cleanName=/^\p{L}[\p{L}\p{M}’'ʼ-]{0,31}$/u;
const notName=/^(?:так|ні|ок|норм|добре|нормально|чудово|погано|привіт|дякую|бувай|тиша|гаразд|слухай|звісно|авжеж|стоп|ніяк|можливо|мабуть|[ауі])$/iu;
const normalize=text=>text.normalize('NFKC').toLocaleLowerCase('uk').replace(/[’'ʼ`]/g,'ʼ').replace(/[^\p{L}\p{M}ʼ-]+/gu,' ').trim();
const index=topics.map(topic=>({...topic,stems:[...new Set(topic.keywords.map(normalize).filter(Boolean))]}));
const defaults={
 mira:{unknown:['Я слухаю. Можеш розповісти трохи більше?','Що в цьому для тебе найважливіше?','Хочеш почати з того, як усе було?'],idle:['Як тобі цей вечір?','Є щось, що сьогодні приємно здивувало?','Про яку дрібницю тобі приємно згадати?'],quiet:['Добре, побудьмо тихо.','Звісно, можна без слів.']},
 marko:{unknown:['Тут я трохи загубив нитку. Підхопиш?','Дай мені ще одну підказку. З чого все почалося?','Я вже заінтригований. Що було далі?'],idle:['Якби цей вечір мав саундтрек, що б зараз грало?','Що сьогодні було краще, ніж ти очікував?','Що обираєш: дивне питання чи розмову про їжу?'],quiet:['Домовились, без слів.','Гаразд, тиша теж хороший план.']}
};
const validName=value=>typeof value==='string'&&cleanName.test(value)&&!notName.test(value)&&isSafeFact(value);
const formalName=value=>value[0].toLocaleUpperCase('uk')+value.slice(1);
export function createLocalDialogue(gender,storage,enabled=true){
 const cast=gender==='male'?'marko':'mira',copy=defaults[cast],position=new Map();
 let name='',asking=false,last='',detail=null,lastTopic=null;
 if(enabled)try{const saved=storage?.getItem(localNameSlot);if(validName(saved))name=saved}catch{}
 const choose=(key,lines)=>{
   let counter=position.get(key)??0;
   let line=lines[counter++%lines.length];
   if(line===last&&lines.length>1)line=lines[counter++%lines.length];
   position.set(key,counter);return line;
 };
 const respond=(text,mood='neutral',gesture='nod',humor=false)=>{
   mood=({warm:'neutral',thoughtful:'thinking',concerned:'sad'})[mood]??mood;
   gesture=({tilt:'shrug',smile:'nod'})[gesture]??gesture;
   last=text;return {text,reaction:{mood,gesture,...(humor?{humor}: {})}};
 };
 // Ukrainian “робота” can mean work or the object form of “робот”.
 const workForms=/^(?:робота|роботи|роботі|роботу|роботою|робіт|роботам|роботами|роботах|робоч\p{L}*)$/u;
 const robotContext=/^(?:зібра|збудува|змайструва|сконструюва|запрограмува|полагоди|побачи|купив|купила)/u;
 const match=phrase=>{
   const words=normalize(phrase).split(' ');
   const scores=index.map(topic=>[topic,topic.stems.reduce((sum,stem)=>{
     const parts=stem.split(' ');
     const matched=topic.id==='work'&&stem==='робота'
       ?words.some((word,i)=>workForms.test(word)&&!(word==='робота'&&words.slice(Math.max(0,i-3),i).some(previous=>robotContext.test(previous))))
       :words.some((_,i)=>parts.every((part,j)=>words[i+j]?.startsWith(part)));
     return sum+(matched?(parts.length>1?12:Math.min(stem.length,8)):0);
   },0)]);
   const [winner]=scores.reduce((best,item)=>item[1]>best[1]?item:best,[null,0]);
   // A pet named as the subject of sleeping isn't the caller's insomnia.
   if(winner?.id==='sleep'){
     const pet=scores.find(([topic,score])=>score>0&&(topic.id==='cats'||topic.id==='dogs'));
     if(pet&&words.some((word,i)=>/^(?:кіт|котик|кошеня|киця|пес|собака|цуценя)$/u.test(word)&&
       words.slice(i+1,i+4).some(next=>/^(?:заснув|заснула|заснуло|засинає|спить|поспав|поспала)$/u.test(next))))return pet[0];
   }
   return winner;
 };
 const recall=()=>{
   if(!detail)return '';
   if(detail.kind==='event')return 'Ти казав чи казала: «'+detail.text+'». Щось змінилося відтоді?';
   return recallCallFact(detail,'uk')?.replace(/^Привіт! /u,'')??'';
 };
 return {
   profile(){return {name,awaitingName:asking}},
   clear(){name='';detail=null;asking=false;lastTopic=null;try{storage?.removeItem(localNameSlot)}catch{}},
   greeting(storedFact){
     asking=!name;
     const remembered=storedFact?.kind!=='name'?recallCallFact(storedFact,'uk'):'';
     if(!name){
       const intro=remembered?remembered.replace(/\. [^.?!]+\?$/u,'. Як до тебе звертатися?'):
         cast==='mira'?'Привіт! Як до тебе звертатися?':'Привіт! Я Марко, а тебе як звати?';
       return respond(intro,'happy','wave');
     }
     return respond(remembered?remembered.replace(/^Привіт!/u,'Привіт, '+name+'!'):(cast==='mira'?'Привіт, '+name+'! Як тобі сьогодні?':'Привіт, '+name+'! Ну що, як твій день?'),'happy','wave');
   },
   idle(){
     const topicLine=position.get('idle')===1?recall():'';
     const idle=choose('idle',copy.idle);
     return respond(topicLine||idle,'thoughtful','nod');
   },
   reply(input){
     if(requestsQuiet(input)){asking=false;return respond(choose('quiet',copy.quiet));}
     if(isNameQuestion(input)){
       asking=!name;
       return respond(name?'Тебе звати '+name+'.':'Поки не знаю. Як до тебе звертатися?','warm','nod');
     }
     if(/пам[’'ʼ]?ятаєш|що ми обговорювали|про що ми говорили/iu.test(input)){
       asking=false;const remembered=recall();
       if(remembered&&remembered!==last)return respond(remembered,'thoughtful','nod');
       if(lastTopic)return respond(choose('recall-topic:'+lastTopic.id,lastTopic[cast]),lastTopic.mood,lastTopic.gesture);
       return respond(choose('unknown',copy.unknown),'thinking','shrug');
     }
     const topic=match(input);
     const declared=extractProfile(input).find(value=>value.kind==='name')?.text;
     const bare=input.trim().replace(/[.!?]+$/u,'');
     if(validName(declared)||(asking&&!topic&&validName(bare))){
       name=formalName(declared||bare);asking=false;
       if(enabled)try{storage?.setItem(localNameSlot,name)}catch{}
       return respond(cast==='mira'?'Приємно познайомитися, '+name+'! Як минув твій день?':'Радий знайомству, '+name+'! З чого почнемо?','happy','nod');
     }
     asking=false;
     const fact=browserCallFact(input);
     if(enabled&&fact&&fact.kind!=='name')detail=fact;
     const human=callReaction(input);
     if(!topic){
       if(human.gesture==='wave'){
         const goodbye=/^(?:бувай|до зустрічі|побачимось)/iu.test(input.trim());
         return respond(choose(goodbye?'bye':'hello',goodbye?
           (cast==='mira'?['До зустрічі! Бережи себе.','Бувай! Побачимось, коли захочеш.']:['Бувай! Гарного тобі вечора.','До зустрічі! Договоримо наступного разу.']):
           (cast==='mira'?['Привіт! Як ти сьогодні?','Привіт! З чого хочеш почати?']:['Привіт! Ну що, як справи?','О, привіт! Що нового?'])),'neutral','wave');
       }
       if(human.humor)return respond(choose('unknown',copy.unknown),'happy','nod',true);
       return respond(choose('unknown',copy.unknown),human.mood==='neutral'?'thoughtful':human.mood,human.gesture??'nod');
     }
     lastTopic=topic;
     const mood=human.mood!=='neutral'?human.mood:topic.id==='gratitude'?'neutral':topic.mood;
     return respond(choose(topic.id,topic[cast]),mood,human.gesture??topic.gesture,human.humor||topic.id==='humor');
   }
 };
}
