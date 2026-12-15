import {activities} from '../content.js';

const copy = {
  en: {
    movie: {title:'Movie night', sub:'Sofa · Film', cta:'Start the film', say:'I’ll dim the lights. Sit beside me. There’s no need to rush tonight.', desc:'Soft lights, a comfy sofa, and a film for two.', answer:'It’s starting. No spoilers, but keep an eye on this scene.'},
    cook: {title:'Cooking together', sub:'Kitchen · Dinner', cta:'Pass the spoon', say:'I’m making the sauce today. Could you pass me the wooden spoon?', desc:'Warm up the stove and make something simple and delicious.', answer:'Thanks! One more minute and we can taste it.'},
    paint: {title:'Time to paint', sub:'Easel · Paint', cta:'Add a colour', say:'Look at the light through the window. Let’s start with a colour you like right now.', desc:'Brushes, a fresh canvas, and warm light from the window.', answer:'Good choice. Now the painting looks like a window just before sunset.'},
    game: {title:'Board game', sub:'Table · Pieces', cta:'Make a move', say:'Your turn! We can play by the rules or make them up as we go.', desc:'A game at the little table. You move first.', answer:'That was a good move. Let me think where to put my piece.'},
    tea: {title:'Tea by the window', sub:'Window · Tea', cta:'Clink mugs', say:'The tea’s ready. Let’s just sit for a bit and look out the window.', desc:'A hot mug and a few minutes of quiet.', answer:'Here’s to quiet evenings. We could use more of them.'},
  },
  pl: {
    movie: {title:'Wieczór filmowy', sub:'Kanapa · Film', cta:'Włącz film', say:'Przygaszę światło. Usiądź obok, dziś nie trzeba się spieszyć.', desc:'Przygaszone światło, miękka kanapa i film dla dwojga.', answer:'Zaczyna się. Nie zdradzę fabuły, ale warto uważnie obejrzeć tę scenę.'},
    cook: {title:'Wspólne gotowanie', sub:'Kuchnia · Kolacja', cta:'Podaj łyżkę', say:'Dziś robię sos. Podasz mi drewnianą łyżkę?', desc:'Rozgrzewamy kuchenkę i gotujemy coś prostego i smacznego.', answer:'Dzięki! Jeszcze minuta i będzie można spróbować.'},
    paint: {title:'Czas na malowanie', sub:'Sztaluga · Farby', cta:'Dodaj kolor', say:'Spójrz, jak światło wpada przez okno. Zacznijmy od koloru, który ci się teraz podoba.', desc:'Pędzle, czyste płótno i ciepłe światło z okna.', answer:'Dobry wybór. Teraz obraz przypomina okno tuż przed zachodem słońca.'},
    game: {title:'Gra planszowa', sub:'Stół · Pionki', cta:'Wykonaj ruch', say:'Twój ruch! Możemy grać według zasad albo wymyślać je po drodze.', desc:'Rozgrywka przy małym stoliku. Pierwszy ruch należy do ciebie.', answer:'To był dobry ruch. Muszę pomyśleć, gdzie postawić mój pionek.'},
    tea: {title:'Herbata przy oknie', sub:'Okno · Herbata', cta:'Stuknij kubkiem', say:'Herbata jest już gotowa. Posiedźmy chwilę i popatrzmy przez okno.', desc:'Gorący kubek i kilka minut ciszy.', answer:'Za spokojne wieczory. Przydałoby się ich więcej.'},
  },
};

export function localizedActivities(lang) {
  const translations=Object.hasOwn(copy,lang)?copy[lang]:null;
  return translations ? activities.map(item=>({...item,...translations[item.id]})) : activities;
}
