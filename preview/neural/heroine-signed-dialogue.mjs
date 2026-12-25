import {previewDialogueReuseKey} from './preview-missing-lines-match.mjs';
import {additionalHeroineDialogue} from './heroine-conversation-options.mjs';

// Both playback and authored replies resolve through ACTIVE_HEROINE.speech.dialogue.
import {heroineRuntimeProfile} from './heroine-runtime-profile.mjs';
const profile=heroineRuntimeProfile();
export const mira2SignedOptions=profile.signed;
export const mira2RuntimeOptions=profile.preferred;
const normalize=input=>input.normalize('NFC').toLocaleLowerCase('uk').replace(/\u0301/gu,'').trim().replace(/[.!?… ,]+$/gu,'');
const hardDay=/^(?:(?:у мене|в мене) (?:сьогодні )?)?(?:(?:сьогодні|це був|був) )?(?:(?:дуже|такий) )?(?:важкий|поганий|складний) день$/u;
// Match complete direct identity questions, not mentions of other people, bots
// or AI projects. Polite prefixes and Ukrainian word-order variants are common.
const directAI=/^(?:(?:а |слухай[, ]+|мір[оа][, ]+|скажи(?: мені)?(?:,? чесно|,? будь ласка|,? правду)?[, ]+|можна запитати[, :]+))*(?:чи )?(?:справді |насправді )?(?:ти (?:ж |справді |насправді |взагалі |просто )?(?:є )?(?:не )?(?:ші|ai|штучний інтелект|бот|чат-?бот|робот|(?:справжня |реальна |жива )?людина|(?:реальна|справжня))|хто ти (?:насправді|таки)|ти хто(?: насправді)?|за камерою (?:справжня |реальна |жива )?людина)(?:,? чи (?:ші|ai|штучний інтелект|бот|чат-?бот|робот|(?:справжня |реальна |жива )?людина))?(?:,? мір[оа])?$/u;
const explicitAI=profile.fixedIdentity;
const topicPhrase={sadness:'про непростий настрій',loneliness:'про те, що бракує компанії',tired:'про втому й відпочинок',joy:'про приємні моменти',work:'про роботу',study:'про навчання',relationships:'про стосунки',weather:'про погоду',food:'про їжу та вечерю',sleep:'про сон і відпочинок',joke:'про жарти',wellbeing:'про самопочуття та день'};
const topicRecall=/^(?:(?:а|і) )?(?:(?:нагадай|нагадаєш|пам[’'ʼ]?ятаєш)[, ]+)?(?:про що ми (?:щойно |зараз )?(?:говорили|розмовляли|балакали)|що ми (?:щойно )?обговорювали)$/u;
const keepTalking=/^(?:(?:а|і|ну|давай) )?(?:розкажи ще|скажи ще|а далі|що далі|що ще|ще трохи|продовжуй|продовжимо|можемо продовжити|мені цікаво|поговорімо ще|давай далі)$/u;
// Specific new situations do not replace the known signed short-response
// regressions. Use a full phrase or bounded intent, not arbitrary keywords.
const scenarios=[
 {key:'badDay',intent:'sadness',match:/^(?:(?:у|в) мене (?:сьогодні )?(?:був )?поганий день|сьогодні (?:(?:у|в) мене )?(?:був )?поганий день|(?:сьогодні )?день (?:не вдався|був жахливим|пішов шкереберть)|сьогодні (?:усе|все) (?:пішло не так|було погано|пішло шкереберть)|(?:усе|все) сьогодні пішло шкереберть)$/u},
 {key:'lonelyEvening',intent:'loneliness',match:/^(?:(?:мені |мені дуже |мені так )?самотньо (?:сьогодні )?ввечері|сьогодні ввечері (?:мені )?самотньо|(?:я )?самотньо почуваюся ввечері|я самотн(?:ій|я) (?:ввечері|сьогодні ввечері|цього вечора)|вечір[, ]+і мені самотньо|вечір (?:такий )?самотній|ввечері (?:мені )?немає з ким поговорити|(?:у|в)вечері повертаюся (?:до|в|у) порожн(?:ю квартир[уи]|ій квартирі)[, ]+і мені самотньо)$/u},
 {key:'morningGreeting',intent:'greeting',match:/^(?:привіт[, ]+)?(?:доброго ранку|добрий ранок|привіт зранку)(?:[, ]+мір[оа])?$/u},
 {key:'joke',intent:'joke',match:/^(?:(?:розкажи|скажи|вигадай)(?: мені)? (?:новий|інший|ще один) жарт|пожартуй інакше|ще новий жарт)$/u},
 {key:'heroineDay',intent:'wellbeing',match:/^(?:(?:мір[оа][, ]+)?як (?:(?:минув|пройшов|проходить|минає) )?(?:твій день|(?:у|в) тебе день)|(?:мір[оа][, ]+)?що ти (?:(?:робила|встигла) сьогодні|сьогодні (?:робила|встигла))|як у тебе сьогодні день|(?:а )?твій день як (?:минув|пройшов)|розкажи про свій день)(?:[, ]+мір[оа])?$/u},
 {key:'importantEvent',intent:'work',match:/^(?:підтримай мене перед (?:важливою справою|важливою подією|виступом|іспитом|співбесідою)|(?:я )?хвилююся перед (?:важливою справою|важливою подією|виступом|іспитом|співбесідою)|завтра (?:у|в) мене співбесіда[, ]+і я хвилююся|(?:мені )?страшно перед (?:важливою справою|важливою подією|виступом|іспитом|співбесідою))$/u},
 {key:'nightGoodbye',intent:'goodbye',match:/^(?:(?:доброї ночі|спокійної ночі|солодких снів)(?:[, ]+мір[оа])?|прощавай до ранку|поговоримо завтра,? доброї ночі|(?:я )?(?:вже )?(?:йду|іду|піду) спати[.!?, ]+(?:на добраніч|добраніч|доброї ночі))$/u},
];
function matchedScenario(input){return scenarios.find(row=>row.match.test(normalize(input)))??null;}
function classifyMira2(input,intent){
  const text=normalize(input);
  if(directAI.test(text))return 'persona';
  const scenario=matchedScenario(input);
  if(scenario)return scenario.intent;
  if(intent==='general'&&hardDay.test(text))return 'sadness';
  return intent;
}

// Use short recorded acknowledgments only for narrowly matched complete
// requests, not for arbitrary topics, a remembered name/fact, or a safety turn.
// The rich dialogue calls this only after its existing context/fact handling.
export function mira2DirectOptions(input,intent){
  const text=normalize(input);
  if(intent==='persona'&&directAI.test(text))
    return [explicitAI];
  const scenario=matchedScenario(input);
  if(scenario&&scenario.intent===intent)return profile.scenario[scenario.key];
  if(intent==='goodbye'&&/^(?:на добраніч|добраніч|доброї ночі)(?:,? мір[оа])?$/u.test(text))
    return profile.direct.night;
  if(intent==='general'&&/^(?:дякую|спасибі)(?: (?:тобі|дуже|щиро|за розмову|за підтримку|за допомогу))?$/u.test(text))
    return profile.direct.thanks;
  if(intent==='general'&&/^(?:(?:можемо|можна) (?:трохи |ще )?(?:поговорити|побалакати)|давай (?:трохи |ще )?поговоримо|хочеш поговорити)$/u.test(text))
    return profile.direct.talk;
  if(intent==='sadness'&&hardDay.test(text))
    return profile.direct.hardDay;
  return [];
}

export const signedUkrainianDialogue=Object.freeze({
  prefer(intent){return mira2SignedOptions[intent]?[...mira2SignedOptions[intent],mira2RuntimeOptions[intent]]:[];},
  classify:classifyMira2,
  scenario(input){return matchedScenario(input)?.key??null;},
  direct:mira2DirectOptions,
  reuseKey:previewDialogueReuseKey,
  // Truthful disclosure is a factual response: it must never be displaced
  // by anti-repetition or an unrelated recorded line. Existing caption and
  // runtime voice paths use exactly the same authored text.
  fixed(input){return directAI.test(normalize(input))?{intent:'persona',text:explicitAI}:null;},
  fallback(intent){return intent==='joke'?[...(additionalHeroineDialogue.joke??[]),...profile.scenario.joke]:additionalHeroineDialogue[intent]??[];},
  continuation(input,topic){return keepTalking.test(normalize(input))&&Object.hasOwn(topicPhrase,topic)?topic:null;},
  followup(input,topic){return this.continuation(input,topic)?additionalHeroineDialogue[topic]??[]:[];},
  topicRecall(input,topic){return topicRecall.test(normalize(input))&&Object.hasOwn(topicPhrase,topic)?`Ми говорили ${topicPhrase[topic]}. Хочеш продовжити цю тему?`:null;},
  // For unfamiliar names do not guess a Ukrainian vocative. A nominative
  // statement acknowledges the exact name and asks a fresh follow-up.
  meet(name,address){return address?[]:[`Запам’ятала, що тебе звати ${name}. Як минув твій день?`, `Рада знайомству! Твоє ім’я — ${name}. Що хочеться розповісти?`];},
});

// Historical review imports remain reproducible.
export const mira2VoicedDialogue=signedUkrainianDialogue;
