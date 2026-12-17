import {extractProfile,isSafeFact} from './profile-facts.mjs';

export const moods = ['neutral','happy','sad','surprised','thinking'];
export const gestures = ['nod','wave','shrug'];
export const idleWait = 15_000;
export const idleCooldown = 40_000;
const week = 7 * 86400_000;
const patterns = {
  sad: /сумно|засмутив|засмутил|розчарув|сумую|боляче|важко|втратив|втратила|тривожно|розплакав|поганий день|не вдалось|не вдалося|\b(?:sad|lonely|grief|sorry|heartbroken)\b|smutno|przykro|samotn/iu,
  surprised: /несподіван|раптом|уявляєш|неочікуван|здивова|не повіриш|ого[!,. ]|surpris|unexpected|you won.t believe|niespodziew|zaskocz/iu,
  happy: /раді[сєю]|пощастил|виграв|виграла|зрадів|зраділа|щаслив|чудов|ура[!,. ]|вдалося|нарешті|вітаю|перемог|отримав роботу|отримала роботу|склав іспит|\b(?:happy|excited|great|congratulations|passed|won)\b|świetn|gratul|cieszę/iu,
  thinking: /як гадаєш|думаю, чи|думаю, яку|що думаєш|порадь|не знаю|вагаюся|обираю|обирати|сумніваюся|розміркову|дай подумати|\b(?:what do you think|not sure|let me think|i wonder)\b|jak myślisz|zastanawiam|nie wiem/iu,
  wave: /^(?:привіт|бувай|до зустрічі|побачимось|вітаю|hello|hi|bye|cześć|do zobaczenia)(?![\p{L}])/iu,
  nod: /(?:^|[\s,.])(?:так|саме так|згоден|згодна|розумію|слухаю|дякую|yes|exactly|thanks|rozumiem|dziękuję)(?![\p{L}])/iu,
  shrug: /(?:не знаю|не впевнен|не певн|not sure|don.t know|nie wiem)/iu,
};
const humor=/(?:😂|🤣|(?<![\p{L}])(?:ха(?:[ -]?ха)+|хе[ -]?хе|ахаха|смішно|розсмішив|розсмішила|кумедно|анекдот|hahaha|haha|lol|that.s funny|made me laugh|śmieszne|rozśmieszy)(?![\p{L}]))/iu;
const reactionMoods=['sad','surprised','happy','thinking'];
export function callReaction(message='',reply='',{opening=false,blocked=false,crisis=false}={}) {
  if(crisis) return {mood:'sad',gesture:null};
  if(blocked) return {mood:'neutral',gesture:null};
  if(opening) return {mood:'happy',gesture:null}; // The framing sequence owns the first wave.
  if(patterns.wave.test(message.trim()))return {mood:'neutral',gesture:'wave'};
  if(humor.test(message)||humor.test(reply))return {mood:'happy',gesture:null,humor:true};
  const mood=reactionMoods.find(k=>patterns[k].test(message))
    ??reactionMoods.find(k=>patterns[k].test(reply))??'neutral';
  const gesture=mood==='sad'||mood==='happy'?'nod'
    : mood==='thinking'&&(patterns.shrug.test(reply)||patterns.shrug.test(message))?'shrug'
    : patterns.nod.test(message)||patterns.nod.test(reply)?'nod':null;
  return {mood,gesture};
}
export function readReaction(data,fallback) {
  return moods.includes(data?.mood)
    ? {mood:data.mood,gesture:gestures.includes(data.gesture)?data.gesture:null,...(fallback?.humor&&data.mood!=='sad'?{humor:true}:{})}
    : fallback;
}

const moodCopy={
  uk:{low:'тобі було сумно',anxious:'тобі було тривожно',tired:'тобі бракувало сил',happy:'тобі було радісно',calm:'тобі було спокійно'},
  pl:{low:'było ci smutno',anxious:'czułeś lub czułaś niepokój',tired:'brakowało ci sił',happy:'było ci radośnie',calm:'było ci spokojnie'},
  en:{low:'you felt low',anxious:'you felt anxious',tired:'you were tired',happy:'you felt happy',calm:'you felt calm'},
};
const recap={
  uk:{name:n=>'Привіт, '+n+'! Як ти сьогодні?',mood:m=>'Привіт! Минулого разу ти казав чи казала, що '+m+'. Як ти зараз?',topic:t=>'Привіт! Минулого разу ти згадував чи згадувала: «'+t+'». Хочеш про це поговорити?'},
  pl:{name:n=>'Cześć, '+n+'! Jak się dziś masz?',mood:m=>'Cześć! Ostatnio mówiłeś lub mówiłaś, że '+m+'. Jak jest teraz?',topic:t=>'Cześć! Ostatnio wspominałeś lub wspominałaś: „'+t+'”. Chcesz o tym porozmawiać?'},
  en:{name:n=>'Hi, '+n+'! How are you today?',mood:m=>'Hi! Last time you said '+m+'. How are you feeling now?',topic:t=>'Hi! Last time you mentioned “'+t+'”. Want to talk about it?'},
};
const moodEntries=[
  ['low',/^(?:мені сумно|i feel sad|jest mi smutno)[.! ]*$/iu],
  ['anxious',/^(?:мені тривожно|i feel anxious|martwię się)[.! ]*$/iu],
  ['tired',/^(?:я втоми(?:вся|лась|лася)|i feel tired|jestem zmęczon[ay])[.! ]*$/iu],
  ['happy',/^(?:я радію|мені радісно|i feel happy|jestem szczęśliw[ay])[.! ]*$/iu],
  ['calm',/^(?:мені спокійно|i feel calm|czuję spokój)[.! ]*$/iu],
];
const detail=/^(?:я (?:люблю|обожнюю|захоплююсь|планую)|(?:у мене (?:завтра|сьогодні)|(?:завтра|сьогодні) (?:я|у мене))|i (?:like|love|plan to|have)|(?:lubię|planuję|jutro mam))\s+[^!.?\n;]{2,96}/iu;
const additionalPrivate=/\p{N}|@|https?:|парол|секрет|банк|діагноз|хвороб|телефон|адрес|password|secret|diagnos|phone|address|hasło|adres/iu;
function safeDetail(text){
  return typeof text==='string'&&text.length>0&&text.length<=120&&isSafeFact(text)&&!additionalPrivate.test(text);
}
export function browserCallFact(message,now=Date.now()) {
  const clean=message.normalize('NFKC').trim();
  const found=detail.exec(clean)?.[0];
  const name=extractProfile(clean).find(f=>f.kind==='name')?.text;
  const mood=moodEntries.find(([,re])=>re.test(clean))?.[0];
  if(found&&safeDetail(found))return {kind:'event',text:found,updatedAt:now};
  if(mood)return {kind:'mood',text:mood,updatedAt:now};
  if(safeDetail(name))return {kind:'name',text:name,updatedAt:now};
  return null;
}
export function recallCallFact(fact,language,now=Date.now()){
  const copy=recap[language]??recap.uk;
  if(!fact||!Number.isFinite(fact.updatedAt)||fact.updatedAt>now||now-fact.updatedAt>week||!safeDetail(fact.text))return '';
  if(fact.kind==='mood'){
    const value=(moodCopy[language]??moodCopy.uk)[fact.text];
    return typeof value==='string'?copy.mood(value):'';
  }
  if(fact.kind==='name')return copy.name(fact.text);
  if(['plan','event','interest'].includes(fact.kind))return copy.topic(fact.text);
  return '';
}
const nudges={
  uk:['Як ти зараз? Можемо й просто помовчати.','Є щось, про що тобі хочеться поговорити?','Хочеш розповісти про щось приємне за сьогодні?'],
  pl:['Jak się teraz czujesz? Możemy też chwilę pomilczeć.','Chcesz o czymś porozmawiać?','Czy dziś wydarzyło się coś miłego, o czym chcesz opowiedzieć?'],
  en:['How are you feeling? We can also just sit quietly.','Is there anything you’d like to talk about?','Want to tell me about something nice from today?'],
};
export function nextSilencePrompt(state,now,language) {
  if(state.quiet||(state.idleNudges??0)>=2||now-state.lastActivity<idleWait||now-state.lastPrompt<idleCooldown)return '';
  const lines=nudges[language]??nudges.uk;
  return lines[state.promptCount%lines.length];
}
export const requestsQuiet = text => /помовч|без запитань|не хочу говорити|let.s (?:be quiet|sit in silence)|no questions|nie chcę rozmawiać|pomilcz/iu.test(text);
