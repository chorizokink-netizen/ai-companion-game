const numbers = Object.freeze({
  PL: ['112','116 123'],
  UA: ['112','7333'],
  GB: ['999','116 123']
});

const copy = {
  uk: {
    opening: 'Мені шкода, що тобі зараз так боляче.',
    urgent: 'Якщо ти вже нашкодив чи нашкодила собі або є негайна небезпека,',
    local: 'зателефонуй до місцевої служби екстреної допомоги.',
    phone: number => `телефонуй ${number}.`,
    country: {PL:'Якщо ти в Польщі',UA:'Якщо ти в Україні',GB:'Якщо ти у Великій Британії'},
    support: number => `Для кризової підтримки також можна зателефонувати ${number}.`,
    nearby: 'Якщо можеш, попроси людину, якій довіряєш, побути поруч.',
    labels: ['Екстрена допомога','Кризова підтримка']
  },
  pl: {
    opening: 'Przykro mi, że jest ci teraz tak ciężko.',
    urgent: 'Jeśli coś sobie zrobiłeś lub zrobiłaś albo grozi ci bezpośrednie niebezpieczeństwo,',
    local: 'zadzwoń pod lokalny numer alarmowy.',
    phone: number => `zadzwoń pod ${number}.`,
    country: {PL:'Jeżeli jesteś w Polsce',UA:'Jeżeli jesteś w Ukrainie',GB:'Jeżeli jesteś w Wielkiej Brytanii'},
    support: number => `Możesz też uzyskać wsparcie w kryzysie pod numerem ${number}.`,
    nearby: 'Jeśli możesz, poproś zaufaną osobę, żeby z tobą została.',
    labels: ['Numer alarmowy','Wsparcie w kryzysie']
  },
  en: {
    opening: 'I’m sorry it hurts this much right now.',
    urgent: 'If you’ve already hurt yourself or are in immediate danger,',
    local: 'call your local emergency services.',
    phone: number => `call ${number}.`,
    country: {PL:'If you’re in Poland',UA:'If you’re in Ukraine',GB:'If you’re in the United Kingdom'},
    support: number => `You can also call ${number} for crisis support.`,
    nearby: 'If you can, ask someone you trust to stay with you.',
    labels: ['Emergency services','Crisis support']
  }
};

const countryNames = {
  uk:{PL:'Польща',UA:'Україна',GB:'Велика Британія'},
  pl:{PL:'Polska',UA:'Ukraina',GB:'Wielka Brytania'},
  en:{PL:'Poland',UA:'Ukraine',GB:'United Kingdom'}
};

const knownRegion = region => typeof region === 'string' && Object.hasOwn(numbers,region) ? region : null;
const languageOfCopy = lang => typeof lang === 'string' && Object.hasOwn(copy,lang) ? lang : 'uk';

export function safetyRegion(selection, deviceLocales) {
  if (selection === 'other') return null;
  const explicit = knownRegion(selection);
  if (explicit) return explicit;
  // Language alone is not a country. Use only the first locale's explicit region.
  const preferred = typeof deviceLocales === 'string' ? deviceLocales : deviceLocales?.[0];
  if (!preferred) return null;
  try { return knownRegion(new Intl.Locale(preferred).region); }
  catch { return null; }
}

export function crisisMessage(lang, region) {
  const ui = copy[languageOfCopy(lang)];
  const country = knownRegion(region);
  if (!country) return [ui.opening,`${ui.urgent} ${ui.local}`,ui.nearby].join(' ');
  const [emergency,support] = numbers[country];
  return [ui.opening,`${ui.urgent} ${ui.local}`,`${ui.country[country]}: ${ui.phone(emergency)} ${ui.support(support)}`,ui.nearby].join(' ');
}

export function crisisResources(lang, region) {
  const language = languageOfCopy(lang);
  const country = knownRegion(region);
  if (!country) return [];
  return numbers[country].map((number,i) => ({
    number,
    href: `tel:${number.replace(/ /g,'')}`,
    label: `${copy[language].labels[i]} (${countryNames[language][country]})`
  }));
}
