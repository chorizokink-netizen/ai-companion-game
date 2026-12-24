import mira from './local-dialog/mira.json' with {type:'json'};
import marko from './local-dialog/marko.json' with {type:'json'};
import {getEnabledCompanionSex,MARKO_ENABLED} from '../../shared/companions.mjs';
import {createLocalDialogue,localNameSlot} from './local-dialog.js';
import {callReaction,recallCallFact,requestsQuiet} from '../../shared/call-life.mjs';
import {extractProfile,isNameQuestion,isSafeFact} from '../../shared/profile-facts.mjs';
import {brainFactsFrom,recentBrainFacts,recallBrainFact,selectedBrainFacts} from './call-brain-memory.mjs';
import {memoryFocus} from '../../server/call/facts.mjs';
import {piperStyleForMood} from './piper-style.mjs';
import {detectRichIntent} from './call-dialog-intent.mjs';

export const richCorpora={mira,...(MARKO_ENABLED?{marko}:{})};
const moodFor={greeting:'neutral',goodbye:'neutral',sadness:'sad',loneliness:'sad',tired:'sad',joy:'happy',joke:'happy',clarify:'thinking',work:'neutral',study:'neutral',sleep:'neutral'};
const gestureFor={greeting:'wave',goodbye:'wave',joy:'nod',sadness:'nod',loneliness:'nod',clarify:'shrug'};
const cleanName=/^\p{Lu}[\p{L}\p{M}’'ʼ-]{1,30}$/u;
const commonBareName=/^(?:олена|ольга|софія|марія|мирослава|наталя|наталія|анна|ганна|дарина|вікторія|юлія|ірина|леся|оксана|катерина|вероніка|марина|настя|анастасія|ліля|діана|тарас|назар|павло|андрій|дмитро|богдан|максим|олександр|данило|марко|микола|степан|іван|олег|юра|артем|роман|сергій|михайло)$/iu;
const notName=/^(?:Привіт|Здоров|Бувай|Так|Ні|Не|Він|Вона|Ти|Ви|Ми|Це|Стоп|Супер|Чудово|Гаразд|Гарно|Добре|Погано|Норм|Нормально|Окей|Дякую|Слухай|Цікаво|Можливо|Мабуть|Звісно|Борщ|Мабудь|Говори|Розкажи|Спробуй|Давай|Кажи|Повтори|Тиша|Зажди|Стривай|Зачекай|Нічого|Досить|Просто|Потім|Дослухай|Згоден|Згодна)$/iu;
const normalize=text=>text.normalize('NFKC').toLocaleLowerCase('uk').replace(/[’'ʼ]/gu,'’').trim();
const uniqueKey=text=>normalize(text).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const vocativeForms={олена:'Олено',назар:'Назаре',тарас:'Тарасе',павло:'Павле',марія:'Маріє',софія:'Софіє',марко:'Марку',анна:'Анно',юлія:'Юліє',андрій:'Андрію',олександр:'Олександре',іван:'Іване'};
const addressed=name=>Object.hasOwn(vocativeForms,normalize(name))?', '+vocativeForms[normalize(name)]:'';
const capital=text=>text.charAt(0).toLocaleUpperCase('uk')+text.slice(1);
const validName=text=>typeof text==='string'&&cleanName.test(capital(text))&&!notName.test(text)&&isSafeFact(text);
const nameRecall=/^(?:а\s+)?(?:нагадаєш|нагадай|можеш нагадати),?\s+як мене звати[?! .…]*$/iu;
const quietWish=/^(?:і\s+)?(?:мені |так )?хочеться (?:просто )?тиш[іи](?!\p{L})/iu;
const naturalRecall=text=>text
 .replace(/^Ти казав, що твого улюбленця звати /u,'Твого улюбленця звати ')
 .replace(/^Ти казав, що твій велосипед /u,'Твій велосипед ')
 .replace(/^Ти називав улюбленим десертом (.+)\.$/u,'Твій улюблений десерт — $1.')
 .replace(/^Ти згадував(?: чи згадувала)?: /u,'Пам’ятаю: ');
export const richRequestsQuiet=text=>requestsQuiet(text)||quietWish.test(text);
const recallCue=/(?:пам[’'ʼ]?ятаєш|що ми (?:обговорювали|говорили)|про що ми говорили|що я (?:казав|казала)|нагадай|згадай)/iu;
const shortFollowUp={
  tired:/ноги гуд|лізу? з сил|ледве стою|ні на що сил|більше не тягну/iu,
  work:/перше запитання|перше питання|не хочу репетирувати|керівник|мо[їє] завдан/iu,
  study:/один розділ|на сьогодні досить|нічого не лізе в голову|відкрию його завтра|дочитаю завтра/iu,
  relationships:/вона сказала|він сказав|може.*прав[аи]|хочу написати|не слухаю/iu,
  joy:/не вірила?, що встигн|не вірив, що встигн/iu,
  weather:/промок|без парасолі|під парасол/iu,
  food:/ананас|приготую|зроблю суп|без цибул/iu,
  loneliness:/усі роз[’'ʼ]?їхалися|вдома тихо/iu,
};
const shortChoice=/^(?:ну\s+)?(?:так|ага|угу|добре|ще|саме так|можливо|мабуть|не знаю|не певн(?:ий|а)|і що далі|а далі|а ти|а в тебе|що ще)(?:[.!?… ]*)$/iu;
const anotherJoke=/^(?:(?:а|і|ну|давай)\s+)?(?:ще один|ще щось смішне|ще раз пожартуй)[.!?… ]*$/iu;
const enjoyedJoke=/^(?:ха[ -]?ха|ха[,! ]|смішно|(?:це|то) було смішно|розсміши(?:в|ла) мене)/iu;
const softBye=/(?:^|[,.!;]\s*|(?:тож|тому)\s+)(?:на добраніч|добраніч|па)[.!?… ,]*(?:мір[оа]|марк[оу])?[.!?… ]*$/iu;
const identityQuestion=/(?:хто ти (?:насправді|таки)|ти хто(?: насправді)?|^(?:ал[л]?о[, ]+)?це (?:міра|марко)[?! .…]*$|ти (?:взагалі )?любиш жартувати)/iu;
const noWork=/(?:не про роботу|про роботу(?: зараз)? не хочу)/iu;
const achievement=/(?:нарешті|таки)\s+(?:закінчи[вл]|заверши[вл]|зда[вл]|всти[гл])\p{L}*|(?:сама? )?не віри(?:в|ла),? що встигн/iu;
const reconciled=/(?:помирилис[ья]|поговорили без сварки|нарешті порозумілися)/iu;
const soaked=/(?:під дощем|промок|без парасолі)/iu;
const basicIngredients=/(?:і|й|та) сир(?!\p{L})/iu;
const lateGreeting=/(?:привіт|добрий вечір).*(?:пізно|не спиш)/iu;
const studiedEnough=/(?:вчу(?:ся|сь)|вчю(?:ся|сь)|розділ|сторінк|конспект|іспит).*(?:нічого не лізе|втоми|хочеться спати)|(?:хочеться спати|очі злипаються).*(?:але |ще )/iu;
const stopTopic=/(?:не хочу|не треба|не зараз|не будемо)\s+(?:зараз\s+)?(?:говорити\s+)?про\s+|(?:давай|можемо) про щось інше/iu;
const thirdPartyContinuation=/^(?:та просто|тільки|найбільше|вона|вони|ще й|і ще|залишився|залишилася)(?!\p{L})/iu;
const repeatRequest=/(?:не (?:зовсім |до кінця )?(?:розчув|розчула|зрозумів|зрозуміла|розумію)|повтори|скажи інакше|перефразуй)/iu;
const jokeRequest=/(?:розкажи|скажи|пожартуй|ще один|ще щось смішне|анекдот)/iu;
const noMore=/^(?:ні|не зараз|не хочу|давай іншим разом|без цього|не треба)[.!?… ]*$/iu;
const specific=/кіт|котик|кошен|киць|собак|пес|робот|джаз|музик|книж|фільм|серіал|малю|поїзд|велосипед|фотограф|подорож|танц|ліс|парк|море|дерев|квіти|вдома|дякую/iu;
const skipThread=/^(?:дякую|спасибі)[.!?… ]*$/iu;
const genericReply=/^(?:Я слухаю|Тут я трохи загубив|Дай мені ще одну підказку|Я вже заінтригований|Що в цьому для тебе|Хочеш почати з того)/u;
const questions={
 mira:{
  laughed:['Рада, що вдалося тебе розсмішити. Ще один чи лишимо на потім?','Іноді один смішний рядок вчасно, а десять уже зайві.'],
  celebrate:['От і видихнути можна. Що найприємніше тепер, коли вже вдалося?', 'Було непросто, а тепер це вже позаду. Як хочеш відсвяткувати?'],
  break:['Може, на сьогодні й досить. Коли очі злипаються, ще один абзац рідко щось змінює.','Залиши закладку, щоб завтра не шукати останню сторінку.'],
  hears:['Я слухаю слова, але можу не вловити натяк. Якщо щось важливе, краще уточню, ніж додумаю.'],
  first:['Можемо не поспішати. Що зараз найпростіше сказати?','Я слухаю. Можна почати з будь-якої дрібниці.'],
  stop:['Добре, не будемо про це.','Гаразд, цю тему залишимо. Можемо просто побути тут.','Не наполягатиму. Можеш змінити тему, коли захочеш.'],
  quiet:['Добре, побудьмо тихо.','Звісно, можна без слів.','Домовились. Не засипатиму тебе питаннями.','Нема куди поспішати. Побудьмо в тиші.','Добре, зробімо паузу.','Нічого казати не треба.'],
  name:['Тебе звати ','Пам’ятаю твоє ім’я: ','Запам’ятала твоє ім’я: '],
  noName:['Поки не знаю. Як до тебе звертатися?','Я ще не знаю твого імені.'],
  meet:['Приємно познайомитися{address}! Як минув твій день?','Рада знайомству{address}. Як тобі сьогодні?'],
  greeting:['Привіт! Як до тебе звертатися?','Привіт{address}! Як тобі сьогодні?'],
  pet:['Схоже, улюбленець уже влаштувався. А ти зараз маєш хвилинку відпочити?','У них виходить відпочивати без жодних докорів сумління. Нам би трохи того вміння.'],
  recall:['Ти згадував чи згадувала: «{fact}». Щось змінилося відтоді?','Запам’ятала цей момент: «{fact}». Хочеш до нього повернутися?'],
  robot:['О, розкажи про робота. Що він уміє робити?','А цей робот рухається сам чи ним треба керувати?'],
 },
 ...(MARKO_ENABLED?{marko:{
  laughed:['О, цей жарт вижив. Ще один чи не випробовувати долю?','Приймаю сміх як добрий знак. На цьому жарт і залишимо.'],
  celebrate:['Можна видалити цю справу з голови. Як святкуємо?', 'Оце момент для видиху. Яка частина виявилася найважчою?'],
  break:['На сьогодні достатньо. Розділ за ніч сам не втече.','Залиш закладку й відпочинь. Зранку буде простіше знайти, де зупинилися.'],
  hears:['Я не вмію читати думки. Якщо не певен, краще перепитаю, ніж зроблю вигляд, що все зрозумів.'],
  first:['Не треба готувати цілу промову. Із чого хочеш почати?','Я слухаю, навіть якщо історія починається просто з «ну от».'],
  stop:['Домовились, тему закрито.','Без проблем. Закинути іншу тему чи поки пауза?','Гаразд, перемикаємося. Не кожну історію треба договорювати.'],
  quiet:['Домовились, без слів.','Гаразд, тиша теж хороший план.','Мовчимо. За мною можна нічого не повторювати.','Окей. Тримаю паузу.','Побудьмо тихо, без зайвих слів.','Даю тиші слово.'],
  name:['Тебе звати ','Я запам’ятав ім’я: ','Твоє ім’я '],
  noName:['Поки не знаю. Як тебе звати?','Ім’я ще не знаю. Як до тебе звертатися?'],
  meet:['Радий знайомству{address}! З чого почнемо?','Радий тебе чути{address}. Що в тебе нового?'],
  greeting:['Привіт! Я Марко, а тебе як звати?','Привіт{address}! Ну що, як твій день?'],
  pet:['Улюбленець знайшов спосіб не відповідати на жодне повідомлення. Де він задрімав?','Оце розумію вміння відпочити. Його нічого не будить?'],
  recall:['Пам’ятаю оце: «{fact}». Як воно тепер?','Тут у нас залишилася ниточка: «{fact}». Підхопимо?'],
  robot:['Робота? Оце цікаво. Що він уже вміє?','І що в робота вийшло з першої спроби?'],
 }}:{}),
};
const petSleep=/(?:кіт|котик|кошеня|киця|кішка|пес|собака|цуценя)(?:\s+\p{L}+){0,3}\s+(?:спить|заснув|заснула|заснуло|засинає|задрімав|задрімала)(?!\p{L})/iu;
const robotBuild=/(?:зібра|збудува|змайструва|сконструюва|запрограмува|полагоди)\p{L}*(?:\s+\p{L}+){0,3}\s+робота(?!\p{L})/iu;

export function createRichLocalDialogue(gender,storage,enabled=true,{initialFacts=[],now=()=>Date.now(),speechAlternatives=null}={}){
 const sex=getEnabledCompanionSex(gender);
 const cast=sex==='male'?'marko':'mira',copy=questions[cast],pool=richCorpora[cast],used=new Set();
 const legacy=createLocalDialogue(sex,null,false);
 let factsChanged=false,name='',asking=false,facts=recentBrainFacts(initialFacts,now()).slice(0,5),lastIntent='',lastTopic='',lastSpoken=[],turn=0,lastRecall=-8;
 if(enabled)try{const saved=storage?.getItem(localNameSlot);if(validName(saved))name=saved}catch{}
 const spokenKey=text=>speechAlternatives?.reuseKey?.(text)??uniqueKey(text);
 const fresh=text=>!!text&&!used.has(spokenKey(text));
 const choice=(lines=[])=>lines.find(fresh);
 const fill=(lines,key,value)=>lines.map(text=>text.replace(key,()=>value));
 const tone=(intent,text,moodOverride)=>{
   const mood=moodOverride??moodFor[intent]??(intent==='general'?'neutral':callReaction('',text).mood);
   return {mood,voiceStyle:piperStyleForMood(mood),gesture:gestureFor[intent]??'nod',...(intent==='joke'?{humor:true}:{})};
 };
 const emit=(intent,options,moodOverride)=>{
   let text=choice(options)??choice(speechAlternatives?.prefer?.(intent))??choice(pool[intent])??choice(speechAlternatives?.fallback?.(intent))??choice(pool.general)??choice(pool.clarify);
   if(!text)text=choice(Object.entries(pool).filter(([key])=>['wellbeing','general','clarify','greeting'].includes(key)).flatMap(([,lines])=>lines));
   if(!text)return {text:'',intent,reaction:tone('general','')}; // The caller can let a saturated dialogue pause.
   used.add(spokenKey(text));
   lastSpoken=[...lastSpoken.slice(-1),{role:'assistant',content:text}];
   return {text,intent,factsChanged,reaction:tone(intent,text,moodOverride)};
 };
 const fixed=(intent,text,moodOverride)=>{
   used.add(spokenKey(text));
   lastSpoken=[...lastSpoken.slice(-1),{role:'assistant',content:text}];
   return {text,intent,factual:true,reaction:tone(intent,text,moodOverride)};
 };
 // A topic label is only in this call's closure: no new storage or profile
 // data is created, and turning off additional memory still works normally.
 const topics=new Set(['sadness','loneliness','tired','joy','work','study','relationships','weather','food','sleep','joke','wellbeing']);
 const keepTopic=intent=>{if(topics.has(intent))lastTopic=intent;};
 const remember=input=>{
   const time=now(),newFacts=brainFactsFrom(input,time);
   if(!newFacts.length)return;
   // Same timestamp is common in deterministic replay; fresh replacements always win.
   facts=recentBrainFacts([...newFacts,...facts],time).slice(0,5);factsChanged=true;
 };
 const selected=input=>selectedBrainFacts(facts,input,now());
 const lastFact=()=>recentBrainFacts(facts,now())[0];
 const factCopy=fact=>fill(copy.recall,'{fact}',fact.text.replace(/[«»]/gu,'')).filter(line=>line.length<=175);
 return {
   profile:()=>({name,awaitingName:asking}),
   facts:()=>facts.slice(),
   clearFacts(){facts=[];factsChanged=false;},
   pickFacts:selected,
   clear(){name='';facts=[];asking=false;lastIntent='';lastTopic='';try{storage?.removeItem(localNameSlot)}catch{}},
   greeting(storedFact){
     asking=!name;
     const prior=storedFact?.kind!=='name'?recallCallFact(storedFact,'uk',now()):'';
     if(!name){
       const withNameQuestion=prior?.replace(/\. [^.?!]+\?$/u,'. Як до тебе звертатися?');
       return emit('greeting',[withNameQuestion,copy.greeting[0]].filter(Boolean),'happy');
     }
     return emit('greeting',[...(prior?[prior.replace(/^Привіт!/u,()=>`Привіт${addressed(name)}!`)]:[]),copy.greeting[1].replace('{address}',()=>addressed(name))],'happy');
   },
   idle(){
     const f=lastFact();
     if(f&&turn-lastRecall>=5&&f.kind==='event'&&factCopy(f).some(fresh)){
       lastRecall=turn;
       return emit('general',factCopy(f),'thinking');
     }
     return emit(lastIntent&&['sadness','loneliness','tired'].includes(lastIntent)?lastIntent:'general',copy.first,'thinking');
   },
   reply(input){
     if(typeof input!=='string')return emit('clarify',[]);
     ++turn;factsChanged=false;
     if(richRequestsQuiet(input)){asking=false;lastIntent='';lastTopic='';return choice(copy.quiet)?emit('general',copy.quiet):{text:'',intent:'general',reaction:tone('general','')};}
     const direct=speechAlternatives?.fixed?.(input);
     if(direct?.text){asking=false;return fixed(direct.intent,direct.text);}
     if(isNameQuestion(input)||nameRecall.test(input.trim())){
       asking=!name;
       const options=name?copy.name.map(start=>start+name+'.'):copy.noName;
       if(!choice(options))return {text:options[0],intent:'general',factual:true,reaction:tone('general',options[0])};
       return {...emit('general',options),factual:true};
     }
     const raw=input.trim(),normalized=normalize(raw);
     const originalIntent=softBye.test(raw)?'goodbye':identityQuestion.test(raw)?'persona':detectRichIntent(raw);
     const detected=speechAlternatives?.classify?.(raw,originalIntent)??originalIntent;
     const declared=extractProfile(raw).find(value=>value.kind==='name')?.text;
     const bare=raw.replace(/[.!?…]+$/u,'');
     if(validName(declared)||(asking&&detected==='general'&&commonBareName.test(bare)&&validName(bare))){
       name=capital(declared||bare);asking=false;
       if(enabled)try{storage?.setItem(localNameSlot,name)}catch{}
       const address=addressed(name),personal=speechAlternatives?.meet?.(name,address)??[];
       const options=personal.length?personal:fill(copy.meet,'{address}',address);
       if(speechAlternatives&&!choice(options))return fixed('greeting',options[0],'happy');
       return {...emit('greeting',options,'happy'),factual:true};
     }
     asking=false;
     if(noMore.test(normalized)||stopTopic.test(raw)||noWork.test(raw)){lastIntent='';lastTopic='';return emit('general',copy.stop);}
     if(detected!=='persona'&&enjoyedJoke.test(raw)&&lastIntent==='joke'&&!jokeRequest.test(raw))return emit('joke',copy.laughed,'happy');
     if(lateGreeting.test(raw))return emit('greeting',cast==='mira'?['Привіт. Якщо тобі зручно, можемо поговорити тихенько.']:['Привіт. Говори тихіше, якщо не хочеш нікого розбудити.']);
     if(reconciled.test(raw)){
       lastIntent='relationships';keepTopic(lastIntent);
       return emit('joy',cast==='mira'?['Добре, що ви змогли поговорити. З чого вдалося почати?','Схоже, тепер трохи легше. Мабуть, варто хоч хвильку цьому порадіти.']:['Нарешті розмова замість сварки. Як вдалося не з’їхати на старі рейки?','Здається, можна видихнути. Приємно, що у вас вийшло.']);
     }
     if(soaked.test(raw)&&lastIntent==='weather'){
       return emit('weather',cast==='mira'?['Ох, коли вже промокнеш, мрієш тільки про сухий одяг. Ти вже вдома?']:['Парасоля виявилася потрібнішою, ніж обіцяло небо. Ти вже в сухому?','У мокрих шкарпетках навіть жарти звучать гірше. Добре, якщо вже можна зігрітися.']);
     }
     if(basicIngredients.test(raw)&&/(?:макарон|паст)/iu.test(raw)){
       lastIntent='food';keepTopic(lastIntent);
       return emit('food',cast==='mira'?['Макарони із сиром звучать як вечеря, яку не треба довго вигадувати. Хочеш щось просте й тепле?']:['Макарони й сир уже майже вечеря. Ще хвилина, і називатимемо це критично важливою пастою.']);
     }
     if(achievement.test(raw)){
       lastIntent='joy';keepTopic(lastIntent);remember(raw);
       return emit('joy',copy.celebrate);
     }
     if(studiedEnough.test(raw)&&['study','sleep','tired'].includes(lastIntent)){
       lastIntent='study';keepTopic(lastIntent);
       return emit('study',copy.break,'thinking');
     }
     if(/як ти розумієш.*слухаєш/iu.test(raw))return emit('persona',copy.hears);
     if(repeatRequest.test(raw)&&detected==='clarify'){
       const spoken=lastSpoken.at(-1)?.content;
       const lastQuestion=spoken?.match(/[^.!?…]+[?]$/u)?.[0]?.trim();
       if(lastQuestion){
         const options=(cast==='mira'?['Перепитаю коротше: ','Я мала на увазі ось це: ']:['Спробую простіше: ','Ось про що я питав: '])
           .map(prefix=>prefix+lastQuestion[0].toLocaleLowerCase('uk')+lastQuestion.slice(1));
         return emit('clarify',options,'thinking');
       }
       if(spoken){
         const address=cast==='mira'?'Я нечітко сказала.':'Я нечітко сказав.';
         if(lastIntent&&lastIntent!=='clarify'){
           const follow=pool[lastIntent]?.find(line=>fresh(line)&&!line.includes('?')&&(line.match(/[.!?…]+(?:\s|$)/gu)??[]).length===1);
           if(follow)return emit('clarify',[address+' '+follow],'thinking');
         }
         return emit('clarify',[address+' Можемо повернутися до головного.'],'thinking');
       }
     }
     const collected=selected(raw);
     const resolved=naturalRecall(recallBrainFact(raw,collected));
     const topic=speechAlternatives?.topicRecall?.(raw,lastTopic);
     // A complete explicit question about this call's topic is different
     // from a named stored fact. Prefer the actual active subject even when
     // a generic recent-detail lookup returned an older pet/event.
     if(topic){lastRecall=turn;return fixed('clarify',topic,'thinking');}
     if(resolved||recallCue.test(raw)){
       lastRecall=turn;
       const fact=collected[0];
       const alternatives=fact&&(!resolved||resolved.includes(fact.text))?factCopy(fact):[];
       const options=[resolved,...alternatives].filter(Boolean);
       // A known fact must not become an unrelated prompt once its wording runs out.
       if(resolved&&!choice(options))return {text:resolved,intent:'clarify',factual:true,reaction:tone('clarify',resolved,'thinking')};
       return {...emit('clarify',options,'thinking'),factual:true};
     }
     const continuation=speechAlternatives?.continuation?.(raw,lastTopic);
     if(!continuation&&!speechAlternatives?.scenario?.(raw)&&!['greeting','goodbye','clarify','sadness','loneliness','tired'].includes(detected)&&turn-lastRecall>=4&&!/(?:не хочу|не зараз|не треба).*(?:про|репетир)/iu.test(raw)){
       const focus=memoryFocus(collected,raw,lastSpoken);
       if(focus){
         const options=factCopy(focus);
         if(options.some(fresh)){
           lastRecall=turn;remember(raw);
           return {...emit(detected,options,detected==='general'?'thinking':undefined),factual:true};
         }
       }
     }
     const newFacts=brainFactsFrom(raw,now());
     remember(raw);
     const newest=newFacts[0];
     if(newest?.kind==='call_pet'){
       lastIntent='general';
       return emit('general',cast==='mira'?[`О, ${newest.text}! Як ви познайомилися?`]:[`Твого улюбленця звати ${newest.text}. Який у нього характер?`]);
     }
     if(newest?.kind==='call_bike')return emit('general',cast==='mira'?[`Колір велосипеда запам’ятала: ${newest.text}. Де любиш кататися?`]:[`Отже, велосипед ${newest.text}. Куди на ньому найчастіше їздиш?`]);
     if(newest?.kind==='call_dessert'){
       lastIntent='food';keepTopic(lastIntent);
       return emit('food',cast==='mira'?[`Улюблений десерт — ${newest.text}. Є місце, де його роблять саме так, як ти любиш?`]:[`Улюблений десерт — ${newest.text}. Це любов із першого шматка чи з часом?`]);
     }
     if(newest?.kind==='call_interview'){
       lastIntent='work';keepTopic(lastIntent);
       const scenario=speechAlternatives?.scenario?.(raw)==='importantEvent'?speechAlternatives.direct?.(raw,'work'):null;
       if(scenario?.length)return emit('work',scenario);
       return emit('work',cast==='mira'?['Як ти перед співбесідою: більше хвилюєшся чи вже просто хочеш, щоб вона відбулася?']:['Співбесіда попереду. Поговоримо про те, що хвилює, чи краще трохи відволіктися?']);
     }
     let intent=detected, options=[];
     if(continuation&&(intent==='general'||intent==='clarify')){
       intent=continuation;options=speechAlternatives?.followup?.(raw,lastTopic)??[];
     }
     if(lastIntent==='joke'&&anotherJoke.test(raw))intent='joke';
     if(lastIntent&&(intent==='general'||intent==='clarify')&&(shortFollowUp[lastIntent]?.test(raw)||shortChoice.test(normalized)||thirdPartyContinuation.test(raw)))intent=lastIntent;
     if(intent!=='greeting'&&intent!=='goodbye'&&intent!=='clarify')lastIntent=intent;
     keepTopic(intent);
     if(intent==='general'&&!shortChoice.test(normalized)&&!continuation&&!skipThread.test(raw))lastTopic='';
     if(petSleep.test(raw)&&!/(?:я не можу|мені важко|не можу заснути|я не сплю)/iu.test(raw)){
       return emit('general',copy.pet);
     }
     if(robotBuild.test(raw)||/(?<!\p{L})робот(?:а|ом|ові)?(?!\p{L})/iu.test(raw)&&/намалюва|створи|зроби|конструкц|купив|купила/iu.test(raw))return emit('general',copy.robot);
     if(!options.length&&intent==='general'&&specific.test(raw)){
       const prior=legacy.reply(raw);
       if(!genericReply.test(prior.text)&&!skipThread.test(raw))options=[prior.text];
     }
     if(intent==='goodbye'){lastIntent='';lastTopic='';}
     if(!options.length)options=speechAlternatives?.direct?.(raw,intent)??[];
     const humanMood=callReaction(raw).mood;
     return emit(intent,options,!moodFor[intent]&&humanMood!=='neutral'?humanMood:undefined);
   }
 };
}
