# Політика конфіденційності «Тихо вдома»

Дата набрання чинності: 16 грудня 2026 року. Ця політика описує застосунок «Тихо вдома» (com.lppl.tyhovdoma) і його вебверсію. Гра призначена лише для осіб від 18 років.

## Поточна вебверсія на GitHub Pages

Вебверсія працює як відеодзвінок. Вона зберігає на пристрої підтвердження віку, вибір персонажа, налаштування, адресу сервера та статичні файли для офлайн-відкриття. Текст поточної розмови лишається в оперативній пам’яті до завершення дзвінка. Без сервера браузер може зберегти одну коротку згадку, наприклад план або вподобання, і пригадати її протягом семи днів. Кризові повідомлення не записуються. Серверна пам’ять вимкнена, доки ти її не ввімкнеш; після завершення дзвінка сервер зберігає короткі факти в SQLite, а не стенограму. Після завершення дзвінка в налаштуваннях можна вимкнути браузерну пам’ять або стерти факти у браузері чи на під’єднаному сервері. Дані попередньої версії можуть лишатися у сховищі сайту, доки ти їх не видалиш.

Без під’єднаного сервера повідомлення не надсилаються на сервер гри. Якщо ти під’єднуєш свій сервер, він отримує розпізнаний або введений текст, короткий контекст дзвінка, мову, вибір вигаданого персонажа, підтвердження віку й ідентифікатор дзвінка; токен, якщо його введено, не зберігається після перезавантаження. Камера й мікрофон спочатку вимкнені. Зображення з камери не передається з пристрою, а розпізнавання голосу може використовувати системну або браузерну мережеву службу. Якщо ця служба недоступна, після ввімкнення мікрофона короткі уривки українського мовлення можуть передаватися на під’єднаний сервер, якщо на ньому налаштовано резервне розпізнавання whisper.cpp.

Опційний «ШІ на пристрої» одноразово завантажує файли моделі, після чого генерує відповіді у браузері. Запит на завантаження не містить тексту чи аудіо дзвінка. Без під’єднаного сервера короткий контекст відповіді (не більше восьми попередніх реплік) лишається в оперативній пам’яті до кінця дзвінка. Лише якщо окремо ввімкнути запам’ятовування деталей між дзвінками, браузер зберігає до 12 коротких фактів і використовує їх не довше семи днів; їх можна видалити кнопкою «Стерти пам’ять браузера». Системне голосове розпізнавання залишається окремою функцією.

Селфі й фото кімнати рендеряться на цьому пристрої з 3D-графіки гри, а не з твоєї камери. Якщо попросиш ілюстрацію із безпечного набору тем, браузер запитає на Вікісховищі заздалегідь визначений файл без тексту розмови, облікових даних або ідентифікатора дзвінка. Сервіс може бачити IP-адресу й запитаний файл. Історія фото лишається в пам’яті вкладки: її видно після завершення дзвінка, а наступний дзвінок чи перезавантаження її очищає.

## Нативний застосунок і попередні вебверсії

Наведені нижче функції чату, пам’яті, нагадувань і журналу стосуються випусків, у яких вони доступні.

## Що лишається на пристрої

Гра зберігає налаштування персонажа й застосунку, підтвердження віку, мову, адресу вибраного сервера, недавню історію чату та короткі факти пам’яті, наприклад ім’я, місто чи вподобання, про які ти розповів або розповіла. Деякі поточні факти профілю можуть лишатися і на пристрої, і на під’єднаному сервері, щоб гра могла згадати їх у демо-режимі. Токен під’єднання використовується в поточному сеансі й не зберігається в локальній історії чи як постійне налаштування гри.

Якщо ввімкнути щоденне нагадування, Android зберігає обрану годину, стан нагадування та службові дані його розкладу на пристрої. Нагадування працює без сервера й не додає до тексту твоє ім’я чи повідомлення з чату.

Щоденник спільних занять зберігає на цьому пристрої дату та вид завершеного заняття, без текстів чату. Він не синхронізується із сервером. У меню «Налаштування → Що ми робили разом» його можна очистити окремо від історії та пам’яті.

У відеодзвінку камера й мікрофон вимкнені спочатку. Якщо ти ввімкнеш камеру, її зображення видно лише в твоєму локальному віконці: гра не записує його, не зберігає і нікуди не надсилає. Текст, розпізнаний через мікрофон, обробляється як звичайне повідомлення чату. Дозволи камери, мікрофона та сповіщень можна відкликати в налаштуваннях браузера або системи.

## Що надсилається на сервер

У демо-режимі без під’єднаного сервера повідомлення не надсилаються на сервер гри. Якщо ти під’єднуєш сумісний сервер, він отримує введене повідомлення, короткий контекст чат-сеансу й заняття, відомості про вигаданого компаньйона та випадковий ідентифікатор для доступу до твоєї пам’яті. Для під’єднання може знадобитися токен. Надсилай його лише довіреному серверу. Сервер гри зберігає короткі факти в базі SQLite, а не повну історію чату; записи пов’язані з хешем випадкового ідентифікатора. Кризові повідомлення гра не записує в пам’ять.

Якщо на власному сервері ввімкнено хмарного провайдера ШІ або тунель, ці сервіси можуть обробляти дані, потрібні для встановлення з’єднання чи відповіді. На них поширюються їхні правила. Голосові функції необов’язкові: після дозволу мова обробляється системною службою розпізнавання чи озвучення; залежно від пристрою вона може використовувати мережу. Під’єднаний сервер використовує отримані голосові уривки лише для розпізнавання й не зберігає їх після обробки. Без під’єднаного сервера гра не надсилає йому аудіо. Вебверсія розміщена на GitHub Pages; хостинг може обробляти стандартні мережеві дані, наприклад IP-адресу.

## Строк зберігання та видалення

Гра зберігає обмежену недавню історію; локальні дані лишаються, доки ти їх не очистиш або не видалиш дані застосунку. Актуальні факти пам’яті лишаються до заміни, видалення або автоматичного витіснення старих записів за лімітом. У меню «Налаштування → Що пам’ятає компаньйон» можна видалити окремі факти або вибрати «Очистити пам’ять та історію». Для видалення серверних фактів сервер має бути доступним і, за потреби, ти маєш повторно ввести токен. Якщо гра повідомляє, що серверне видалення не вдалося, під’єднайся знову або звернись до адміністратора сервера. Видалення застосунку чи даних сайту не стирає копії на сервері або в його резервних копіях.

Доступ до мікрофона та сповіщень можна відкликати в налаштуваннях Android. Гра не продає персональні дані та не використовує їх для реклами. Для запитань про дані звернися до [супровідників проєкту](https://github.com/chorizokink-netizen/ai-companion-game/issues). Цей канал публічний: не публікуй там токени, повідомлення з чату чи інші особисті відомості.

Експериментальне нейровідео вимкнене за замовчуванням. Якщо ти під’єднаєш свій ПК, браузер передає туди лише синтезовані репліки компаньйона у вигляді аудіо, яке може містити деталі його відповіді, щоб синхронізувати рух губ. Цей окремий режим не надсилає мікрофон, камеру, текст розмови або історію. Адреса й код сполучення лишаються в пам’яті відкритої сторінки. Прототип ПК видаляє тимчасове аудіо та відео після завершення або спливу сесії; при втраті підключення дзвінок продовжується в 3D.

## English summary

The current GitHub Pages release is a video call. It does not keep a transcript after hang-up. Offline it may keep one short detail locally and recall it for seven days. Server memory is opt-in and stores short facts in SQLite. You can turn off browser memory or clear browser and server facts in Settings after hanging up. If you connect a server, it receives the messages and brief call context; the token is not kept after reload. The chat, reminders, journal and saved facts described below apply to earlier or native releases where these features exist.

The video call leaves the camera and microphone off initially. The optional camera preview stays on your device and is never recorded or uploaded. Recognized speech is treated like other chat messages. If device speech recognition is unavailable, then after you enable the microphone, short Ukrainian speech clips may be sent to a connected server configured for whisper.cpp transcription. The server discards the clips after processing.

The app is for adults 18+. Your device stores settings, recent chat history, short remembered facts and optional local reminder settings. Demo chat without a connected server does not send messages to a game server. If you connect your own server, chat and contextual data are sent there; the server stores short facts in SQLite rather than full chat history. Optional AI services, tunnels and device speech providers may process data under their own policies. For speech recognition, the app sends microphone audio to a game server only when the connected server's transcription fallback is used. It does not sell personal data or use it for advertising.

The shared activity journal stores only dates and completed activity types on this device. It is not sent to the server and can be cleared separately from chat and memory.

Use Settings to delete individual facts or clear memory and recent chat history. Server deletion requires a reachable server and may require its token; uninstalling the app does not delete server data or backups. Questions: [project maintainers](https://github.com/chorizokink-netizen/ai-companion-game/issues). Do not share private information in public issues.

3D snapshots never include your camera. For supported illustration requests, the browser asks Wikimedia Commons for a fixed file without sending conversation text or a call ID; Wikimedia may see the IP address and file requested. Call photos are kept only in the open tab until the next call or reload.

Experimental neural video is off by default. If you pair your PC, the browser sends it only synthesized companion audio, which may contain personal details from its reply, to animate lip movement. This separate mode does not send microphone audio, camera frames, conversation text or history. The address and pairing code stay in page memory. The prototype PC discards temporary audio and video after the session ends or expires; the call continues in 3D if the connection drops.

## Podsumowanie po polsku

Aktualna wersja na GitHub Pages to rozmowa wideo. Nie zapisuje transkrypcji po zakończeniu. W trybie offline może zapisać jedną krótką wzmiankę lokalnie i przypomnieć ją przez siedem dni. Pamięć serwera wymaga włączenia i zapisuje krótkie fakty w SQLite. Po zakończeniu rozmowy w ustawieniach można wyłączyć pamięć przeglądarki lub usunąć zapisane fakty. Podłączony serwer otrzymuje wiadomości i krótki kontekst rozmowy; token nie jest zachowywany po odświeżeniu. Czat, przypomnienia, dziennik i zapisane fakty opisane niżej dotyczą wcześniejszych lub natywnych wersji, w których te funkcje są dostępne.

Kamera i mikrofon są początkowo wyłączone. Podgląd kamery pozostaje na Twoim urządzeniu i nie jest nagrywany ani przesyłany. Rozpoznana mowa jest przetwarzana jak pozostałe wiadomości czatu. Gdy rozpoznawanie na urządzeniu jest niedostępne, po włączeniu mikrofonu krótkie fragmenty mowy ukraińskiej mogą trafić na podłączony serwer skonfigurowany do transkrypcji whisper.cpp. Serwer usuwa je po przetworzeniu.
Zdjęcia z gry nie zawierają obrazu z Twojej kamery. Przy obsługiwanej prośbie o ilustrację przeglądarka pobiera z Wikimedia Commons z góry wybrany plik bez treści rozmowy i identyfikatora połączenia. Wikimedia może widzieć adres IP i nazwę pliku. Zdjęcia zostają w karcie do następnej rozmowy lub odświeżenia.


Gra jest przeznaczona dla osób 18+. Urządzenie zapisuje ustawienia, ostatnią historię rozmów, krótkie fakty i opcjonalne ustawienia przypomnień. Działający bez połączenia tryb demonstracyjny nie przesyła wiadomości do serwera gry. Po podłączeniu własnego serwera otrzyma on wiadomości i kontekst rozmowy, a krótkie fakty zapisze w SQLite zamiast pełnej historii. Opcjonalne usługi AI, tunele i systemowe usługi głosowe mają własne zasady przetwarzania danych. W przypadku rozpoznawania mowy gra wysyła dźwięk z mikrofonu do podłączonego serwera wyłącznie w trybie zapasowej transkrypcji. Nie sprzedaje danych ani nie używa ich do celów reklamowych.

Dziennik wspólnych zajęć zapisuje na tym urządzeniu wyłącznie daty i rodzaje ukończonych zajęć. Nie jest wysyłany na serwer i można go wyczyścić niezależnie od czatu i pamięci.

W ustawieniach można usunąć poszczególne fakty albo wyczyścić pamięć i historię. Usunięcie danych z serwera wymaga połączenia i może wymagać ponownego podania tokenu. Odinstalowanie gry nie usuwa danych z serwera ani jego kopii zapasowych. Pytania: [opiekunowie projektu](https://github.com/chorizokink-netizen/ai-companion-game/issues). Nie udostępniaj danych osobowych w publicznych zgłoszeniach.

Eksperymentalne wideo neuronowe jest domyślnie wyłączone. Po sparowaniu Twojego komputera przeglądarka wysyła do niego wyłącznie syntezowany głos rozmówcy, który może zawierać dane z odpowiedzi, aby animować usta. Ten odrębny tryb nie wysyła dźwięku z mikrofonu, obrazu z kamery, tekstu ani historii rozmowy. Adres i kod pozostają w pamięci otwartej strony. Prototyp usuwa pliki tymczasowe po zakończeniu lub wygaśnięciu sesji; w razie utraty połączenia rozmowa toczy się dalej w 3D.
