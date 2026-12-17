# Українське STT без сервера: порівняння на записах Павла

**Гейт випуску: WER ≤20% і кожна з 20 фраз ≤1,5 с.** Результати браузера з профілем iPhone 13 не є вимірами фізичного iPhone. Розпізнавання в грі, кеш service worker і файли Павла не змінено.

[Таблиця вимірів](table.md) · [Сирі транскрипти, таймінги й дані про бекенд](results.json) · [Попередній тест Павла](../stt/README.md)

## Що вимірювали

- Ті самі 20 записів FLEURS uk_ua ([Google Research, CC BY 4.0](https://huggingface.co/datasets/google/fleurs)), з них 10 із доданим шумом. Звірені SHA-256 оригіналів і всіх 20 змішаних тестових WAV, текст і поділ за умовами. Підготовка FFmpeg 7.1.6 і оцінка WER використовують незмінені файли Павла: **351 еталонне слово**, нормалізація за scripts/review-uk-wer.py. WER для неповної серії не розраховується.
- Час: від готового PCM16/16 кГц у пам’яті до повернення фінального тексту, після окремого прогріву. Він не включає дозволу мікрофона, паузи для визначення кінця мовлення, підготовки PCM та холодного завантаження; loadMs і warmMs записані окремо. Кілька експериментів перекривалися на Linux x86-64; цифри під навантаженням не підміняють замір часу телефона.
- Whisper: Transformers.js 3.8.1, ONNX Runtime 1.21 у Node і серія 1.22 у браузері; мова uk, задача transcribe, greedy, контекст між фразами не зберігається. q8 використовує експорт _quantized; q4 — _q4 (вони не мають однакової квантизації для всіх шарів).
- У Playwright WebKit (профіль iPhone 13) відсутні WebGPU-адаптер і системний Web Speech. Safari має [WebGPU починаючи з iOS 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/); Linux-профіль не має доступу до A15/Metal чи Siri. У Chromium із тим самим профілем окремо пробуємо ONNX WebGPU із програмним **SwiftShader**, а не Metal. Виміри Node/нативного sherpa-onnx описують інший бекенд, а не Safari.
- Розмір у таблиці в десяткових МБ: файли обраного варіанта (encoder, decoder і потрібна конфігурація / словник); спільний ORT не включено. Для TinyASR включено WASM і VAD, а модель у вимірі передавалася вже розпакованою. Неповні ряди виключають варіант із гейту, якщо хоча б один замір перевищив 1,5 с, але їх не можна використовувати як повну статистику WER. У репозиторій не додаємо самі тестові записи чи ваги.

## Кандидати та ліцензії

- [Whisper small](https://huggingface.co/onnx-community/whisper-small) і [large-v3-turbo](https://huggingface.co/onnx-community/whisper-large-v3-turbo), q4/q8. Див. [ліцензію вихідних ваг OpenAI](https://github.com/openai/whisper#license); фіксовані ревізії пакетів у models.json. Turbo q8 важить понад 1 ГБ і не годиться для прямого пакування в [ліміт GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits); q4 теж надмірно великий для завантаження під час дзвінка.
- [Geode Whisper turbo UK int8](https://huggingface.co/Maximilian228/Geode-STT-whisper-turbo-uk), експортує [український fine-tune](https://huggingface.co/ihnatov-yuri/whisper-large-v3-turbo-uk), MIT за карткою; тест у **нативному** sherpa-onnx, не готовий Transformers.js/WebGPU пакет.
- [Citrinet-512 UK int8](https://huggingface.co/mults/mova-asr-uk-citrinet512-int8) (BSD-3-Clause за карткою) і [FastConformer UK fp32](https://huggingface.co/NeonIH/sherpa-onnx-nemo-fast-conformer-ctc-uk) (CC BY 4.0 за карткою). Обидва виміряні нативним sherpa-onnx; швидкий нативний Citrinet не проходить точність (23,93% WER).
- [Zipfa Ukrainian INT8](https://huggingface.co/aloudreader/zipfa-ukrainian), Apache 2.0: автор пропонує модель для вирівнювання, не готове STT. У нашому тесті greedy CTC без еталонного тексту: 42,45% WER на тих самих 20 кліпах у нативному sherpa-onnx. До браузерної інтеграції не допущено.
- [TinyASR Q4](https://github.com/dkaraush/tinyasr): локальний WASM із українською, модель en-ru-uk; штатний однопотоковий варіант без SharedArrayBuffer, greedy, аналіз цілого файлу. Вимірюємо, але не включаємо у збірку: крім результатів гейту, автор ліцензує рушій і моделі GPLv3+; ця гілка не змінює ліцензію гри. Ідентичність файлів для цього прогону (SHA-256): tinyasr.wasm 7642ae2eb12ddaa1096ab9667b56a1a1989e5485f8a2c462bb0a592941093ad9; розпакована модель 78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69; VAD f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31. Модель і VAD завантажені з [ревізії 444b8ff](https://huggingface.co/TelegramMessenger/TinyASR/tree/444b8ff30da9237f4b0e9532bf483d158dde40cb/models).
- [Moonshine Tiny UK](https://huggingface.co/onnx-community/moonshine-tiny-uk-ONNX), лише діагностика, без розповсюдження: [мультимовні старі ваги мають некомерційну ліцензію](https://github.com/moonshine-ai/moonshine/blob/main/LICENSE). Початковий запуск виявив відсутній attention_mask у JS-обробнику, і це не оцінюється як WER.

## Відтворення

Запускайте зі свіжої робочої копії. Зовнішні ваги й corpus залишаються поза Git, запуск розпізнавання використовує лише локальні ресурси (у браузері сторонні запити блокуються).

~~~bash
review="$PWD/status/review/stt-whisper"
base="$PWD/status/review/stt/harness"
work="$PWD/.git/stt-work"
mkdir -p "$work/results" "$work/web"
python3 scripts/review-uk-wer.py prepare "$work/corpus"
curl -fL 'https://cdn.freesound.org/previews/215/215293_336074-hq.mp3' -o "$work/room.mp3"
python3 "$base/mix-room.py" "$work/corpus" "$work/room.mp3" "$work/fixture"
python3 "$review/fetch-models.py" "$work/models"
npm ci
npm install --no-save --package-lock=false @huggingface/transformers@3.8.1 esbuild@0.27.2
echo 'export * from "@huggingface/transformers";' > "$work/web/entry.mjs"
node_modules/.bin/esbuild "$work/web/entry.mjs" --bundle --platform=browser --format=esm --outfile="$work/web/transformers.mjs"
npx playwright install webkit chromium
node "$review/run.mjs" "$work" webkit small q8 wasm "$work/results/webkit-small-q8.json"
node "$review/run.mjs" "$work" chromium small q4 webgpu "$work/results/chromium-gpu-small-q4.json"
node "$review/run.mjs" "$work" node small q8 cpu "$work/results/node-small-q8.json"
python3 -m pip install sherpa-onnx==1.12.28 numpy
python3 "$review/sherpa-bench.py" "$work" citrinet "$work/results/node-citrinet-q8.json"
python3 "$review/report.py" "$work" "$work/generated"
~~~

STT_LIMIT обмежує лише діагностичний прогін; STT_RESUME=1 продовжує незакінчений набір у тому самому середовищі. На Linux залежності WebKit та Chromium можуть відрізнятися від macOS. Запуск із tinyasr q4 wasm очікує tinyasr.wasm, en-ru-uk.tzf та silero_vad.onnx у $work/tiny-assets; у гілку ці активи не входять.
