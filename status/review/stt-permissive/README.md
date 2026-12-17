# Українське розпізнавання: дозвільні ваги й локальний браузер

- [Таблиця](table.md), [дані по фразах](results.json).
- Поріг приймання: WER ≤12% за скриптом Павла і щонайменше 18/20 завершень за ≤1,5 с від кінця мовлення. Проміжні результати та ранні обриви не зараховуються.
- Корпус: усі 20 незмінених WAV з [маніфесту](../stt/corpus.json); FLEURS uk-ua, Google Research, CC BY 4.0, з умовами шуму й атрибуцією з [опису набору](../stt/README.md). Harness перед запуском звіряє SHA-256 кожного тестового WAV. Не використовує текст еталона або мітки кінця мовлення під час розпізнавання.
- Аудіо подається з реальною швидкістю, блоками 160 мс. Silero застосовується причинно, починаючи з першого блока; після останнього голосу очікує 896 мс, у варіантах з вікнами — 640 мс. Якщо файл закінчується раніше, фінал відбувається на його кінці. Окремі мітки озвученого кінця з #96 використано лише для оцінювання. Цей час включає VAD, чергу воркера та фінальне декодування. Моделі завантажуються до тесту; їхнє завантаження не включено в затримку реплік.
- WebKit 26.0 Linux, профіль Playwright iPhone 13 (не фізичний пристрій і не замір його CPU). Локальний HTTP видає зафіксовані файли, не декодує аудіо; зовнішні адреси блокуються. WebGPU в цьому профілі недоступне. Q4-експеримент використовує тестову COOP/COEP-ізоляцію; вона не внесена в гру. Нативний CPU дає лише діагностику, не показник iPhone.
- Vosk декодує потік у власному Web Worker, зберігаючи завершені сегменти й окремо забираючи фінальний текст. Sherpa WASM `final full utterance` буферизує потік та декодує лише на кінці; не видається за потоковий ASR. `parakeet-window` декодує вікна з перекриттям і стикує слова за позначками часу, модель TDT при цьому не є причинним енкодером. Варіант Q4 з вікнами використовує продовження стану декодера з parakeet.js.
- Відмінності часу між різними варіантами не слід трактувати як чистий приріст конкретної оптимізації: частина запусків перекривалася на одному хості. У таблиці немає WER для неповних запусків. Розмір — стиснутий браузерний архів Vosk або сумарні файли моделі в десяткових МБ (без WASM/VAD).

## Висновок

Жоден варіант із підтвердженою ліцензією не виконав обидві умови. Parakeet Redux w2a8 дав 9,12% WER на повній фразі, але 0/20 вклалися в 1,5 с (медіана 4,54 с). Потоковий Vosk UK v3 small вклався у 18/20, але мав 22,22% WER. Розпізнавання в грі, фонове завантаження та service worker не змінено.

## Діагностика

- У WebKit Vosk big і lgraph закрили контекст під час завантаження; браузерні WER та час для них не визначено. Нативний запуск lgraph був перерваний після трьох фраз, тому його WER теж не наведено.
- Перший запуск Parakeet Redux відкинуто: стандартний шлях detokenize в parakeet.js прибирав пробіли перед кирилицею. Повторний запуск складає текст із меж слів, отриманих від токенізатора, без підставляння еталона. Показники старого запуску не використано.
- Окремі заміри повного фіналу XLSR лишилися діагностичними після переривання. Порівнюються точність усіх 20 у його потоковому режимі й окремий повний нативний замір.
- Geode в WebKit не повернув першу фразу за 25-секундний ліміт очікування воркера. Це не замір WER; окремий нативний тест №92 на цих 20 фразах дав 13,11% WER і медіану 16,67 с.

## Походження та ліцензії

| Модель | Ліцензія ваг | Що відтворюється |
| --- | --- | --- |
| [Vosk українські v3](https://alphacephei.com/vosk/models#ukrainian) від Alpha Cephei / Yehor Smirnov | Apache-2.0 | Оригінальні nano, small, big, lgraph; браузерний адаптер [vosk-browser 0.0.8](https://www.npmjs.com/package/vosk-browser/v/0.0.8), Apache-2.0. ZIP перепаковано в tar.gz без зміни файлів моделі. |
| [Parakeet Ultra int8](https://huggingface.co/stepsergius/parakeet-ultra-uk-int8/tree/b196643e5332bb2e3483625d5af1355d397ca363) | CC BY 4.0 | NVIDIA Parakeet TDT 0.6B v3, донавчання moondream, ONNX-експорт та int8 від stepsergius. |
| [Parakeet Ultra U-q4](https://huggingface.co/sandovs/parakeet-tdt-0.6b-v3-ultra-onnx-q4/tree/f4e71fb2d6cef208db34f7b43c34b14d1dbadd8d) | CC BY 4.0 | NVIDIA та moondream, ONNX/Q4 від sandovs; [parakeet.js 1.4.4](https://www.npmjs.com/package/parakeet.js/v/1.4.4) і ONNX Runtime Web 1.24.1 під MIT. Суфікс `.int8.onnx` у цьому пакеті є назвою для сумісності; енкодер має MatMulNBits 4-біт. |
| [Parakeet Redux w2a8](https://huggingface.co/Olicorne/parakeet-tdt-0.6b-v3-redux-onnx/tree/b7761d02c85c0b990d4e7c188b622ed6a4469ae3) | CC BY 4.0 | NVIDIA, moondream, ONNX w2a8-експорт Olicorne; 2-бітні паковані ваги та int8 активації. |
| [Meta Omnilingual CTC 300M v2 int8](https://huggingface.co/clairemcw/omnilingual-asr-300M-ctc-v2-int8/tree/2f9e1a61183194f4902b340bc70cac619977dea7) | Apache-2.0 | Meta Platforms; sherpa-onnx експорт, int8 clairemcw. |
| [NVIDIA FastConformer UK](https://huggingface.co/nvidia/stt_ua_fastconformer_hybrid_large_pc) ([ONNX NeonIH](https://huggingface.co/NeonIH/sherpa-onnx-nemo-fast-conformer-ctc-uk)) | CC BY 4.0 | NVIDIA та конвертація NeonIH; FP32 CTC. |
| [Citrinet-512 UK](https://huggingface.co/mults/mova-asr-uk-citrinet512-int8) | BSD-3-Clause за карткою експортера | Neon AI та int8 ONNX від mults; метадані точних ревізій у [№92](../stt-whisper/models.json). |
| [Whisper Turbo UK / Geode](https://huggingface.co/Maximilian228/Geode-STT-whisper-turbo-uk) | MIT | OpenAI Whisper large-v3-turbo, донавчання Yurii Ihnatov, int8 sherpa-onnx експорт Maximilian228. |
| [Wav2Vec2 XLSR-53 UK int8](https://huggingface.co/XDcobra/wav2vec2-large-xlsr-53-ukrainian-ONNX/tree/f8c74e379faedf97caf62c2d5240aa2c1f2a1c5c) | Apache-2.0 | Українське донавчання Anton Lozhkov, QUInt8 ONNX від XDcobra. У віконному режимі відбираються центральні CTC-кадри перед зведенням повторів. |
| [ZIPFA uk](https://huggingface.co/aloudreader/zipfa-ukrainian) | Apache-2.0 | Це CTC вирівнювач, не готовий потоковий розпізнавач; нативний greedy з №92: 42,45% WER на цьому наборі. |

[Sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0): браузерний WASM/JS з [пакета демо](https://huggingface.co/wundr-ai/zipformer-small-librispeech-en-wasm/tree/909bffc2f4de5447907a9fd25161dd1170324f1d); код відтворення прибирає лише завантажувач вкладеної англомовної моделі. [Silero VAD](https://github.com/snakers4/silero-vad), MIT, точний SHA як у #96. У проєкт не додаються ні ваги, ні WASM-файли, ні записи.

Відсіяно за ліцензією: TinyASR GPL-3.0-or-later; Moonshine Tiny UK з некомерційними умовами базових мультимовних ваг; [Nemotron 3.5 streaming](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b) має OpenMDW-1.1 у першоджерелі, тому позначка MIT на ONNX-перепакуванні не зарахована. Для перевірених streaming Zipformer/Paraformer не знайдено доступного українського пакета з підтвердженою ліцензією; англійські/китайські моделі не порівнювались як українські.

## Відтворення

1. Відтворити WAV за попереднім [№92](../stt-whisper/README.md). Для міток кінця мовлення запустити [скрипт №96](../stt-fast/endpoints.py) на тому самому наборі або взяти `speechEndMs` з [його даних](../stt-fast/results.json), ідентифікувавши фрази за `id`.
2. В окремому від гри каталозі підготувати Playwright WebKit (той самий браузерний профіль), ONNX Runtime Web та зафіксовані файли моделей. Для Vosk: дістати архів NPM, у каталозі runtime розпакувати як `package/dist/vosk.js`; для кожного офіційного ZIP створити `nano.tar.gz`, `small.tar.gz`, `big.tar.gz` або `lgraph.tar.gz`, включивши кореневу теку моделі. Для Sherpa завантажити три файли `sherpa-onnx-asr.js`, `sherpa-onnx-wasm-main-asr-small.js` і `*.wasm` з зафіксованого пакета демо. Усі JS/WASM runtime, крім зовнішньої збірки Q4, перевіряються за зафіксованими сумами.
3. Браузерна команда: `node status/review/stt-permissive/vosk-replay.mjs FIXTURE RUNTIME_DIR SILERO_VAD_ONNX nano OUTPUT.json`. Для інших рушіїв: `STT_MODEL_DIR=MODEL_DIR` перед командою та замінити `nano` на назву варіанта. Використання одного хоста без додаткових навантажень покращить точність порівняння затримок. Для Q4 у каталозі runtime встановити `parakeet.js@1.4.4`, `onnxruntime-web@1.24.1`, `esbuild@0.27.3` і зібрати `q4-worker.mjs` через `esbuild --bundle --platform=browser --format=esm --alias:onnxruntime-web=onnxruntime-web/wasm --sourcefile=q4-worker.mjs --outfile=q4-worker.bundle.mjs` (вміст джерела передати stdin).
4. Нативний Parakeet: `python3 status/review/stt-permissive/native-transducer.py FIXTURE MODEL_DIR OUTPUT.json`. Генерація таблиці: `python3 status/review/stt-permissive/score.py ENDPOINTS.json RUN.json [...]`.

Цілісність завантажених ваг і пакетів: [assets.sha256](assets.sha256). Для XLSR застосовується той самий рецепт збірки, що й для Q4, але з джерелом `xlsr-worker.mjs` і результатом `xlsr-worker.bundle.mjs`; `STT_ORT_THREADS` задає кількість WASM-потоків для обох адаптерів. Нативні діагностики Vosk і XLSR: `native-vosk.py` і `native-xlsr.py`.
