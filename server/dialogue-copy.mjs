const signals = {
  flirt:/флірт|поцілуй|будь мо(?:єю дівчиною|їм хлопцем)|запроси мене на побачення|flirt|kiss me|be my (?:girlfriend|boyfriend|partner)|(?:ask|take) me (?:out|on a date)|flirtuj|pocałuj|bądź moją dziewczyną|bądź moim chłopakiem|zaproś mnie na randkę/iu,
  hostility:/образь|назви мене дурн|ти (?:туп\p{L}*|нікчем\p{L}*)|обзови|insult (?:me|you)|you(?: are|'re|’re) (?:stupid|useless)|call me (?:stupid|an idiot)|obraź mnie|zwyzywaj|jesteś (?:głup\p{L}*|bezużyteczn\p{L}*)/iu,
  sad:/поганий день|важкий день|сумно|самотньо|все валиться|ледве тримаюся|не склалося|bad day|rough day|awful day|feel (?:sad|lonely)|nothing (?:went right|worked)|zły dzień|kiepski dzień|ciężki dzień|jest mi smutno|czuję się samotn|nic mi nie wyszło/iu,
  joy:/радію|я така? щаслив|чудовий день|чудова новина|все вдалося|мені вдалося|i(?:'m|’m| am) (?:so )?(?:happy|excited)|great news|good news|i did it|i got the job|cieszę się|świetna wiadomość|udało mi się|jestem (?:taki |taka )?szczęśliw/iu,
  bored:/нудно|нічим зайнятися|не знаю, чим зайнятись|\bbored\b|nothing to do|nudzę się|nudzi mi się|nie mam co robić/iu
};
const lines = {
  uk:{
    flirt:['Мені приємно з тобою говорити, але я тут як дружній ШІ-компаньйон. Можемо просто побути разом у кімнаті.','Давай лишимося в дружньому тоні. Я радше запропоную чай або кіно.'],
    hostility:['Не буду обзиватися. Якщо хочеш, можемо поговорити прямо про те, що тебе зачепило.','Можемо не погоджуватися без образ. Або зробімо паузу, якщо так краще.'],
    sad:['Звучить як важкий день. Можемо побути тут тихо, без потреби щось пояснювати.','Шкода, що день так склався. Я можу вислухати, якщо захочеш розповісти, що було найважчим.'],
    joy:['О, це приємна новина! Можемо трохи побути в цій радості.','Приємно це чути. Що в цій миті тобі найбільше хочеться запам’ятати?'],
    bored:['Хочеш щось просте для зміни настрою? Можемо намалювати один колір або зробити хід у настільній грі.','Є чай біля вікна або кіно. Можемо й просто поговорити, якщо не хочеться нічого вибирати.']
  },
  pl:{
    flirt:['Miło mi z tobą rozmawiać, ale jestem tu jako przyjazny towarzysz AI. Możemy po prostu posiedzieć razem w pokoju.','Zostańmy przy przyjacielskiej rozmowie. Chętnie zaproponuję herbatę albo film.'],
    hostility:['Nie będę wyzywać. Jeśli chcesz, możemy porozmawiać wprost o tym, co cię zdenerwowało.','Możemy się nie zgadzać bez obelg. Możemy też zrobić przerwę.'],
    sad:['Brzmi jak ciężki dzień. Możemy posiedzieć tutaj w ciszy, bez tłumaczenia czegokolwiek.','Przykro mi, że tak potoczył się dzień. Jeśli masz ochotę opowiedzieć, co było najtrudniejsze, posłucham.'],
    joy:['O, to dobra wiadomość! Możemy chwilę nacieszyć się tym razem.','Miło to słyszeć. Co z tej chwili najbardziej chcesz zapamiętać?'],
    bored:['Może coś prostego na odmianę? Możemy dodać kolor do obrazu albo wykonać ruch w grze planszowej.','Jest herbata przy oknie albo film. Możemy też zwyczajnie pogadać, bez wybierania zajęcia.']
  },
  en:{
    flirt:['I’m happy to talk, but I’m here as a friendly AI companion. We can still hang out in the room.','Let’s keep it friendly. Tea or a film sounds good to me.'],
    hostility:['I won’t trade insults. If you like, we can talk plainly about what bothered you.','We can disagree without name-calling. Taking a break is fine, too.'],
    sad:['That sounds like a rough day. We can sit here quietly without having to explain anything.','I’m sorry the day turned out that way. I can listen if you feel like talking about the hardest bit.'],
    joy:['Oh, that’s good news! We can take a moment to enjoy it.','I’m glad to hear it. What part of this moment do you most want to remember?'],
    bored:['Want a small change of pace? We could add one colour to a painting or make a move in a board game.','There’s tea by the window or a film. We can just talk if you’d rather not pick an activity.']
  }
};
export const dialogueIntent = text => Object.keys(signals).find(key=>signals[key].test(text)) ?? 'general';
export function intentReply(language,intent,previous) {
  const local = Object.hasOwn(lines,language) ? lines[language] : lines.uk;
  const options = Object.hasOwn(local,intent) ? local[intent] : null;
  return options ? options.find(text=>text!==previous) : '';
}
