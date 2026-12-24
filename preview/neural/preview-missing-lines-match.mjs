// A media clip speaks its own immutable text. Prefer Piper to guessing:
// do not collapse topic-related sentences, negation, personal facts or questions.
const punctuation = /[^\p{L}\p{M}\p{N}’]+/gu;
export const previewDialogueKey = text => typeof text === 'string'
  ? text.normalize('NFC').replace(/\u0301/gu,'').toLocaleLowerCase('uk')
    .replace(/[’'ʼ‘]/gu,'’').replace(punctuation,' ').trim()
  : '';
const questionCount = text => typeof text === 'string' ? (text.match(/\?/gu)?.length ?? 0) : 0;
const signature = text => `${questionCount(text)}:${previewDialogueKey(text)}`;
const equivalents = {
  hello: ['Ну, привіт!','О, привіт!','Привіт тобі!','Здоровенькі були!','Здоров!'],
  hi: ['Вітаю тебе!','Щиро вітаю!'],
  aha: ['Угу.','Мгм.','Ага, ага.'],
  yes: ['Еге ж.','Так, саме так.','Та так.'],
  no: ['Та ні.'],
  understand: ['Усе зрозуміло.','Розумію тебе.','Я зрозумів.','Я зрозуміла.'],
  listening: ['Я уважно слухаю.','Я тебе слухаю.','Слухаю тебе.','Я просто вислухаю.'],
  'how-are-you': ['Як ти сьогодні?','Як ти почуваєшся?','Як почуваєшся сьогодні?','Як у тебе справи?','Як тобі сьогодні?','А ти як?','Ти як?','Ну що, як ти?','Привіт! Як тобі сьогодні?','Привіт! Як почуваєшся сьогодні?','Ага, привіт! Як у тебе справи?'],
  'how-day': ['Як минув твій день?','Як пройшов твій день?','Як день минув?','Як твій день минув?','Ну що, як твій день?'],
  'thank-you': ['Спасибі.','Дуже дякую.','Щиро дякую.'],
  okay: ['Добре, гаразд.','Окей.','Домовились.','Домовилися.'],
  'of-course': ['Авжеж.','Так, звісно.','Та звісно.'],
  good: ['Усе добре.','Все добре.'],
  great: ['Прекрасно!','Класно!','Це чудово!','Оце чудово!'],
  sorry: ['Мені дуже шкода.','Шкода це чути.','Мені прикро це чути.','Співчуваю.'],
  'hard-day': ['День був важкий.','Це був складний день.'],
  together: ['Поговорімо.','Ми можемо поговорити.','Можна поговорити.','Можемо побалакати.','Поговорімо стільки, скільки тобі зараз хочеться.'],
  'see-you': ['До побачення!','До нової зустрічі!','Побачимося!','Побачимось!'],
  bye: ['Па!','Бувай, бувай!','Ну, бувай!'],
  'good-night': ['Добраніч.','На́добраніч.','Доброї ночі.','На добраніч тобі.'],
};
const equivalentIDs=new Map(Object.entries(equivalents).flatMap(([id,phrases])=>phrases.map(text=>[signature(text),id])));
const canonical=Object.freeze({
    hello:'Привіт!',hi:'Вітаю!',aha:'Ага.',yes:'Так.',no:'Ні.',understand:'Розумію.',listening:'Я слухаю.',
    'how-are-you':'Як ти?','how-day':'Як минув день?','thank-you':'Дякую.',please:'Будь ласка.',okay:'Гаразд.',
    'of-course':'Звісно.',good:'Добре.',great:'Чудово!',sorry:'Мені шкода.','hard-day':'Це був важкий день.',
    together:'Можемо поговорити.','see-you':'До зустрічі!',bye:'Бувай!','good-night':'На добраніч.',
});
const canonicalIDs=new Map(Object.entries(canonical).map(([id,text])=>[signature(text),id]));
// Dialogue variety counts the actual possible recorded phrase once, even
// when a later textual variation is an alias for the same short recording.
// Unknown/new text has no media key and retains the rich dialogue text key.
export function previewDialogueReuseKey(text){
  const key=signature(text),id=canonicalIDs.get(key)??equivalentIDs.get(key);
  return id?`recorded:${id}`:null;
}
export function selectPreviewDialogueClip(manifest,text) {
  const phrases=manifest?.phrases;
  if (!Array.isArray(phrases)||typeof text!=='string'||text.length>160||!previewDialogueKey(text))return null;
  const key=signature(text);
  const exact=phrases.find(clip=>signature(clip.text)===key);
  if(exact)return {clip:exact,exact:true,kind:'exact'};
  const id=equivalentIDs.get(key);
  // Alias data assumes Inal's existing phrases; never substitute a different
  // utterance silently if a future manifest reassigns a clip ID.
  if(!id)return null;
  const near=phrases.find(clip=>clip.id===id&&signature(clip.text)===signature(canonical[id]));
  return near?{clip:near,exact:false,kind:'equivalent'}:null;
}
