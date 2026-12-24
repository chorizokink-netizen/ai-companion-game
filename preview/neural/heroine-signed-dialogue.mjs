import {previewDialogueReuseKey} from './preview-missing-lines-match.mjs';
import {additionalHeroineDialogue} from './heroine-conversation-options.mjs';

// The signed Ukrainian dialogue profile opts into these priorities. The exact strings below
// correspond to existing authored V4 speech pairs; they are not new media.
// Keep the full existing topic-specific opening responses first. Short signed
// phrases then give the real video/audio path more useful follow-up turns.
export const mira2SignedOptions=Object.freeze({
  greeting:Object.freeze(['Привіт!','Вітаю!','Як ти?','Як минув день?']),
  general:Object.freeze([
    'Що в цій історії для тебе найважливіше?', 'Я слухаю. Можеш розповісти далі, якщо є настрій.',
    'Я слухаю.','Можемо поговорити.','Як ти?','Як минув день?'
  ]),
  sadness:Object.freeze([
    'Мені шкода, що тобі так сумно. Хочеш побути з цим у розмові?',
    'Мені шкода.','Я слухаю.','Можемо поговорити.'
  ]),
  loneliness:Object.freeze([
    'Боляче, коли хочеться звичайної компанії, а нікого немає поруч.',
    'Можемо трохи поговорити. Чого зараз не вистачає найбільше?',
    'Ти сумуєш за кимось конкретним чи загалом хочеться людей поруч?',
    'Можемо поговорити.','Я слухаю.'
  ]),
  tired:Object.freeze([
    'Схоже, день забрав чимало сил. Можна нічого не вирішувати цієї миті.',
    'Це радше тіло втомилося чи забагато думок?',
    'Розумію.','Я слухаю.','Можемо поговорити.'
  ]),
  joy:Object.freeze([
    'Ой, як гарно це чути! Що в цьому для тебе найприємніше?',
    'Можеш трохи побути в цьому відчутті, нікуди не треба бігти.', 'Чудово!'
  ]),
  goodbye:Object.freeze([
    'Дякую за розмову. Нехай далі в тебе буде спокійно.',
    'До зустрічі. Бережи себе сьогодні.','До зустрічі!','Бувай!'
  ]),
});
// These additional responses are text only. If selected, the app already routes
// them to its own voice fallback; never substitute a differently worded movie.
export const mira2RuntimeOptions=Object.freeze({
  greeting:'Рада тебе чути. Що зараз у тебе на думці?',
  general:'З чого тобі зараз хотілося б почати?',
  sadness:'Не мусиш нічого пояснювати. Говори, коли зручно.',
  loneliness:'Можемо розмовляти без поспіху. Що тобі зараз було б приємно?',
  tired:'Можна просто видихнути. Я не кваплю тебе.',
  joy:'Як приємно! Яка дрібниця сьогодні ще потішила тебе?',
  goodbye:'Дякую, що поговорили. Бережи себе.',
});
const normalize=input=>input.normalize('NFC').toLocaleLowerCase('uk').replace(/\u0301/gu,'').trim().replace(/[.!?… ,]+$/gu,'');
const hardDay=/^(?:(?:у мене|в мене) (?:сьогодні )?)?(?:(?:сьогодні|це був|був) )?(?:(?:дуже|такий) )?(?:важкий|поганий|складний) день$/u;
// Match complete direct identity questions, not mentions of other people, bots
// or AI projects. Polite prefixes and Ukrainian word-order variants are common.
const directAI=/^(?:(?:а |слухай[, ]+|мір[оа][, ]+|скажи(?: мені)?(?:,? чесно|,? будь ласка|,? правду)?[, ]+|можна запитати[, :]+))*(?:чи )?(?:справді |насправді )?(?:ти (?:ж |справді |насправді |взагалі |просто )?(?:є )?(?:не )?(?:ші|ai|штучний інтелект|бот|чат-?бот|робот|(?:справжня |реальна |жива )?людина|(?:реальна|справжня))|хто ти (?:насправді|таки)|ти хто(?: насправді)?|за камерою (?:справжня |реальна |жива )?людина)(?:,? чи (?:ші|ai|штучний інтелект|бот|чат-?бот|робот|(?:справжня |реальна |жива )?людина))?(?:,? мір[оа])?$/u;
const explicitAI='Я ШІ-співрозмовниця в цій грі, а не людина за камерою.';
const topicPhrase={sadness:'про непростий настрій',loneliness:'про те, що бракує компанії',tired:'про втому й відпочинок',joy:'про приємні моменти',work:'про роботу',study:'про навчання',relationships:'про стосунки',weather:'про погоду',food:'про їжу та вечерю',sleep:'про сон і відпочинок',joke:'про жарти',wellbeing:'про самопочуття та день'};
const topicRecall=/^(?:(?:а|і) )?(?:(?:нагадай|нагадаєш|пам[’'ʼ]?ятаєш)[, ]+)?(?:про що ми (?:щойно |зараз )?(?:говорили|розмовляли|балакали)|що ми (?:щойно )?обговорювали)$/u;
const keepTalking=/^(?:(?:а|і|ну|давай) )?(?:розкажи ще|скажи ще|а далі|що далі|що ще|ще трохи|продовжуй|продовжимо|можемо продовжити|мені цікаво|поговорімо ще|давай далі)$/u;
function classifyMira2(input,intent){
  const text=normalize(input);
  if(intent==='general'&&hardDay.test(text))return 'sadness';
  if(directAI.test(text))return 'persona';
  return intent;
}

// Use short recorded acknowledgments only for narrowly matched complete
// requests, not for arbitrary topics, a remembered name/fact, or a safety turn.
// The rich dialogue calls this only after its existing context/fact handling.
export function mira2DirectOptions(input,intent){
  const text=normalize(input);
  if(intent==='persona'&&directAI.test(text))
    return [explicitAI];
  if(intent==='goodbye'&&/^(?:на добраніч|добраніч|доброї ночі)(?:,? мір[оа])?$/u.test(text))
    return ['На добраніч.','До зустрічі. Бережи себе сьогодні.','Бажаю тобі спокійного відпочинку.'];
  if(intent==='general'&&/^(?:дякую|спасибі)(?: (?:тобі|дуже|щиро|за розмову|за підтримку|за допомогу))?$/u.test(text))
    return ['Будь ласка.','Мені приємно, що вдалося допомогти.'];
  if(intent==='general'&&/^(?:(?:можемо|можна) (?:трохи |ще )?(?:поговорити|побалакати)|давай (?:трохи |ще )?поговоримо|хочеш поговорити)$/u.test(text))
    return ['Звісно.','Можемо поговорити.','Гаразд.','Добре.'];
  if(intent==='sadness'&&hardDay.test(text))
    return [mira2SignedOptions.sadness[0],'Це був важкий день.','Мені шкода.'];
  return [];
}

export const signedUkrainianDialogue=Object.freeze({
  prefer(intent){return mira2SignedOptions[intent]?[...mira2SignedOptions[intent],mira2RuntimeOptions[intent]]:[];},
  classify:classifyMira2,
  direct:mira2DirectOptions,
  reuseKey:previewDialogueReuseKey,
  // Truthful disclosure is a factual response: it must never be displaced
  // by anti-repetition or an unrelated recorded line. Existing caption and
  // runtime voice paths use exactly the same authored text.
  fixed(input){return directAI.test(normalize(input))?{intent:'persona',text:explicitAI}:null;},
  fallback(intent){return additionalHeroineDialogue[intent]??[];},
  continuation(input,topic){return keepTalking.test(normalize(input))&&Object.hasOwn(topicPhrase,topic)?topic:null;},
  followup(input,topic){return this.continuation(input,topic)?additionalHeroineDialogue[topic]??[]:[];},
  topicRecall(input,topic){return topicRecall.test(normalize(input))&&Object.hasOwn(topicPhrase,topic)?`Ми говорили ${topicPhrase[topic]}. Хочеш продовжити цю тему?`:null;},
  // For unfamiliar names do not guess a Ukrainian vocative. A nominative
  // statement acknowledges the exact name and asks a fresh follow-up.
  meet(name,address){return address?[]:[`Запам’ятала, що тебе звати ${name}. Як минув твій день?`, `Рада знайомству! Твоє ім’я — ${name}. Що хочеться розповісти?`];},
});

// Historical review imports remain reproducible.
export const mira2VoicedDialogue=signedUkrainianDialogue;
