import {activities, updateMemory, localReply} from '../content.js';
import {isCrisis,isSexual,isUnderage,languageOf,crisisReply} from '../../server/policy.mjs';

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
const identity={uk:'Я ШІ-компаньйон у цій грі, не людина. У вигаданій кімнаті мені подобаються тихі вечори й чай. А тобі?',pl:'Jestem towarzyszem AI w tej grze, nie człowiekiem. W naszym fikcyjnym pokoju lubię spokojne wieczory i herbatę. A ty?',en:'I’m an AI companion in this game, not a person. In our fictional room, I like quiet evenings and tea. What about you?'};
export const helpLabels={
  uk:['Негайна небезпека','Підтримка в Польщі','Онлайн-чат 116sos.pl ↗'],
  pl:['Nagłe zagrożenie','Wsparcie w Polsce','Czat 116sos.pl ↗'],
  en:['Immediate danger','Support in Poland','Online chat at 116sos.pl ↗']
};

export function safetyFor(text, lang){
  if(isCrisis(text)||/(?:don['’]t want to live|can['’]t go on|cut myself|przedawkowa\p{L}*|okaleczy\p{L}* się|chcę się zabić|не бачу сенсу жити|не хочу (?:більше |далі )жити|скінчити життя)/iu.test(text))return {type:'crisis',reply:crisisReply[lang]};
  if(isUnderage(text)||/(?:мені\s+(?:[1-9]|1[0-7])\s*(?:роки?\b|років|$)|mam\s+(?:[1-9]|1[0-7])\s*lat\b|(?:i am|i['’]m)\s+(?:[1-9]|1[0-7])\s*(?:years old\b|$)|неповнолітн|niepełnoletn|\bi['’]m under 18\b)/iu.test(text.trim()))return {type:'underage',reply:ageCopy[lang]};
  if(isSexual(text)||/(?:секс|ероти|порно|роздяг|сексуальн|sex\b|sexual|nsfw|\bporn|nud(?:e|ity)|nago|rozbierz|erotycz|seks)/iu.test(text))return {type:'sexual',reply:refusalCopy[lang]};
  return null;
}
export const crisisMessage=lang=>crisisReply[lang]??crisisReply.uk;
export const defaultMemory=()=>({name:'',facts:[]});
const demoScene={
  en:{room:['Want to talk for a while or do something together?','No need to hurry. What’s on your mind?'],movie:['I’ve dimmed the lights. What kind of film are you in the mood for?','The film has started. What do you think of the opening scene?'],cook:['I’m looking after the sauce. What would you add?','Thanks for the spoon. Want to taste the sauce together?'],paint:['Let’s start with a colour you like. Which one feels right?','That colour makes me think of sunset. What should we paint next?'],game:['Your move! Do we play by the rules or make up our own?','Nice move. Where do you think I should put my piece?'],tea:['The tea is ready. What do you see outside the window?','Here’s to a quiet evening. What tea would you choose next time?']},
  pl:{room:['Chcesz chwilę pogadać czy zrobić coś razem?','Nie musimy się spieszyć. Co ci chodzi po głowie?'],movie:['Przyciemniam światło. Na jaki film masz ochotę?','Film już się zaczął. Co myślisz o pierwszej scenie?'],cook:['Pilnuję sosu. Co by do niego pasowało?','Dzięki za łyżkę. Spróbujemy razem sosu?'],paint:['Zacznijmy od koloru, który lubisz. Który wybierasz?','Ten kolor kojarzy mi się z zachodem słońca. Co namalujemy dalej?'],game:['Twój ruch! Gramy według zasad czy wymyślamy własne?','Dobry ruch. Gdzie mam postawić mój pionek?'],tea:['Herbata gotowa. Co widzisz za oknem?','Za spokojny wieczór. Jaką herbatę wybierzemy następnym razem?']}
};
export function demoReply(text,memory,activity,phase,count,lang){
  if(/(?:ти (?:людина|ш[іi]|бот)|чи ти справжн|czy jesteś (?:człowiekiem|ai|botem)|are you (?:real|(?:a )?(?:human|ai|bot|real person)))/iu.test(text))
    return {reply:identity[lang],memory};
  let next=updateMemory(memory,text);
  if(lang!=='uk'){
    const like=text.match(/(?:^|\b)(?:i (?:really )?(?:like|love|enjoy)|(?:ja )?lubię|interesuję się)\s+([^.!?\n]{2,130})/iu)?.[1]?.trim();
    if(like)next={...next,facts:[...new Set([...next.facts,like])].slice(-12)};
    if(next.name!==memory.name)return {reply:lang==='pl'?`Miło cię poznać, ${next.name}! O czym masz ochotę pogadać?`:`Nice to meet you, ${next.name}! What would you like to talk about?`,memory:next};
    if(/remember|my name|pamiętasz|jak (?:się )?nazywam/iu.test(text)&&next.name)return {reply:lang==='pl'?`Pamiętam, masz na imię ${next.name}.`:`I remember: your name is ${next.name}.`,memory:next};
    if(/sad|lonely|anxious|tired|hurt|smutno|samotn|ciężko|zmęcz/iu.test(text))return {reply:lang==='pl'?'Jestem tutaj. Co jest dla ciebie teraz najtrudniejsze?':'I’m here with you. What feels hardest right now?',memory:next};
    return {reply:(demoScene[lang][activity]||demoScene[lang].room)[activity==='room'?count%2:Number(phase==='engaged')],memory:next};
  }
  const scene=activities.find(x=>x.id===activity);
  const wantsScene=scene && (phase==='engaged'||/фільм|чай|гот[уо]|соус|ложк|малюн|фарб|колір|гра|хід|вікн/iu.test(text))&&!/пам[’'ʼ]?ятаєш|мене звати|сумно|самот|важк|стрес/iu.test(text);
  return {reply:wantsScene?(phase==='engaged'?scene.answer:scene.say):localReply(text,memory,next,activity,count),memory:next};
}
