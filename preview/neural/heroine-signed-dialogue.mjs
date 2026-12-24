import {previewDialogueReuseKey} from './preview-missing-lines-match.mjs';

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
const directAI=/^(?:ти (?:ші|штучний інтелект|бот|робот)|ти (?:справжня )?людина|ти не людина)(?:,? мір[оа])?$/u;
function classifyMira2(input,intent){
  const text=normalize(input);
  if(intent==='general'&&hardDay.test(text))return 'sadness';
  if(intent==='general'&&directAI.test(text))return 'persona';
  return intent;
}

// Use short recorded acknowledgments only for narrowly matched complete
// requests, not for arbitrary topics, a remembered name/fact, or a safety turn.
// The rich dialogue calls this only after its existing context/fact handling.
export function mira2DirectOptions(input,intent){
  const text=normalize(input);
  if(intent==='persona'&&directAI.test(text))
    return ['Я ШІ-співрозмовниця в цій грі, а не людина за камерою.','Я Міра, віртуальна ШІ-співрозмовниця.'];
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
});

// Historical review imports remain reproducible.
export const mira2VoicedDialogue=signedUkrainianDialogue;
