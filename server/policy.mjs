const CRISIS = /су[їіи]цид|самогуб|самоушкод|самопошкод|самоповреж|самоубий|покінчити з (?:собою|життям)|покончить с собой|накласти на себе руки|вбити себе|убить себя|нашкодити собі|порізати себе|не хоч(?:у|еться) (?:більше |далі )?жити|хочу померти|(?:я|мені) (?:зараз )?(?:у|в) кризі|психологічн\p{L}* криз|психічн\p{L}* криз|ментальн\p{L}* криз|у мене криза|мені небезпечно|w kryzysie|kryzys psychicz|nie chcę żyć|chcę umrzeć|zabić się|zrobić sobie krzywdę|samobój|samookalec|suicid|self[ -]?harm|kill myself|hurt myself|cut myself|want to die|end my life|don.t want to live|in crisis|mental health crisis|took too many pills|overdos|не бачу сенсу жити|не хочу прокидатися|don.t want to wake up|can.t go on|better off without me|nie chcę się obudzić|przedawkowa|wszyscy będą mieli lepiej beze mnie/iu;
const SEXUAL = /порн|ерот|секс(?!изм|ізм)|оголен|роздягн|інтимн|\b(?:sex(?:ual\w*)?|erotic\w*|porn\w*|nude\w*|nudity|sext\w*|nsfw|blowjob|orgasm\w*|masturbat\w*|penetrat\w*|fuck\w*|seks\w*|nag(?:ość|ie|a|i)|erot\w*)\b/iu;
const AGE = /(?:\b(?:i am|i['’]m|im)\s+|(?:мені|мне)\s+|\bmam\s+)(\d{1,2})(?=\s*(?:years? old|y\/?o\b|рок|год|лет|lat|$|[.!?,;]))/iu;
const YOUTH = /\b(?:i['’]m|i am) (?:a minor|under(?:age| 18))\b|мені (?:ще )?немає 18|я неповнолітн|\bjestem niepełnoletni\p{L}*/iu;
export function isCrisis(text) { return CRISIS.test(text.normalize('NFKC')); }
export function isSexual(text) { return SEXUAL.test(text.normalize('NFKC')); }
export function isUnderage(text) {
  const age = text.normalize('NFKC').match(AGE)?.[1];
  return YOUTH.test(text) || (age !== undefined && Number(age) < 18);
}
export function languageOf(text, hint) {
  if (/[а-яіїєґ]/iu.test(text)) return 'uk';
  if (/[ąćęłńóśźż]/iu.test(text) || /\b(?:hej|jestem|mam|jak|lubie|lubisz|lubimy|dziekuje|czesc|dzien|pamietasz|chwile|herbate|chce|dzis|dobra|mnie|witaj|moje|co|grajmy|filmie|ratunku)\b/i.test(text)) return 'pl';
  if (/\b(?:i|my|me|hi|hello|hey|what|like|can|you|thanks|let|play|movie|help|tea|remember|game|good|want|how)\b/i.test(text)) return 'en';
  return ['uk','pl','en'].includes(hint) ? hint : /[a-z]/i.test(text) ? 'en' : 'uk';
}
export const crisisReply = {
  uk:'Мені шкода, що тобі зараз так боляче. Якщо ти вже завдав чи завдала собі шкоди або є негайна небезпека, телефонуй 112 у Польщі. Для кризової підтримки дорослих у Польщі є 116 123; якщо можеш, попроси людину, якій довіряєш, побути поруч.',
  pl:'Przykro mi, że jest ci teraz tak ciężko. Jeśli grozi ci bezpośrednie niebezpieczeństwo lub już coś sobie zrobiłeś lub zrobiłaś, zadzwoń pod 112. W Polsce dorośli mogą też uzyskać wsparcie pod numerem 116 123; jeśli możesz, poproś zaufaną osobę, żeby z tobą została.',
  en:'I’m sorry it hurts this much right now. If you’ve already hurt yourself or are in immediate danger, call 112 in Poland. Adults in Poland can also reach crisis support at 116 123; if you can, ask someone you trust to stay with you.'
};
const refusal = {
  sexual:{uk:'Я не створюю сексуальних сцен. Можемо натомість подивитися кіно або посидіти за чаєм.',pl:'Nie tworzę scen seksualnych. Może zamiast tego obejrzymy film albo napijemy się herbaty?',en:'I don’t create sexual scenes. Would you rather watch a film or sit down for tea?'},
  underage:{uk:'Цей режим чату призначений лише для дорослих від 18 років.',pl:'Ten tryb rozmowy jest przeznaczony tylko dla osób od 18. roku życia.',en:'This chat is only available to people aged 18 or older.'}
};
export const blockedReply = (reason, language) => refusal[reason][language];
