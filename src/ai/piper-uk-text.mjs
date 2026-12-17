// Speech-only Ukrainian frontend. Leave the displayed caption untouched.
// The character-based Piper model's vocabulary is lower-case Ukrainian plus punctuation.
const units = ['нуль','один','два','три','чотири','пʼять','шість','сім','вісім','девʼять'];
const teens = ['десять','одинадцять','дванадцять','тринадцять','чотирнадцять','пʼятнадцять','шістнадцять','сімнадцять','вісімнадцять','девʼятнадцять'];
const tens = ['','','двадцять','тридцять','сорок','пʼятдесят','шістдесят','сімдесят','вісімдесят','девʼяносто'];
const hundreds = ['','сто','двісті','триста','чотириста','пʼятсот','шістсот','сімсот','вісімсот','девʼятсот'];
const scales = [null,['тисяча','тисячі','тисяч'],['мільйон','мільйони','мільйонів'],['мільярд','мільярди','мільярдів'],['трильйон','трильйони','трильйонів']];
const fractions = [['десята','десяті','десятих'],['сота','соті','сотих'],['тисячна','тисячні','тисячних']];
const hourOrdinal = ['нульовій','першій','другій','третій','четвертій','пʼятій','шостій','сьомій','восьмій','девʼятій','десятій','одинадцятій','дванадцятій','тринадцятій','чотирнадцятій','пʼятнадцятій','шістнадцятій','сімнадцятій','вісімнадцятій','девʼятнадцятій','двадцятій','двадцять першій','двадцять другій','двадцять третій'];

function plural(n, forms) {
  const last = n % 10, tail = n % 100;
  return forms[tail >= 11 && tail <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
}

function triplet(n, feminine) {
  const h = Math.floor(n / 100), r = n % 100, u = r % 10;
  const unit = feminine && u === 1 ? 'одна' : feminine && u === 2 ? 'дві' : units[u];
  return [hundreds[h], r >= 10 && r <= 19 ? teens[r - 10] : [tens[Math.floor(r / 10)],u ? unit : ''].filter(Boolean).join(' ')].filter(Boolean).join(' ');
}

function digits(s) {
  return [...s].map(x => units[Number(x)]).join(' ');
}

function cardinal(s, feminine = false) {
  if (s.length > scales.length * 3 || (s.length > 1 && s[0] === '0')) return digits(s);
  if (!Number(s)) return units[0];
  const parts = [];
  for (let end = s.length, scale = 0; end > 0; end -= 3, scale++) {
    const n = Number(s.slice(Math.max(0, end - 3), end));
    if (n) parts.unshift(triplet(n, scale === 1 || (scale === 0 && feminine)) + (scale ? ' ' + plural(n, scales[scale]) : ''));
  }
  return parts.join(' ');
}

function spokenNumber(text, feminine) {
  const prefix = text[0] === '-' ? 'мінус ' : text[0] === '+' ? 'плюс ' : '';
  const [whole, fraction] = (prefix ? text.slice(1) : text).split(/[,.]/u);
  if (fraction === undefined) return prefix + cardinal(whole, feminine);
  if (fraction.length > fractions.length || Number(fraction) === 0) return prefix + cardinal(whole, feminine) + ' кома ' + digits(fraction);
  return prefix + cardinal(whole, true) + ' ' + plural(Number(whole), ['ціла','цілі','цілих']) + ' ' +
    cardinal(String(Number(fraction)), true) + ' ' + plural(Number(fraction), fractions[fraction.length - 1]);
}

const timeWords = (match, at, hh, mm) => {
  const h = Number(hh), m = Number(mm);
  if (h > 23) return match;
  const minutes = m ? cardinal(String(m), true) + ' ' + plural(m, ['хвилина','хвилини','хвилин']) : '';
  if (at) return `о ${hourOrdinal[h]}${m ? (m < 10 ? ' нуль ' : ' ') + cardinal(String(m)) : ''}`;
  return [cardinal(String(h), true) + ' ' + plural(h, ['година','години','годин']), minutes].filter(Boolean).join(' ');
};

const words = {
  ai:'штучний інтелект', youtube:'ютуб', iphone:'айфон', piper:'пайпер', openai:'оупен ей ай',
  wifi:'вай фай', ok:'окей', sms:'ес ем ес', tv:'телебачення', chatgpt:'чат джі пі ті',
  api:'ей пі ай', url:'ю ар ел', pdf:'пі ді еф', usb:'ю ес бі', gps:'джі пі ес', pc:'пі сі', bbc:'бі бі сі',
  instagram:'інстаграм', telegram:'телеграм', whatsapp:'вотсап', netflix:'нетфлікс', google:'гугл', spotify:'спотіфай', zoom:'зум', nasa:'наса', nato:'нато', hr:'ейч ар', it:'ай ті', unesco:'юнеско',
};
const latin = {
  shch:'щ',zh:'ж',kh:'х',sh:'ш',ch:'ч',ts:'ц',ya:'я',yu:'ю',ye:'є',yi:'ї',ph:'ф',th:'т',
  a:'а',b:'б',c:'к',d:'д',e:'е',f:'ф',g:'г',h:'х',i:'і',j:'дж',k:'к',l:'л',m:'м',n:'н',o:'о',
  p:'п',q:'к',r:'р',s:'с',t:'т',u:'у',v:'в',w:'в',x:'кс',y:'і',z:'з',
};

const months=['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
const ordinalGen=['','першого','другого','третього','четвертого',"п'ятого",'шостого','сьомого','восьмого',"дев'ятого",'десятого','одинадцятого','дванадцятого','тринадцятого','чотирнадцятого',"п'ятнадцятого",'шістнадцятого','сімнадцятого','вісімнадцятого',"дев'ятнадцятого"];
const ordinalTens={20:'двадцятого',30:'тридцятого',40:'сорокового',50:"п'ятдесятого",60:'шістдесятого',70:'сімдесятого',80:'вісімдесятого',90:"дев'яностого"};
const ordinalHundreds={100:'сотого',200:'двохсотого',300:'трьохсотого',400:'чотирьохсотого',500:"п'ятисотого",600:'шестисотого',700:'семисотого',800:'восьмисотого',900:"дев'ятисотого"};
function dateOrdinal(n){
  if(n<20)return ordinalGen[n];
  if(n%1000===0)return n===1000?'тисячного':'двотисячного';
  if(n%100===0)return [n>=1000?cardinal(String(n-n%1000)):'',ordinalHundreds[n%1000]].filter(Boolean).join(' ');
  if(n%10===0)return [n>=100?cardinal(String(n-n%100)):'',ordinalTens[n%100]].filter(Boolean).join(' ');
  const tail=n%100<20?n%100:n%10;
  return [cardinal(String(n-tail)),ordinalGen[tail]].join(' ');
}
function dateWords(day,month,year,accusative=false){
  const d=Number(day),m=Number(month),y=year?Number(year):null;
  if(m<1||m>12||d<1||d>(m===2?(y&&!(y%4===0&&(y%100!==0||y%400===0))?28:29):[4,6,9,11].includes(m)?30:31))return null;
  if(y!==null&&(y<1000||y>2999))return null;
  const dayName=dateOrdinal(d);
  return (accusative?dayName.replace(/тього$/u,'тє').replace(/ого$/u,'е'):dayName)+' '+months[m-1]+(y?' '+dateOrdinal(y)+' року':'');
}

const shortWords={
  ок:'окей', ші:'штучний інтелект', зсу:'зе ес у', влк:'ве ел ка', єс:'європейський союз',
  сша:'сполучені штати', оон:'о о ен', тц:'торговий центр', тцк:'те це ка',
};
const latinLetterNames={
  a:'ей',b:'бі',c:'сі',d:'ді',e:'і',f:'еф',g:'джі',h:'ейч',i:'ай',j:'джей',k:'кей',l:'ел',
  m:'ем',n:'ен',o:'оу',p:'пі',q:"к'ю",r:'ар',s:'ес',t:'ті',u:'ю',v:'ві',w:'дабл ю',x:'екс',y:'вай',z:'зі',
};

// The text-trained model has an explicit combining-acute token (45).
// Keep it out of rendered captions and viseme text. Avoid ambiguous homographs.
const accents=new Map(Object.entries({
  привіт:'приві́т', окей:'оке́й', дякую:'дя́кую', сьогодні:'сього́дні', завтра:'за́втра',
  вчора:'вчо́ра', зараз:'за́раз', завжди:'завжди́', разом:'ра́зом', цікаво:'ціка́во',
  розумію:'розумі́ю', розкажи:'розкажи́', розповісти:'розповісти́', запитання:'запита́ння',
  обирай:'обира́й', ласка:'ла́ска', напевно:'напе́вно', можливо:'можли́во',
  звичайно:'звича́йно', справді:'спра́вді', приємно:'приє́мно', чудово:'чудо́во',
  радість:'ра́дість', сумно:'су́мно', важко:'ва́жко', співбесіда:'співбе́сіда',
  десерт:'десе́рт', прогулянка:'прогу́лянка', телефон:'телефо́н', аквареллю:'акваре́ллю',
}));
export function accentPiperUkrainian(input){
  return String(input).replace(/[а-щьюяєіїґ\u0301]['а-щьюяєіїґ\u0301-]*/gu,word=>accents.get(word)??word);
}

const unitForms = {
  'хв':['хвилина','хвилини','хвилин'],
  'год':['година','години','годин'],
  'сек':['секунда','секунди','секунд'],
};

export function normalizePiperUkrainian(input) {
  let text = String(input ?? '').slice(0, 1200)
    // Keep digits in ordinary text, not their keycap emoji forms.
    .replace(/[0-9#*]\uFE0F?\u20E3/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0E\uFE0F]/gu, ' ')
    .normalize('NFKC')
    .replace(/[ʼ’‘`´＇]/gu, "'")
    .replace(/−/gu, '-')
    // No web addresses or email addresses are vocalized. Keep trailing sentence punctuation.
    .replace(/\b(?:(?:https?:\/\/|www\.)[^\s<>"']+|[a-z\d_.+-]+@[a-z\d.-]+\.[a-z]{2,}|[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:com|org|net|ua|io|pl|gov|edu)(?:\/[^\s<>"']*)?)/giu,
      m => ' ' + (m.match(/[.!?,;:]+$/u)?.[0] ?? ''))
    // Spell unknown uppercase Latin initialisms, but preserve known brand pronunciations.
    .replace(/\bwi[ -]?fi\b/giu,'вай фай')
    .replace(/(?<![\p{L}])[A-Z]{2,6}(?![\p{L}])/gu,word=>{
      const lower=word.toLowerCase();
      return Object.hasOwn(words,lower)?words[lower]:[...lower].map(c=>latinLetterNames[c]).join(' ');
    })
    .toLowerCase()
    .replace(/(?<![\p{L}])(?:ок|ші|зсу|влк|єс|сша|оон|тц|тцк)(?![\p{L}])/gu,word=>shortWords[word])
    .replace(/\b(\d{4})-(\d{2})-(\d{2})(?![\d-])/gu,(all,y,m,d)=>dateWords(d,m,y)??all)
    .replace(/\b(\d{1,2})([./])(\d{1,2})\2(\d{4})(?!\d)/gu,(all,d,_sep,m,y)=>dateWords(d,m,y)??all)
    .replace(/(?<!\p{L})(на|до|від|після|дата|з)\s+(\d{1,2})[./](\d{2})(?!\d|[./]\d)/gu,
      (all,lead,d,m)=>{const date=dateWords(d,m,null,lead==='на');return date?lead+' '+date:all})
    .replace(/(?:\+\d{1,3}[ -])?(?:\(\d{2,4}\)[ -]|\d{3}[ -])\d{3}[ -]\d{2}[ -]\d{2}(?!\d)/gu,
      m => digits(m.replace(/\D/gu, '')))
    .replace(/\d{1,3}(?:[ \u00a0\u202f\u2009]\d{3})+(?!\d)/gu, m => m.replace(/\s/gu, ''))
    .replace(/(?<![\p{L}\d:])(?:(о|об)\s+)?([0-2]?\d):([0-5]\d)(?![\d:])/gu, timeWords)
    .replace(/(?<!\d)([+-]?\d+(?:[,.]\d+)?)\s*%/gu, (_, value) => spokenNumber(value, false) + ' ' +
      (/[,.]/u.test(value) ? 'відсотка' : plural(Math.abs(Number(value)), ['відсоток','відсотки','відсотків'])))
    .replace(/(?<!\d)([+-]?\d+(?:[,.]\d+)?)\s*°(?:\s*[cс])?/gu, (_, value) => spokenNumber(value, false) + ' ' +
      (/[,.]/u.test(value) ? 'градуса' : plural(Math.abs(Number(value)), ['градус','градуси','градусів'])))
    .replace(/(?<![\p{L}\d])([+-]?\d+)\s+(хв|год|сек)(?!\p{L})/gu,
      (_, value, unit) => spokenNumber(value, true) + ' ' + plural(Math.abs(Number(value)), unitForms[unit]))
    .replace(/([+-]?\d+(?:[,.]\d+)?)/gu, (value, _match, offset, source) => {
      // The simple cardinal gender cue handles frequent counted time and everyday units.
      const following = source.slice(offset + value.length);
      return spokenNumber(value, /^\s+(?:хвилин|годин|секунд|д[іо]б|чаш|пляш|таріл|книж|книг|гривн)/u.test(following));
    })
    .replace(/[a-z]+/gu, word => Object.hasOwn(words, word) ? words[word] : word.replace(/shch|zh|kh|sh|ch|ts|ya|yu|ye|yi|ph|th|[a-z]/gu, key => latin[key]))
    .replace(/[ёыъэ]/gu, c => ({'ё':'йо','ы':'и','ъ':"'",'э':'е'})[c])
    .replace(/[…]+|\.{2,}/gu, '.')
    .replace(/ʼ/gu, "'")
    .replace(/[–—]/gu, ', ')
    .replace(/[^а-щьюяєіїґ\u0301\u0306\u0308\s!',\-.:;?]/gu, ' ')
    .replace(/(?<![а-щьюяєіїґ])['-]+|['-]+(?![а-щьюяєіїґ])/gu, ' ')
    .replace(/\s+([,.!?;:])/gu, '$1')
    .replace(/[,.!?;:]{2,}/gu, marks => marks.includes('?') ? '?' : marks.includes('!') ? '!' : marks.at(-1))
    .replace(/([,.!?;:])\s*/gu, '$1 ')
    .replace(/^[\s,.!?;:]+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return /[а-щьюяєіїґ]/u.test(text) ? text : '';
}
