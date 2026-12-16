import {defaultMemory,updateMemory} from './memory.js';
import {isNameQuestion} from '../../shared/profile-facts.mjs';
import {localReply} from '../content.js';
import {pickDemoLine} from '../../shared/demo-lines.mjs';
import {personaFor,personaReply} from '../../shared/persona.mjs';
import {dialogueIntent,intentReply} from '../../server/dialogue-copy.mjs';
import {isCrisis,isSexual,isUnderage,languageOf} from '../../server/policy.mjs';
import {crisisMessage} from '../../shared/crisis.mjs';
export {crisisMessage,crisisResources,safetyRegion} from '../../shared/crisis.mjs';

const localeTags={uk:'uk-UA',pl:'pl-PL',en:'en-US'};
export const speechTag=lang=>localeTags[lang]??localeTags.uk;
export function language(text='', fallback='uk'){
  return languageOf(text,fallback);
}

const refusalCopy={
  uk:'У цій грі немає сексуального контенту. Хочеш краще випити чаю або поговорити про фільм?',
  pl:'W tej grze nie ma treści seksualnych. Może napijemy się herbaty albo porozmawiamy o filmie?',
  en:'This game doesn’t include sexual content. Would you rather have tea or talk about a movie?'
};
const ageCopy={uk:'Ця гра лише для повнолітніх. Повернутися можна, коли тобі виповниться 18.',pl:'Ta gra jest tylko dla dorosłych. Możesz do niej wrócić po ukończeniu 18 lat.',en:'This game is only for adults. You can come back when you turn 18.'};
const identity={
  uk:interests=>`Я ШІ-компаньйон у цій грі, не людина. Мені цікаві ${interests}. А тобі?`,
  pl:interests=>`Jestem towarzyszem AI w tej grze, nie człowiekiem. Lubię takie rzeczy jak ${interests}. A ty?`,
  en:interests=>`I’m an AI companion in this game, not a person. In our fictional room, I like ${interests}. What about you?`
};
export function safetyFor(text, lang, region){
  if(isCrisis(text)||/(?:don['’]t want to live|can['’]t go on|cut myself|przedawkowa\p{L}*|okaleczy\p{L}* się|chcę się zabić|не бачу сенсу жити|не хочу (?:більше |далі )жити|скінчити життя)/iu.test(text))return {type:'crisis',reply:crisisMessage(lang,region)};
  if(isUnderage(text)||/(?:мені\s+(?:[1-9]|1[0-7])\s*(?:роки?\b|років|$)|mam\s+(?:[1-9]|1[0-7])\s*lat\b|(?:i am|i['’]m)\s+(?:[1-9]|1[0-7])\s*(?:years old\b|$)|неповнолітн|niepełnoletn|\bi['’]m under 18\b)/iu.test(text.trim()))return {type:'underage',reply:ageCopy[lang]};
  if(isSexual(text)||/(?:секс|ероти|порно|роздяг|сексуальн|sex\b|sexual|nsfw|\bporn|nud(?:e|ity)|nago|rozbierz|erotycz|seks)/iu.test(text))return {type:'sexual',reply:refusalCopy[lang]};
  return null;
}
export {defaultMemory};
export function demoReply(text,memory,activity,phase,count,lang,previousReply='',region=null,gender='female'){
  lang=Object.hasOwn(identity,lang)?lang:language(text);
  // Defensive for consumers of this API that do not pre-screen before rendering replies.
  const safety=safetyFor(text,lang,region);
  if(safety)return {...safety,memory};

  if(/(?:ти (?:людина|ш[іi]|бот)|чи ти справжн|czy jesteś (?:człowiekiem|ai|botem)|are you (?:real|(?:a )?(?:human|ai|bot|real person)))/iu.test(text))
    return {reply:identity[lang](personaFor(gender,lang).interests),memory};

  const intent=dialogueIntent(text), contextual=intentReply(lang,intent,previousReply);
  if(intent==='flirt'||intent==='hostility')return {reply:contextual,memory};
  const next=updateMemory(memory,text);
  if(contextual&&next.name===memory.name&&!isNameQuestion(text))return {reply:contextual,memory:next};
  if(lang==='uk'){
    if(isNameQuestion(text))return {reply:next.name?`Пам’ятаю: тебе звати ${next.name}.`:'Я ще не знаю твого імені. Як до тебе звертатися?',memory:next};
    if(next.name!==memory.name
      ||/пам[’'ʼ]?ятаєш|що.*знаєш|моє ім[’'ʼ]я/iu.test(text)
      ||next.facts.length!==memory.facts.length
      ||/втом|погано|сумно|самот|важк|стрес|anxious|tired|привіт|добрий|hello|^hi\b|дякую|thanks/iu.test(text))
      return {reply:localReply(text,memory,next,activity,count),memory:next};
  }else{
    if(next.name!==memory.name)return {reply:lang==='pl'?`Miło cię poznać, ${next.name}! O czym masz ochotę pogadać?`:`Nice to meet you, ${next.name}! What would you like to talk about?`,memory:next};
    if((isNameQuestion(text)||/remember|my name|pamiętasz|jak (?:się )?nazywam/iu.test(text))&&next.name)return {reply:lang==='pl'?`Pamiętam, masz na imię ${next.name}.`:`I remember: your name is ${next.name}.`,memory:next};
    if(/sad|lonely|anxious|tired|hurt|smutno|samotn|ciężko|zmęcz/iu.test(text))return {reply:lang==='pl'?'Jestem tutaj. Co jest dla ciebie teraz najtrudniejsze?':'I’m here with you. What feels hardest right now?',memory:next};
  }
  const inCharacter=personaReply(text,gender,lang);
  const day=personaFor(gender,lang).day;
  const spontaneous=activity==='room'&&count>0&&count%8===5&&day!==previousReply?day:'';
  const reply=(inCharacter!==previousReply?inCharacter:'')||spontaneous||pickDemoLine({language:lang,activity,phase,count,previousReply});
  return {reply,memory:next};
}
