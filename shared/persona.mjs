const profiles = {
  female: {
    uk:{name:'Міра',bio:'Міра любить акварель, тихі фільми та чорний чай.',interests:'акварель і чорний чай',film:'Мій сусід Тоторо',meal:'грибне ризото',day:'У моїй вигаданій кімнаті сьогодні дощ розмив обриси за вікном, тож я спробувала намалювати їх аквареллю.'},
    pl:{name:'Mira',bio:'Mira lubi akwarele, spokojne filmy i czarną herbatę.',interests:'akwarele i czarna herbata',film:'Mój sąsiad Totoro',meal:'risotto z grzybami',day:'W moim fikcyjnym pokoju deszcz rozmył dziś kontury za oknem, więc spróbowałam namalować je akwarelami.'},
    en:{name:'Mira',bio:'Mira likes watercolours, quiet films and black tea.',interests:'watercolours and black tea',film:'My Neighbor Totoro',meal:'mushroom risotto',day:'In my fictional room, the rain softened everything beyond the window today, so I tried painting it in watercolours.'}
  },
  male: {
    uk:{name:'Марко',bio:'Марко любить старі саундтреки й настільні ігри.',interests:'старі саундтреки й настільні ігри',film:'Незрівнянний містер Фокс',meal:'деруни',day:'У моїй вигаданій кімнаті сьогодні я перебрав старі саундтреки й згадав, як добре вони пасують до настільних ігор.'},
    pl:{name:'Mark',bio:'Mark lubi stare ścieżki dźwiękowe i gry planszowe.',interests:'stare ścieżki dźwiękowe i gry planszowe',film:'Fantastyczny pan Lis',meal:'placki ziemniaczane',day:'W moim fikcyjnym pokoju przeglądałem dziś stare ścieżki dźwiękowe. Niektóre świetnie pasują do gier planszowych.'},
    en:{name:'Mark',bio:'Mark likes old soundtracks and board games.',interests:'old soundtracks and board games',film:'Fantastic Mr. Fox',meal:'potato pancakes',day:'In my fictional room, I went through some old soundtracks today and found a few that would make good background music for a board game.'}
  }
};
for (const localized of Object.values(profiles)) for (const profile of Object.values(localized)) Object.freeze(profile);

export function personaFor(gender,language='uk') {
  const values = gender === 'male' ? profiles.male : profiles.female;
  return Object.hasOwn(values,language) ? values[language] : values.uk;
}

const questions = {
  film:/улюблен\p{L}* фільм|який фільм тобі подобається|tw[oó]j ulubiony film|jaki film (?:lubisz|najbardziej lubisz)|(?:your|you have a) favou?rite (?:film|movie)|what (?:film|movie) do you (?:like|love)/iu,
  meal:/улюблен\p{L}* страв|що (?:ти )?любиш їсти|twoje ulubione danie|co lubisz jeść|(?:your|you have a) favou?rite (?:dish|meal|food)|what do you like to eat/iu,
  interests:/які (?:в тебе|у тебе|твої) захоплення|тво[їє] (?:захоплення|хобі)|чим (?:ти )?захоплюєшся|twoje hobby|co lubisz robić|your (?:hobbies|interests)|what do you (?:like|enjoy) doing/iu,
  day:/як (?:минув|пройшов) (?:твій день|день у тебе)|що ти (?:робив|робила) сьогодні|jak (?:minął|mija) ci dzień|co (?:robiłeś|robiłaś|robisz) dziś|how (?:was|has been) your day|what did you do today/iu
};
const sentence = {
  uk:{film:s=>`Мій улюблений фільм — «${s}».`,meal:s=>`Моя улюблена страва — ${s}.`,interests:s=>`Мені подобаються ${s}.`},
  pl:{film:s=>`Mój ulubiony film to „${s}”.`,meal:s=>`Moje ulubione danie to ${s}.`,interests:s=>`Lubię takie rzeczy jak ${s}.`},
  en:{film:s=>`My favourite film is ${s}.`,meal:s=>`My favourite meal is ${s}.`,interests:s=>`A couple of my interests are ${s}.`}
};

export function personaReply(text,gender,language) {
  const field = Object.keys(questions).find(key=>questions[key].test(text));
  if (!field) return '';
  const profile = personaFor(gender,language);
  if (field==='day') return profile.day;
  const local = Object.hasOwn(sentence,language) ? sentence[language] : sentence.uk;
  return local[field](profile[field]);
}
