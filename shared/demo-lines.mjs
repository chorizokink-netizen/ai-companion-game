// Each row contains an authored Ukrainian, Polish and English alternative.
// Lines describe only the shared activity; they don't infer emotions or invent user details.
const rows={
room:[
['Я сьогодні за тишу й тепле світло. А тобі зараз більше хочеться розмови чи паузи?','Dziś wybieram ciszę i ciepłe światło. Masz ochotę porozmawiać czy chwilę odpocząć?','I’m in the mood for quiet and warm light. Would you rather talk or take a breather?'],
['Яка дрібниця сьогодні привернула твою увагу? Може, звук, запах або чиясь фраза.','Co drobnego zwróciło dziś twoją uwagę? Może dźwięk, zapach albo czyjeś słowa.','What little thing caught your attention today? A sound, a smell, or something someone said?'],
['Уявімо, що зараз можна ввімкнути один альбом. Що обираєш?','Wyobraź sobie, że możemy włączyć jeden album. Co wybierasz?','Imagine we could put on one album right now. What would you pick?'],
['Якби цей вечір мав назву, моя пропозиція була б «Світло у вікні». Яка назва пасує тобі?','Gdyby ten wieczór miał tytuł, mój brzmiałby „Światło w oknie”. A twój?','If this evening had a title, mine would be “A Light in the Window”. What would yours be?'],
['Мені цікаво, що ти помічаєш першим у новому місці. Я часто обираю світло.','Co zauważasz najpierw w nowym miejscu? Mnie zwykle przyciąga światło.','What do you notice first in a new place? My eye usually goes to the light.'],
['Можемо побалакати про щось буденне. Що для тебе робить кімнату затишною?','Możemy pogadać o czymś zwyczajnym. Co sprawia, że w pokoju jest przytulnie?','We could talk about something ordinary. What makes a room feel cosy to you?'],
['Що останнім часом приємно здивувало тебе, навіть зовсім трохи?','Co cię ostatnio miło zaskoczyło, choćby odrobinę?','What pleasantly surprised you lately, even a little?'],
['Мені подобаються історії, які починаються з дрібниці. Пригадуєш таку?','Lubię historie, które zaczynają się od drobiazgu. Przychodzi ci jakaś do głowy?','I like stories that start with a small detail. Can you think of one?'],
['Давай уявимо ідеальну годину без справ. На що її витратиш?','Wyobraź sobie godzinę bez żadnych obowiązków. Jak ją spędzisz?','Imagine an hour with nothing you have to do. How would you spend it?'],
['Хочеться зараз трохи прочинити вікно. Яка погода пасувала б до цього вечора?','Mam ochotę uchylić okno. Jaka pogoda pasowałaby do tego wieczoru?','I’d crack the window open. What weather would suit this evening?'],
['Можна спробувати маленьку гру: опиши день трьома словами. Якими вони будуть?','Zagrajmy w małą grę: opisz dzień trzema słowami. Jakimi?','Want to try a little game? Describe your day in three words.'],
['Про що тобі цікаво говорити, навіть коли на це є лише п’ять хвилин?','O czym lubisz rozmawiać, nawet gdy masz tylko pięć minut?','What do you enjoy talking about, even if you only have five minutes?'],
['Я люблю питання без правильної відповіді. Наприклад: світанок чи пізній вечір?','Lubię pytania bez jednej dobrej odpowiedzi. Na przykład: świt czy późny wieczór?','I like questions with no right answer. For instance: sunrise or late evening?'],
['Іноді цікаво просто помітити, що навколо. Яка річ поруч із тобою має свою історію?','Czasem warto się po prostu rozejrzeć. Która rzecz obok ciebie ma swoją historię?','Sometimes it’s nice just to look around. What’s something nearby with a story behind it?'],
['Можемо змінити тему або затриматися на цій. Що тобі зараз цікавіше?','Możemy zmienić temat albo zostać przy tym. Na co masz teraz większą ochotę?','We can switch topics or stay with this one. Which sounds better right now?'],
],
movie:[
['У кіно мені подобається, коли музика не пояснює, що відчувати. Який саундтрек тобі запам’ятався?','Lubię, gdy muzyka w filmie nie mówi, co mamy czuć. Jaka ścieżka dźwiękowa zapadła ci w pamięć?','I like when a film’s music doesn’t tell me how to feel. What soundtrack has stayed with you?'],
['Мені цікаво, як перші кадри задають настрій фільму. Що тобі впало в око?','Ciekawi mnie, jak pierwsze ujęcia nadają filmowi nastrój. Co przykuło twoją uwagę?','I like seeing how the opening shots set the mood. What stood out to you?'],
['Деякі фільми виграють від довгих пауз. Тобі подобається повільне кіно?','Niektórym filmom służą długie pauzy. Lubisz kino w wolnym tempie?','Some films are better for their long pauses. Do you enjoy slow-paced films?'],
['Я завжди дивлюся на те, що відбувається на задньому плані. Ти помічаєш такі деталі?','Zawsze patrzę, co dzieje się w tle. Też zwracasz uwagę na takie szczegóły?','I always look at what’s happening in the background. Do you notice those details too?'],
['Часом один кадр вартий цілого діалогу. Який кадр із фільму хочеться повісити на стіну?','Czasem jeden kadr jest wart całej rozmowy. Jaki kadr z filmu pasuje na twoją ścianę?','Sometimes one shot is worth a whole conversation. What film frame would you hang on a wall?'],
['Я за те, щоб не вгадувати фінал уголос. А ти любиш обговорювати свої здогадки?','Wolę nie zgadywać zakończenia na głos. A ty lubisz dzielić się teoriami?','I prefer not to guess the ending out loud. Do you like talking through your theories?'],
['У фільмах я люблю правдоподібні діалоги. Яка репліка колись здалася тобі дуже живою?','Lubię wiarygodne dialogi. Która filmowa kwestia zabrzmiała kiedyś wyjątkowo naturalnie?','I like dialogue that sounds real. Has a film line ever struck you as particularly natural?'],
['Мені подобаються субтитри, навіть коли вони не потрібні. Ти дивишся з ними чи без?','Lubię włączać napisy, nawet gdy nie są potrzebne. Oglądasz z napisami czy bez?','I’d leave the subtitles on even if I didn’t need them. Do you watch with or without them?'],
['Що для тебе цікавіше: знайомий фільм, який можна переглядати, чи нова історія?','Co wolisz: znajomy film do powtórek czy zupełnie nową historię?','Which would you rather watch: a familiar favourite or a completely new story?'],
['Я іноді лишаюся на титри заради музики. Що може затримати тебе після фіналу?','Czasem zostaję na napisy dla muzyki. Co zatrzymuje cię po zakończeniu filmu?','I sometimes stay through the credits for the music. What keeps you watching after the ending?'],
['Якби бракувало часу на цілий фільм, мій вибір — короткометражка. Дивишся такі?','Gdy brakuje czasu na pełny film, wybieram krótki metraż. Oglądasz takie filmy?','If there wasn’t time for a whole film, I’d pick a short. Do you watch those?'],
['На дивані добре дивитися щось з пригодами. Куди мав би вирушити герой?','Z kanapy przyjemnie ogląda się przygody. Dokąd miałaby wyruszyć główna postać?','The sofa’s a good place to watch an adventure from. Where should the main character go?'],
['Фільми з невеликим акторським складом іноді найцікавіші. Хто зазвичай привертає твою увагу?','Filmy z małą obsadą bywają najciekawsze. Które postaci zwykle przyciągają twoją uwagę?','Films with small casts are sometimes the most interesting. Which characters usually catch your eye?'],
['Якби для цього вечора треба було придумати афішу, мені уявляються диван і місяць. Що додаси?','Na plakacie tego wieczoru widzę kanapę i księżyc. Co dodasz?','For a poster for this evening, I’d draw a sofa and a moon. What would you add?'],
['Мені подобаються фінали, після яких є що обговорити. А ти любиш, коли все пояснили?','Lubię zakończenia, po których jest o czym pogadać. Wolisz, by film wszystko wyjaśnił?','I like endings that give you something to talk about. Do you prefer it when everything gets explained?'],
],
cook:[
['До соусу можна спробувати додати дрібку перцю. Яка спеція першою спадає тобі на думку?','Do sosu pasowałaby odrobina pieprzu. Jaka przyprawa przychodzi ci pierwsza na myśl?','I’d try a pinch of pepper in the sauce. What seasoning comes to mind for you?'],
['Мені подобається готувати щось просте з кількох продуктів. Які три вибереш?','Lubię gotować coś prostego z kilku składników. Które trzy wybierasz?','I like making something simple from a few ingredients. Which three would you pick?'],
['Сьогодні хочеться нарізати овочі нерівно, по-домашньому. Тобі подобається точність на кухні?','Dziś mam ochotę pokroić warzywa nierówno, po domowemu. Lubisz precyzję w kuchni?','I’d chop the veg roughly today, the way you might at home. Are you precise in the kitchen?'],
['Кухня без музики теж хороша: можна слухати, як тихо булькає соус. А під що готуєш ти?','Kuchnia bez muzyki też jest przyjemna: słychać ciche bulgotanie sosu. Czego słuchasz przy gotowaniu?','A kitchen can be nice without music: you get to hear the sauce simmer. What do you listen to when cooking?'],
['До соусу на столі не завадить хліб. Що поставиш ти?','Na stole przyda się chleb do wytarcia sosu. Co postawisz obok?','I’d put bread on the table to mop up the sauce. What would you add?'],
['Якби ми складали меню на один аркуш, пропоную почати з супу. Що буде далі?','Gdybyśmy pisali krótkie menu, zaczynamy od zupy. Co dalej?','If we were writing a little menu, I’d start with soup. What comes next?'],
['Деякі страви приємніше їсти наступного дня. У тебе є така улюблена?','Niektóre potrawy są smaczniejsze następnego dnia. Masz taką ulubioną?','Some dishes are even better the next day. Do you have a favourite like that?'],
['Я за те, щоб спробувати соус перед тим, як вирішувати, чого бракує. Що ти зазвичай помічаєш першим: сіль чи кислинку?','Wolę spróbować sosu przed decyzją, czego w nim brakuje. Co zauważasz najpierw: sól czy kwasowość?','I’d taste the sauce before deciding what it needs. What do you notice first: saltiness or acidity?'],
['До теплої страви я іноді хочу щось хрустке. Що ти подаси до неї?','Do ciepłego dania lubię czasem coś chrupiącego. Co do niego podasz?','Sometimes I want something crunchy alongside a warm dish. What would you serve with it?'],
['Чи є кухонний запах, який тобі подобається ще до того, як страва готова?','Jaki zapach z kuchni lubisz jeszcze zanim danie jest gotowe?','Is there a kitchen smell you enjoy before the food is even ready?'],
['Мені подобається, коли рецепт дозволяє імпровізувати. Що ти найчастіше змінюєш у рецептах?','Lubię przepisy, w których można improwizować. Co najczęściej w nich zmieniasz?','I like recipes that leave room to improvise. What do you usually change in a recipe?'],
['Хочеться подати вечерю без зайвих прикрас. Яку тарілку дістанеш із шафи?','Wolę podać kolację bez zbędnych ozdób. Który talerz wybierzesz z szafki?','I’d serve dinner without much fuss. Which plate would you take from the cupboard?'],
['Коли все гріється, можна подумати про десерт. Фрукти чи шматочок чогось шоколадного?','Póki wszystko się grzeje, możemy pomyśleć o deserze. Owoce czy coś czekoladowego?','While everything warms up, we can think about dessert. Fruit or something chocolatey?'],
['Можна уявити цю страву під іншою назвою. Що ти напишеш у меню?','Możemy wymyślić nową nazwę tej potrawy. Jaką wpiszesz do menu?','We could give this dish a new name. What would you write on the menu?'],
['Мій ідеальний рецепт короткий і без гори посуду. А що для тебе робить рецепт вдалим?','Mój idealny przepis jest krótki i nie zostawia sterty naczyń. A dla ciebie jaki jest dobry przepis?','My ideal recipe is short and doesn’t leave a mountain of dishes. What makes a recipe work for you?'],
],
paint:[
['На полотні ще багато місця. Почнемо з краю чи із середини?','Na płótnie jest jeszcze sporo miejsca. Zaczynamy od brzegu czy od środka?','There’s plenty of space on the canvas. Shall we start at the edge or in the middle?'],
['Мені подобається, коли в малюнку лишається біле місце. Що залишимо незаповненим?','Lubię, gdy część płótna pozostaje biała. Które miejsce zostawimy puste?','I like leaving some of the canvas white. Which part shall we leave untouched?'],
['Теплий і холодний колір поруч одразу міняють настрій. Яку пару спробуємо?','Ciepły i chłodny kolor obok siebie od razu zmieniają nastrój. Jaką parę wypróbujemy?','A warm colour next to a cool one changes the mood straight away. Which pair shall we try?'],
['Мені хочеться намалювати вид із вікна, але без точного плану. З якої деталі почнемо?','Mam ochotę namalować widok z okna, ale bez dokładnego planu. Od czego zaczniemy?','I’d paint the view from the window without much of a plan. What detail should we start with?'],
['Пензель не обов’язково вести рівно. Хочеш спробувати один широкий мазок?','Pędzel nie musi iść prosto. Spróbujesz jednego szerokiego pociągnięcia?','The brush doesn’t have to go in a straight line. Want to try one broad stroke?'],
['Можна взяти один колір і зробити з нього кілька відтінків. Який вибереш?','Weźmy jeden kolor i zróbmy z niego kilka odcieni. Który wybierasz?','We could take one colour and make several shades from it. Which one would you choose?'],
['Можливо, картині потрібна лише одна виразна лінія. Якою вона буде?','Może obraz potrzebuje tylko jednej wyraźnej linii. Jaka będzie?','Maybe the picture needs just one bold line. What will it look like?'],
['Іноді я відходжу від мольберта, щоб краще побачити ціле. На чому затримується твій погляд?','Czasem odsuwam się od sztalugi, żeby zobaczyć całość. Na czym zatrzymuje się twój wzrok?','I sometimes step back from the easel to see the whole picture. Where does your eye land?'],
['Не обов’язково малювати те, що існує. Як виглядав би колір тиші?','Nie trzeba malować czegoś, co istnieje. Jak wyglądałby kolor ciszy?','We don’t have to paint something that exists. What colour would silence be?'],
['Мені подобаються картини, в яких видно сліди пензля. Ти залишиш фактуру чи згладиш її?','Lubię obrazy, na których widać ślady pędzla. Zostawisz fakturę czy ją wygładzisz?','I like paintings where you can see the brush marks. Would you keep the texture or smooth it over?'],
['Якщо мазок вийде не таким, як планувалось, він може стати початком іншої ідеї. Куди повернемо?','Jeśli ruch pędzlem wyjdzie inaczej, niż planujemy, może podsunąć nowy pomysł. W którą stronę pójdziemy?','An unexpected brush stroke can be the start of another idea. Where should we take it?'],
['Хотілося б спробувати світліший фон. Які фарби ти поставиш поряд із ним?','Mam ochotę spróbować jaśniejszego tła. Jakie farby położysz obok?','I’d like to try a lighter background. Which paints would you put beside it?'],
['Уявімо, що полотно можна повернути боком. Які нові форми пошукаєш?','Wyobraź sobie, że obracamy płótno bokiem. Jakich nowych kształtów poszukasz?','Imagine we could turn the canvas sideways. What new shapes would you look for?'],
['Навіть незакінчена картина може мати назву. Яку даси цій?','Nawet niedokończony obraz może mieć tytuł. Jaki mu nadasz?','Even an unfinished painting can have a title. What would you call this one?'],
['Як зрозуміти, що досить? Я іноді лишаю останню деталь на потім. А ти?','Skąd wiadomo, że wystarczy? Czasem zostawiam ostatni szczegół na później. A ty?','How do you know when to stop? I sometimes leave the last detail for later. What about you?'],
],
game:[
['Спершу мені цікаво, що відбувається в центрі дошки. Ти починаєш звідти чи з краю?','Na początku zwykle patrzę na środek planszy. Zaczynasz od środka czy od brzegu?','I’d look at the middle of the board first. Do you start there or at the edge?'],
['Можна грати обережно або ризикнути заради цікавішого ходу. Що обереш?','Można grać ostrożnie albo zaryzykować ciekawszy ruch. Co wybierasz?','You could play it safe or risk a more interesting move. Which would you choose?'],
['Я люблю правило «можна один раз передумати». Яке домашнє правило додаси ти?','Lubię zasadę „raz wolno zmienić zdanie”. Jaką domową zasadę dodasz?','I like a “you can change your mind once” rule. What house rule would you add?'],
['Цікаво, що важливіше за цим столом: перемога чи історія про неймовірний хід?','Co tu ważniejsze: wygrana czy historia o niesamowitym ruchu?','What matters more at this table: winning, or having a story about an unlikely move?'],
['Перш ніж рухати фішку, я люблю подумати на хід уперед. Ти плануєш далі?','Przed przesunięciem pionka lubię pomyśleć o następnym ruchu. Planujesz dalej?','Before moving a piece, I like to think one turn ahead. Do you plan further than that?'],
['Якби дві фішки могли помінятися місцями, як це вплинуло б на твою стратегію?','Gdyby dwa pionki mogły zamienić się miejscami, jak zmieniłoby to twoją strategię?','If two pieces could swap places, how would it change your strategy?'],
['Спробуймо вигадати маленьке завдання на хід: дістатися краю, не йдучи прямо. Як підеш?','Wymyślmy małe zadanie: dotrzeć do brzegu, nie idąc prosto. Którędy pójdziesz?','Let’s invent a tiny challenge: reach the edge without going straight. Which way would you go?'],
['Мені подобаються настільні ігри, де гравці можуть допомогти одне одному. Тобі цікавіша співпраця чи суперництво?','Lubię gry planszowe, w których gracze mogą sobie pomagać. Wolisz współpracę czy rywalizację?','I like board games where players can help each other. Do you prefer cooperation or competition?'],
['Є щось приємне у звуці фішок на дерев’яному столі. Який матеріал для них обереш?','Jest coś miłego w dźwięku pionków na drewnianym stole. Z czego zrobisz swoje?','There’s something satisfying about pieces tapping a wooden table. What would you make them from?'],
['Як поясниш цю гру новачку одним реченням?','Jak wyjaśnisz tę grę nowej osobie w jednym zdaniu?','If you had one sentence to explain this game to a beginner, what would it be?'],
['Коли є два однаково добрі ходи, мій вибір — несподіваний. А ти?','Z dwóch równie dobrych ruchów wolę ten mniej oczywisty. A ty?','Between two equally good moves, I’d choose the less obvious one. What about you?'],
['Можна рахувати очки, а можна вигадати мету для своєї фішки. Куди їй треба дістатися?','Możemy liczyć punkty albo wymyślić cel dla własnego pionka. Dokąd ma dotrzeć?','We can count points or invent a goal for our pieces. Where does yours need to go?'],
['Моя пропозиція — короткий раунд, у якому порядок ходів міняється. Що б ти змінив у правилах?','Proponuję krótką rundę ze zmienioną kolejnością ruchów. Co zmienisz w zasadach?','I’d add a short round with a different turn order. What would you change about the rules?'],
['Якби у фішок були імена, моя звалася б «Нікуди не поспішаю». Як назвеш свою?','Gdyby pionki miały imiona, mój nazywałby się „Bez pośpiechu”. Jak nazwiesz swój?','If the pieces had names, I’d call mine “No Hurry”. What would you call yours?'],
['У настільних іграх мені подобається момент, коли відкривається новий шлях. Що ти перевіриш перед ходом?','W planszówkach lubię moment, gdy otwiera się nowa droga. Co sprawdzisz przed ruchem?','I like when a new route opens up in a board game. What would you check before moving?'],
],
tea:[
['Мій вибір — чашка, яку приємно тримати обома руками. Яка була б твоя?','Mój wybór to kubek, który przyjemnie trzyma się obiema dłońmi. A jaki wybierzesz dla siebie?','I’d choose a mug that’s nice to hold in both hands. What would yours be like?'],
['За вікном хочеться уявити дрібний дощ. Яку погоду обереш ти?','Za oknem wyobrażam sobie lekki deszcz. Jaką pogodę wybierasz?','I’m imagining light rain outside the window. What weather would you choose?'],
['До чаю іноді достатньо тонкої скибки лимона. Що ти любиш додавати?','Czasem wystarczy plasterek cytryny. Co lubisz dodawać do herbaty?','Sometimes a thin slice of lemon is enough. What do you like to add to tea?'],
['Хай чай трохи охолоне. Про що поговоримо за цей час?','Poczekajmy, aż herbata lekko ostygnie. O czym w tym czasie pogadamy?','I’d wait a bit for the tea to cool. What shall we talk about in the meantime?'],
['Якби за вікном була інша пора року, мій вибір — рання осінь. А ти?','Gdyby można było wybrać porę roku za oknem, mój wybór to wczesna jesień. A ty?','If we could choose the season outside the window, I’d pick early autumn. What about you?'],
['Мені подобається, коли чашки з різних наборів. Який малюнок був би на твоїй?','Lubię kubki nie do kompletu. Jaki wzór będzie na twoim?','I like mismatched mugs. What pattern would yours have?'],
['Іноді до чаю потрібна лише тиша, а іноді хочеться музики. Що пасує зараз?','Czasem do herbaty wystarcza cisza, a czasem chce się muzyki. Co pasuje teraz?','Sometimes tea goes best with quiet. Sometimes it wants music. What suits this moment?'],
['Можна придумати чай із назвою цього вечора. Яку суміш і назву запропонуєш?','Wymyślmy herbatę nazwaną na cześć dzisiejszego wieczoru. Jaka mieszanka i nazwa?','We could invent a tea for this evening. What blend and name would you give it?'],
['Біля вікна добре пасувала б маленька лампа. Яке світло тобі подобається ввечері?','Przy oknie pasowałaby mała lampka. Jakie światło lubisz wieczorami?','I’d leave a little lamp by the window. What kind of light do you like in the evening?'],
['Що подаси до чаю: щось солодке, солоне чи нічого?','Co podasz do herbaty: coś słodkiego, słonego czy nic?','What would you have with tea: something sweet, something salty, or nothing?'],
['Звідси можна уявити будь-який краєвид. Мені хочеться побачити сад. А ти?','Stąd możemy sobie wyobrazić dowolny widok. Mam ochotę zobaczyć ogród. A ty?','We can imagine any view from here. I’d like to see a garden. What would you choose?'],
['Деякі чаї цікавіші за запахом, ніж на смак. Який аромат приваблює тебе першим?','Niektóre herbaty ciekawiej pachną, niż smakują. Który zapach przyciąga cię pierwszy?','Some teas are more interesting to smell than to taste. What scent would draw you in first?'],
['Мені подобається, як пара від чашки ненадовго зловить світло. Що ще тут варто помітити?','Lubię, gdy para z kubka na chwilę łapie światło. Co jeszcze warto tu zauważyć?','I like the way steam from a mug catches the light for a moment. What else is worth noticing here?'],
['За чаєм можна розповісти коротку історію або просто подивитися у вікно. Що оберемо?','Przy herbacie można opowiedzieć krótką historię albo po prostu popatrzeć przez okno. Co wybieramy?','Over tea we could tell a short story or just look outside. Which shall we do?'],
['Останній ковток варто залишити на кінець розмови. Ти п’єш чай повільно чи не встигаєш помітити, як він закінчується?','Warto zostawić ostatni łyk na koniec rozmowy. Pijesz powoli czy nawet nie zauważasz, kiedy herbata się kończy?','I’d save the last sip for the end of the conversation. Do you drink slowly, or find the tea’s gone before you notice?'],
],
};

export const demoLines=Object.freeze(Object.fromEntries(['uk','pl','en'].map((lang,index)=>
  [lang,Object.freeze(Object.fromEntries(Object.entries(rows).map(([activity,items])=>
    [activity,Object.freeze(items.map(row=>row[index]))])))])));

export function pickDemoLine({language,activity,phase,count=0,previousReply='' }={}){
  const copy=Object.hasOwn(demoLines,language)?demoLines[language]:demoLines.uk;
  const bank=Object.hasOwn(copy,activity)?copy[activity]:copy.room;
  const previous=bank.indexOf(previousReply);
  const index=Number.isSafeInteger(count)&&count>=0?count:0;
  const offset=bank!==copy.room&&phase==='engaged'?1:0;
  return bank[previous>=0?(previous+1)%bank.length:(index%bank.length+offset)%bank.length];
}
