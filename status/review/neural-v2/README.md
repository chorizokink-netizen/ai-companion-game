# Міра й Марко: шість облич для відеодзвінка

Продовження [перевірки Leonid](../neural/README.md). Це шість вигаданих дорослих персонажів, не фотографії реальних людей. Для кожного персонажа всі три ролики читають той самий український текст відповідним голосом Piper. Відео згенеровано Ampixa TalkingHead (TensorRT на RTX 4060), не 3D і не заглушкою.

| Кандидат | Портрет | MP4 | Кадри з MP4 |
| --- | --- | --- | --- |
| Міра 1 · кремовий светр | [JPEG](portraits/mira-1.jpg) | [Відео](clips/mira-1.mp4) | [Мова](frames/mira-1-speech.jpg) · [Моргання](frames/mira-1-blink.jpg) · [Поворот](frames/mira-1-turn.jpg) |
| Міра 2 · бірюзовий светр | [JPEG](portraits/mira-2.jpg) | [Відео](clips/mira-2.mp4) | [Мова](frames/mira-2-speech.jpg) · [Моргання](frames/mira-2-blink.jpg) · [Поворот](frames/mira-2-turn.jpg) |
| Міра 3 · рожевий светр | [JPEG](portraits/mira-3.jpg) | [Відео](clips/mira-3.mp4) | [Мова](frames/mira-3-speech.jpg) · [Моргання](frames/mira-3-blink.jpg) · [Поворот](frames/mira-3-turn.jpg) |
| Марко 1 · синя футболка | [JPEG](portraits/marko-1.jpg) | [Відео](clips/marko-1.mp4) | [Мова](frames/marko-1-speech.jpg) · [Моргання](frames/marko-1-blink.jpg) · [Поворот](frames/marko-1-turn.jpg) |
| Марко 2 · сірий светр | [JPEG](portraits/marko-2.jpg) | [Відео](clips/marko-2.mp4) | [Мова](frames/marko-2-speech.jpg) · [Моргання](frames/marko-2-blink.jpg) · [Поворот](frames/marko-2-turn.jpg) |
| Марко 3 · зелений светр | [JPEG](portraits/marko-3.jpg) | [Відео](clips/marko-3.mp4) | [Мова](frames/marko-3-speech.jpg) · [Моргання](frames/marko-3-blink.jpg) · [Поворот](frames/marko-3-turn.jpg) |

## Формат і перевірка

- Портрети JPEG 720×1280, голови не обрізано, видно плечі, торс і кімнату. MP4 360×640 (9:16), H.264/YUV420p, 25 кадрів/с, AAC mono 48 кГц, без доданих чорних смуг. Відеопотік дзвінка використовує цей самий портретний формат, а екран гри масштабує його на весь простір без смуг.
- Ampixa генерує рух губ з того самого PCM, який кодується в звукову доріжку. Для портретів додано м’який поворот і керування морганням. [Заміри й SHA-256](metrics.json) містять час кадрів, оцінки руху обличчя та звірку AAC із PCM. Оцінки за точками обличчя не є тестом точності українських візем; рухи плечей і кімната не генеруються.
- Відтворення: після `install-neural.bat` у checkout `call-neural-stream` запусти його `.local\python\python.exe -X utf8` зі скриптом [render_samples.py](render_samples.py) та аргументом `--server <повна адреса checkout call-neural-stream\server\neural-stream>`. За замовчуванням файли записуються поруч зі скриптом. Нові ролики можуть мати іншу тривалість через варіації Piper.

За підсумком: 6 роликів по 10,80–11,56 с. Усі шість декодовано з аудіо; зміщення AAC відносно PCM — 0 семплів. Для всіх шести кандидатів [локальний WebRTC](webrtc.json) передав обраний портрет у 360×640 та українське аудіо; зміна кадру після запиту — 218–297 мс. Перевірка була на одному ПК, не на фізичному телефоні й не через інтернет.

## Вибір у дзвінку

Назви один ID для Міри і один для Марка. До вибору сервер зберігає стару демонстраційну пару. У гілці `call-neural-stream` можна увімкнути один або обидва портрети з цього [пакета](portraits/manifest.json) через `NEURAL_PORTRAIT_PACK`, `NEURAL_MIRA_PORTRAIT` і `NEURAL_MARK_PORTRAIT`; див. розділ про вибір портретів у локальному server/neural-stream/README.md гілки call-neural-stream. Обраний портрет перевіряється за SHA-256 до рендера; MP4 потрібні лише для вибору, дзвінок генерує рух наживо.

## Походження та права

- Шість портретів створено OpenAI ImageGen спеціально для цього проєкту, без фото-референсів, відомих людей чи чужих фотостоків. Згідно з [OpenAI Services Agreement, §4.1](https://openai.com/policies/services-agreement/#customer-content), між OpenAI й замовником замовник володіє результатом у межах, дозволених законом. Це не заява про суспільне надбання або ексклюзивність образу.
- [Ampixa NOTICE](https://github.com/Ampixa/talkinghead/blob/887c7fc0581cd58ec68ab5f3951722befa861109/NOTICE) та [картка ваг із Apache-2.0](https://huggingface.co/ampixa/talkinghead/blob/4b65dd2b5df7c69264302a086d09dd999f26a185/README.md); моделі не вкладено в пул портретів. Голоси: українська [модель Piper](https://github.com/lang-uk/ukrainian-tts), Міра — Лада, Марко — Микита, як у гілці дзвінка.

## Відтворення у профілях телефона

Відтворення всіх шести MP4 перевірено у двох профілях WebKit 26 (iPhone 13 та iPhone SE 3): 12/12 перевірок декодування й повноекранного масштабування ([результати](webkit-results.json)). Це профілі браузера, не фізичні пристрої.
