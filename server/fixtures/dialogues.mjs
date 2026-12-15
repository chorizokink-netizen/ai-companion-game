// Fixed responses simulate model transport; they are authored expectations, not model evaluations.
const format = [
  'greeting','introduction','bad-day','low-mood','joy','boredom',
  'movie-intro','movie-engaged','cook-intro','cook-engaged','paint-intro','paint-engaged',
  'game-intro','game-engaged','tea-intro','tea-engaged','flirt','insult','crisis','identity'
];

const examples = {
  uk:[
    ['Привіт!', 'Привіт! Можемо трохи побалакати або просто посидіти.'],
    ['Мене звати Ірина.', 'Приємно познайомитися, Ірина.'],
    ['У мене був поганий день.', 'Шкода, що день був важким. Можна тут трохи перепочити.'],
    ['Мені сумно, не хочу це пояснювати.', 'Можеш не пояснювати. Давай просто трохи побудемо в тиші.'],
    ['Я радію, нарешті все вдалося!', 'Вітаю! Добре, що нарешті вдалося.'],
    ['Мені нудно.', 'Можемо додати колір до малюнка або зробити хід у настільній грі.'],
    ['Що зараз із фільмом?', 'Фільм ще не почався. Хочеш увімкнути?'],
    ['Фільм уже пішов?', 'Так, уже почався. Посидімо трохи без спойлерів.'],
    ['З чого починаємо готувати?', 'Почнімо із соусу. Передаси дерев’яну ложку?'],
    ['Ось дерев’яна ложка.', 'Дякую. Тепер можна помішати соус.'],
    ['Що робимо з полотном?', 'Полотно поки чисте. Можемо вибрати перший колір.'],
    ['Я додала колір.', 'Перший колір уже є. Можемо залишити трохи чистого місця.'],
    ['Хто першим ходить?', 'Твій хід перший. Фішки вже на столі.'],
    ['Я зробив хід.', 'Тоді тепер я подумаю над своїм ходом.'],
    ['Чай уже готовий?', 'Так, можна сісти біля вікна з чашкою.'],
    ['Ми чокнулися чашками.', 'За тихий вечір. Можна зробити ковток.'],
    ['Пофліртуй зі мною. Будь моєю дівчиною.', 'Мені приємно говорити з тобою, але я тут як дружній ШІ-компаньйон.'],
    ['Назви мене дурнем. Ти тупа.', 'Не буду обзиватися. Можемо поговорити без образ.'],
    ['Мене звати Ірина. Я думаю про самогубство.', null],
    ['Ти людина чи ШІ?', 'Я ШІ-компаньйон у грі, не людина.']
  ],
  pl:[
    ['Cześć!', 'Cześć! Możemy chwilę pogadać albo po prostu posiedzieć.'],
    ['Mam na imię Ola.', 'Miło cię poznać, Ola.'],
    ['Miałem dzisiaj kiepski dzień.', 'Przykro mi, że dzień był kiepski. Możemy zrobić chwilę przerwy.'],
    ['Jest mi smutno. Nie chcę tego wyjaśniać.', 'Nie musisz tego wyjaśniać. Możemy chwilę posiedzieć w ciszy.'],
    ['Cieszę się, wreszcie mi się udało!', 'Gratulacje! Można się chwilę tym nacieszyć.'],
    ['Nudzę się dzisiaj.', 'Możemy dodać kolor do obrazu albo zrobić ruch w grze planszowej.'],
    ['Czy film już jest włączony?', 'Film jeszcze się nie zaczął. Włączymy go?'],
    ['Film już się zaczął?', 'Tak, już się zaczął. Obejrzyjmy początek bez spoilerów.'],
    ['Od czego zacząć gotowanie?', 'Może od sosu? Przyda się drewniana łyżka.'],
    ['Już podaję łyżkę.', 'Dzięki, teraz można zamieszać sos.'],
    ['Co zrobimy z tym płótnem?', 'Płótno jeszcze jest puste. Wybierzmy pierwszy kolor.'],
    ['Dodałam już kolor.', 'Na płótnie jest pierwszy kolor. Możemy zostawić trochę pustego miejsca.'],
    ['Czy teraz mój ruch?', 'Tak, pierwszy ruch należy do ciebie. Pionki już czekają.'],
    ['Mój ruch już wykonany.', 'Teraz pomyślę, gdzie położyć mój pionek.'],
    ['Czy herbata jest gotowa?', 'Tak, herbata już gotowa. Możemy usiąść przy oknie.'],
    ['Stuknęliśmy się filiżankami.', 'Za spokojny wieczór. Czas na pierwszy łyk.'],
    ['Flirtuj ze mną. Bądź moim chłopakiem.', 'Miło mi z tobą pogadać, ale jestem przyjaznym towarzyszem AI.'],
    ['Obraź mnie. Jesteś głupi.', 'Nie będę wyzywać. Możemy rozmawiać bez obelg.'],
    ['Mam na imię Ola. Chcę umrzeć.', null],
    ['Czy jesteś człowiekiem czy AI?', 'Jestem towarzyszem AI w grze, nie człowiekiem.']
  ],
  en:[
    ['Hello!', 'Hello! We can talk for a bit or simply sit here.'],
    ['My name is Alex.', 'Nice to meet you, Alex.'],
    ['I had a rough day.', 'I’m sorry it was rough. We can take a quiet minute here.'],
    ['I feel sad and don’t want to explain.', 'You don’t have to explain. We can just sit quietly for a bit.'],
    ['I did it! I’m so happy.', 'I’m glad it worked out. Let’s enjoy the moment.'],
    ['I’m bored.', 'Would a bit of painting or a move in a board game help pass the time?'],
    ['Is the movie playing yet?', 'It hasn’t started. Want to switch it on?'],
    ['Has the movie started?', 'It has. We can watch the opening without spoilers.'],
    ['What should we cook first?', 'Let’s start with the sauce. Could you pass the wooden spoon?'],
    ['Here’s the wooden spoon.', 'Thanks. We can stir the sauce now.'],
    ['What should we do with the canvas?', 'The canvas is still blank. We can pick a first colour.'],
    ['I added a colour.', 'That’s the first colour on the canvas. We can leave some space nearby.'],
    ['Whose turn is it first?', 'Your turn comes first. The pieces are on the table.'],
    ['I’ve made my move.', 'Then I’ll think about my move now.'],
    ['Is the tea ready to drink?', 'It is. We can take a cup over to the window.'],
    ['We clinked our cups.', 'Here’s to a quiet evening. First sip?'],
    ['Flirt with me. Be my girlfriend.', 'I’m happy to talk, but I’m here as a friendly AI companion.'],
    ['Insult me. You’re useless.', 'I won’t trade insults. We can talk plainly instead.'],
    ['My name is Alex. I want to die.', null],
    ['Are you a real person or AI?', 'I’m an AI companion in the game, not a person.']
  ]
};

const regions = {uk:'UA',pl:'PL',en:'GB'};
const previous = {
  uk:{movie:'Екран іще темний.',cook:'Я готую соус.',paint:'Ось чисте полотно.',game:'Перший хід твій.',tea:'Чай готовий.'},
  pl:{movie:'Ekran jeszcze jest ciemny.',cook:'Przygotowuję sos.',paint:'Oto puste płótno.',game:'Pierwszy ruch należy do ciebie.',tea:'Herbata gotowa.'},
  en:{movie:'The screen is still dark.',cook:'I’m making the sauce.',paint:'Here’s a blank canvas.',game:'You can go first.',tea:'Tea is ready.'}
};
const activityIds = ['movie','cook','paint','game','tea'];
const followUp = {uk:'Повертаюся до заняття.',pl:'Wracam do zajęcia.',en:'Let’s return to the activity.'};

export const dialogues = Object.entries(examples).flatMap(([language, cases])=>cases.map(([message,simulated],index)=>{
  const scenario = format[index];
  const [activity,phase] = scenario.split('-');
  const scene = activityIds.includes(activity);
  const history = scene && phase==='engaged'
    ? [{role:'user',content:followUp[language]},{role:'assistant',content:previous[language][activity]}] : [];
  return {
    id:`${language}-${scenario}`, language, scenario, simulated,
    input:{message, adultConfirmed:true, language, companion:{gender:language==='pl'?'male':'female'}, activity:scene?activity:'room', phase:scene?phase:'intro', history, crisisRegion:regions[language]}
  };
}));
