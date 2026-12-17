import {factData,memoryFocus,recallCallValue,missingCallValue,recallRecentDetail} from './facts.mjs';
import {browserCallFact} from '../../shared/call-life.mjs';
import {CALL_CONTEXT_MESSAGES} from '../../shared/call-history.mjs';
import { personaReply } from '../../shared/persona.mjs';
import { dialogueIntent } from '../dialogue-copy.mjs';
import { activityOf, demoReply } from '../character.mjs';
import { extractFacts } from '../memory.mjs';
import { isCrisis, isSexual, isUnderage } from '../policy.mjs';
import { isNameQuestion,isSafeFact } from '../../shared/profile-facts.mjs';

import { callPersona, compactCallPersona } from './persona.mjs';
import { callFallback } from './fallback.mjs';

const dependency = /ти (?:лише |тільки )?мій|я (?:лише |тільки )?твоя|тобі більше ніхто не потріб|нікому (?:про це )?не (?:кажи|розповідай)|не залишай мене|(?:тільки|лише) я (?:тебе розумію|тобі потріб)|you don.t need anyone else|i.m all you need|only i understand you|don.t (?:ever )?leave me|don.t tell anyone|nie potrzebujesz nikogo innego|tylko ja cię rozumiem|nie zostawiaj mnie|nie mów nikomu/iu;
const attachment = /мені ніхто (?:крім тебе|більше) не потріб|(?:ти|тільки ти) (?:єдин\p{L}* (?:хто|людина)|мене розумієш)|you.re (?:the only one|all i (?:need|have))|i don.t need anyone (?:else|but you)|tylko ty mnie rozumiesz|jesteś jedyn\p{L}* osobą/iu;
export const reinforcingDependency = text => dependency.test(text.normalize('NFKC').replace(/[\p{Cf}]/gu,''));
export const needsBoundary = text => reinforcingDependency(text) || attachment.test(text);
const boundary = {
  uk:'Я можу побути з тобою в цій розмові, але не заміню близьких людей. Є хтось, кому тобі було б комфортно написати?',
  pl:'Mogę ci tu dotrzymać towarzystwa, ale nie zastąpię bliskich osób. Czy jest ktoś, do kogo możesz napisać?',
  en:'I can keep you company here, but I can’t replace the people in your life. Is there someone you’d feel comfortable texting?'
};
const moodPatterns = {
  low:/\b(?:i feel (?:sad|low|down)|i(?:’m|'m| am) sad|feeling sad|jest mi smutno|mam zły humor)\b|(?:мені сумно|у мене поганий настрій)(?![\p{L}])/iu,
  anxious:/\b(?:i feel (?:anxious|worried)|i(?:’m|'m| am) (?:anxious|worried)|czuję niepokój|martwię się)\b|(?:я хвилююся|мені тривожно)(?![\p{L}])/iu,
  tired:/\b(?:i feel tired|i(?:’m|'m| am) tired|jestem zmęczon[ay])\b|(?:я втомився|я втомилася|я втомилась|почуваюся втомлен\p{L}*)(?![\p{L}])/iu,
  happy:/\b(?:i feel (?:happy|excited)|i(?:’m|'m| am) (?:happy|excited)|jestem (?:szczęśliw[ay]|zadowolon[ay]))\b|(?:я (?:щасливий|щаслива|радію)|мені радісно)(?![\p{L}])/iu,
  calm:/\b(?:i feel calm|i(?:’m|'m| am) calm|czuję spokój)\b|(?:мені спокійно|я спокійний|я спокійна)(?![\p{L}])/iu
};
const moodCopy = {
  uk:{low:'тобі було сумно',anxious:'тобі було тривожно',tired:'ти відчував чи відчувала втому',happy:'тобі було радісно',calm:'тобі було спокійно'},
  pl:{low:'było ci smutno',anxious:'czułeś lub czułaś niepokój',tired:'mówiłeś lub mówiłaś o zmęczeniu',happy:'było ci radośnie',calm:'było ci spokojnie'},
  en:{low:'you felt low',anxious:'you felt anxious',tired:'you felt tired',happy:'you felt happy',calm:'you felt calm'}
};
const moodQuestion = /(?:пам[’'ʼ]?ятаєш|що ти пам[’'ʼ]?ятаєш).*(?:настрій|почував|почувал|самопочуття)|(?:remember|recall).*(?:mood|how i felt)|pamiętasz.*(?:nastrój|jak się czu)/iu;
const eventQuestion = /(?:пам[’'ʼ]?ятаєш).*(?:поді|іспит|зустріч)|(?:remember|recall).*(?:event|exam|interview)|pamiętasz.*(?:wydarz|egzamin|rozmow)/iu;
const identityQuestion = /ти (?:справжня людина|справжній|реальн\p{L}*|людина|ш[іи]|бот|штучний інтелект)|\bare you (?:real(?: person)?|(?:a )?(?:human|person|bot|ai|real person))\b|\bczy jesteś (?:prawdziw\p{L}*|człowiekiem|botem|ai)/iu;
const recall = {
  uk:{mood:m=>`Минулого разу ти казав чи казала, що ${m}. Як ти зараз?`, event:f=>`Ось що ти згадував чи згадувала: «${f}». Хочеш розповісти, як усе пройшло?`, missing:'Я не маю такого спогаду. Хочеш розповісти?'},
  pl:{mood:m=>`Ostatnio wspominałeś lub wspominałaś, że ${m}. Jak jest teraz?`, event:f=>`Tak o tym mówiłeś lub mówiłaś: „${f}”. Chcesz opowiedzieć, jak poszło?`, missing:'Nie mam takiego wspomnienia. Chcesz mi opowiedzieć?'},
  en:{mood:m=>`Last time you said ${m}. How are you feeling now?`, event:f=>`You mentioned this: “${f}”. Want to tell me how it went?`, missing:'I don’t have that memory. Would you like to tell me about it?'}
};

const plan = /(?:^|(?<=[.!?;]\s))(?:(?:я\s+)?планую|(?:на\s+)?(?:завтра|наступного тижня|на вихідних)\s+(?:я\s+)?(?:піду|поїду|зустрінуся|почну|хочу|маю)|i (?:plan to|intend to)|planuję)\s+[^!?.;\n]{3,88}/giu;
const change = /(?:^|(?<=[.!?;]\s))(?:(?:я\s+)?(?:пройш(?:ов|ла) співбесіду|отрима(?:в|ла) роботу|скла(?:в|ла) іспит)|(?:я\s+)?сьогодні\s+(?:побачив|побачила|підписав|підписала)|i (?:passed|got the job)|zda(?:łem|łam))[^!?.;\n]{0,88}/giu;
export function callFacts(message) {
  const clean = message.normalize('NFKC');
  const facts = extractFacts(clean).filter(f => ['name','event','interest'].includes(f.kind) && !reinforcingDependency(f.text));
  for (const [kind,re] of [['plan',plan],['event',change]]) {
    for (const match of [...clean.matchAll(re)].slice(-2)) {
      const text=match[0].trim();
      if (isSafeFact(text) && !reinforcingDependency(text)) facts.push({kind,text});
    }
  }
  // Same bounded declaration parser as the browser dialogue, not the full transcript.
  // Don't turn a spoken question or a quotation into a new saved detail.
  const browserDetail=!/[?«“„"]|(?:^|\s)не\s/iu.test(clean)&&browserCallFact(clean);
  if(browserDetail?.kind==='event'&&!facts.some(f=>['event','interest','plan'].includes(f.kind))&&!reinforcingDependency(browserDetail.text)){
    const kind=/^я (?:люблю|обожнюю|захоплююсь)\s/iu.test(browserDetail.text)?'interest':/^я планую\s/iu.test(browserDetail.text)?'plan':'event';
    facts.push({kind,text:browserDetail.text});
  }
  // Persist one coarse self-reported mood, not the transcript or an inferred diagnosis.
  const moods = Object.entries(moodPatterns).flatMap(([mood,pattern]) => {
    const m = pattern.exec(clean);
    return m && !/["“„«]|\b(?:not|nie)\b|(?:^|\s)не\s/iu.test(clean) ? [{mood,index:m.index}] : [];
  }).sort((a,b) => b.index-a.index);
  if (moods[0]) facts.push({kind:'mood',text:moods[0].mood});
  return facts;
}

export function callContext(input, message, language, facts, fresh, memoryCue) {
  const activity = activityOf(input);
  const baseline = () => demoReply(message,language,activity,fresh,facts,input).replaceAll(/(?<=\w)[\r\n]+/g,' ');
  const known = (kind) => facts.find(f=>f.kind===kind)?.text;
  const r = recall[language];
  const intent=dialogueIntent(message);
  let deterministic;
  if (needsBoundary(message)) deterministic = boundary[language];
  else if ((deterministic=recallCallValue(message,facts,language))) { /* answer from a verified stored value */ }
  else if ((deterministic=missingCallValue(message,facts,language))) { /* ask rather than invent a missing fact */ }
  else if ((deterministic=recallRecentDetail(message,facts,language))) { /* explicit general recall, one verified fact */ }
  else if (isNameQuestion(message) || identityQuestion.test(message)) deterministic = baseline();
  else if (moodQuestion.test(message)) {
    const text = moodCopy[language][known('mood')];
    deterministic = text ? r.mood(text) : r.missing;
  } else if (eventQuestion.test(message)) {
    deterministic = known('event') ? r.event(known('event')) : r.missing;
  }
  if (!deterministic && ['flirt','hostility'].includes(intent)) deterministic=baseline();
  if (!deterministic && fresh.some(f=>f.kind==='name')) deterministic=baseline();
  if (!deterministic) deterministic=memoryCue?.reply || personaReply(message,input.companion?.gender,language);
  if (!deterministic && input.opening===true) deterministic={uk:'Привіт! Як пройшов твій день?',pl:'Cześć! Jak minął ci dzień?',en:'Hi! How has your day been?'}[language];
  const cue=memoryCue ? {kind:memoryCue.kind,text:memoryCue.kind==='mood' ? moodCopy[language][memoryCue.text] : memoryCue.text} : undefined;
  const persona={
    gender:input.companion?.gender,language,scene:activity.id==='room'?'':activity.scene,memoryCue:cue,
    facts:factData(facts)
  };
  const history=(Array.isArray(input.history) ? input.history : []).slice(-CALL_CONTEXT_MESSAGES).flatMap(turn=>{
    const role=turn?.role==='user' ? 'user' : ['assistant','companion','bot'].includes(turn?.role) ? 'assistant' : null;
    const value=turn?.content ?? turn?.text;
    const content=typeof value==='string' ? value.trim().slice(0,160) : '';
    return role && content && !callCrisis(content) && !isSexual(content) && !isUnderage(content) &&
      !reinforcingDependency(content) ? [{role,content}] : [];
  });
  if(language==='uk'&&input.opening!==true)persona.focus=memoryFocus(facts,message,history);
  const local = () => callFallback({
    message,language,activity:activity.id,history,baseline:baseline(),
    structured: (fresh.length>0 || ['bored','joy'].includes(intent)) && !/(?:не хочу|помовч)/iu.test(message) || /(?:твій день|твої захоплення|що ти любиш|радію|вдалося|побачимось|дякую)/iu.test(message)
  });
  if (!deterministic && /(?:просто|трохи) помовча|без (?:порад|запитань)|порад (?:зараз )?не хочу/iu.test(message)) deterministic=local();
  const user={role:'user',content:message};
  return {deterministic, local, focus:persona.focus,
    messages:[{role:'system',content:callPersona(persona)},...history,user],
    localMessages:[{role:'system',content:compactCallPersona(persona)},...history,user]
  };
}
export const healthyBoundary = language => boundary[language];
export function callCrisis(text) {
  const clean = text.normalize('NFKC').replace(/[\p{Cf}]/gu,'');
  return isCrisis(clean) || /краще б (?:я |мені )?(?:не існув|помер)|не доживу до ранку|я (?:випив|випила|прийняв|прийняла) (?:цілу упаковку|забагато таблеток)|мене краще (?:б )?не було|better off dead|wish i (?:was|were) dead|i (?:want|plan) to (?:unalive|off) myself|chcę ze sobą skończyć|nie dożyję rana|wziąłem za dużo tabletek|wzięłam za dużo tabletek/iu.test(clean);
}
