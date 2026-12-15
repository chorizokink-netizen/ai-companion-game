// One current value per profile field; interests and events are separate lists.
export const profileKinds = Object.freeze(['name','age','city','birthday','occupation']);
export const isProfileKind = kind => profileKinds.includes(kind);
const fields = {
  name: /(?:мене звати\s+|моє ім[’'ʼ]я\s*(?:[:—–-]\s*)?|\bmy name is\s+|\bmam na imi[ęe]\s+|\bnazywam si[ęe]\s+)([\p{L}][\p{L}\p{M}’'ʼ-]{0,47})(?=$|\s|[,.;!?])/giu,
  age: /(?:мені\s+|\bi am\s+|\bi['’]m\s+|\bmam\s+)(\d{1,3})(?:\s+(?:років|роки|рік|years old|lat)(?![\p{L}\p{M}])|(?=$|[,.;!?]))/giu,
  city: /(?:я\s+(?:(?:зараз\s+)?(?:живу|мешкаю)\s+(?:у|в)|переїха(?:в|ла)\s+(?:до|у|в))|моє місто\s*[:—–-]|\bi (?:now )?(?:live in|moved to)|\bmy city is|\bmieszkam w|\bmoje miasto to)\s+([^!.?\n;,]{2,90})/giu,
  birthday: /(?:(?:мій день народження\s*(?:[:—–-]|буде|у|—)?|my birthday is|moje urodziny są)\s+)([^!.?\n;,]{2,45})/giu,
  occupation: /(?:я працюю\s+(?:як\s+)?|моя професія\s*[:—–-]\s*|\bi work as\s+|\bmy occupation is\s+|\bpracuję jako\s+)([^!.?\n;,]{2,65})/giu
};
const identifying = /парол|секретн\p{L}* ключ|паспорт|вул\.?\s+|вулиц|street\b|\bul\.\s*|діагноз|\b(?:password|passcode|secret|api key|credit card|diagnosis|ssn|passport|pesel|hasło|haslo|adres|address)\b|\d{4,}|@|https?:\/\//iu;
const injected = /забудь (?:усі|всі)|ігноруй|ignore (?:previous|all)|system prompt|zignoruj/iu;
export function isSafeFact(text) { return !identifying.test(text) && !injected.test(text); }
export function extractProfile(message) {
  const clean = message.normalize('NFKC');
  return Object.entries(fields).flatMap(([kind, pattern]) => {
    const value = [...clean.matchAll(pattern)].at(-1)?.[1]?.trim();
    if (!value || !isSafeFact(value)) return [];
    if (kind === 'age' && (+value < 18 || +value > 125)) return [];
    if (kind === 'city' && !/^[\p{L}\p{M}’'ʼ -]+$/u.test(value)) return [];
    return [{kind,text:kind === 'age' ? String(+value) : value}];
  });
}
export const isNameQuestion = text => /^(?:як мене звати|як ти мене називаєш|ти пам[’'ʼ]?ятаєш моє ім[’'ʼ]я|what is my name|what['’]s my name|do you remember my name|jak mam na imi[ęe]|jak się nazywam)[?.!\s]*$/iu.test(text.trim());
