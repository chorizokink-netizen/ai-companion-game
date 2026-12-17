# Українське розпізнавання: FLEURS × 20

**Гейт випуску: WER ≤20% і не більше 1,5 с на фразу.** Не підключаємо модель до гри, не кешуємо її в service worker: жоден варіант не пройшов гейт. Розпізнавання й текстовий режим у грі не змінено.

| Розпізнавач | Середовище | WER усі 20 | WER чисто / шум | p50 чисто / шум | p50 / p95 / max (с) | ≤1,5 с |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [tiny Q5_1](chromium-tiny.json) | Chromium, профіль iPhone 13 | 63,53% | 62,07% / 64,97% | 7,64 / 8,09 с | 7,79 / 9,11 / 10,18 | 0/20 |
| [base Q5_1](chromium-base.json) | Chromium, профіль iPhone 13 | 46,72% | 44,83% / 48,59% | 16,51 / 16,99 с | 16,86 / 20,25 / 22,83 | 0/20 |
| [tiny Q5_1](node-tiny.json) | Node.js, Linux | 63,53% | 62,07% / 64,97% | 7,54 / 7,48 с | 7,54 / 9,01 / 10,12 | 0/20 |
| [base Q5_1](node-base.json) | Node.js, Linux | 46,72% | 44,83% / 48,59% | 15,94 / 16,34 с | 15,96 / 20,35 / 24,87 | 0/20 |
| [Web Speech API](chromium-speech.json) | Chromium, профіль iPhone 13 | Н/Д | Н/Д | Н/Д | Н/Д: 0 успішних запусків захоплення | Н/Д |

## Що вимірювали

- 20 різних записів читаного мовлення [Google FLEURS, український test](https://huggingface.co/datasets/google/fleurs) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); 351 слово після нормалізації. [Зафіксована ревізія дзеркала](https://huggingface.co/datasets/rasgaard/fleurs_test/tree/34796466bf999eeb4658c895dba00069dc9e810c/uk_ua) і SHA-256 оригіналів та всіх тестових WAV у [corpus.json](corpus.json). WAV готували FFmpeg 7.1.6; вони не включені в репозиторій; дзеркало не дає ідентифікаторів дикторів, тому не заявляємо 20 унікальних людей.
- Парні індекси 0–18 без доданого шуму; непарні 1–19 змішані з [реальним записом кімнати і вентиляції pushkin](https://freesound.org/people/pushkin/sounds/215293/) (CC0, HQ preview) при співвідношенні мовлення/шум +10 dB за RMS цілої фрази, з фіксованим зсувом для кожної. Мова не підмінена синтезом. Це дві рівні групи різних фраз, не той самий запис до/після шуму; різниця груп не ізолює вплив шуму.
- [whisper.cpp c331e9c](https://github.com/ggml-org/whisper.cpp/commit/c331e9ca30b539cb5104150cabd654b6d6cd011c), Emscripten 4.0.15, CPU + WASM SIMD, 1 потік у збірці без pthreads. Моделі саме багатомовні [tiny-q5_1 та base-q5_1](https://huggingface.co/ggerganov/whisper.cpp/tree/main), не `.en`. Підказка однакова й не містить еталонів тесту: «Тихо вдома. Міра, Марко, співбесіда, зачіска, субтитри, кімната, мікрофон, дзвінок, завтра, не спиться.» Для кожної фрази скинуто текстовий контекст, мова `uk`.
- WER = (заміни + видалення + вставки) / усі еталонні слова; правила нормалізації ті самі, що у `scripts/review-uk-wer.py`. Н/Д означає відсутність виміру, не 0% і не 100%.
- Час Whisper: від виклику після готового PCM16/16 кГц у пам’яті до повернення і читання транскрипту. Завантаження моделі/WASM, дозвіл мікрофона, звук і підготовка файлу не входять; вони можуть лише додати затримку. p95 — 19-й результат з 20, максимум показано окремо, гейт перевірено для кожної фрази. Це синхронний еталон декодера, не інтеграція в live-дзвінок.
- Chromium із профілем iPhone 13 (390×844, touch, UA) і Node працювали на Linux x86_64 / AMD EPYC 9V45. Профіль **не** відтворює iOS, Siri або швидкість чипа телефона; вимірів фізичного iPhone немає. Крос-ізоляція не ввімкнена; однопотоковий варіант не вимагає SharedArrayBuffer.
- Виміри часу зроблені на одному хості; частина однопотокових Chromium/Node прогонів і діагностика Web Speech перекривалися у часі, тому можливий вплив конкуренції CPU. Після браку місця Chromium продовжено із наступної фрази; номери пакетів у сирих JSON. Технічна проба [розподілу висоти голосу](pitch.jsonl) дала медіани 95–180 Гц, не визначає особу чи стать.
- Web Speech запускався з `uk-UA` та фактичним WAV через тестовий аудіовхід Chromium; 20/20 діагностичних запусків завершились таймаутом без подій старту або звуку; див. сирі стани. Сервісні відмови або таймаути без початку захоплення не зараховуємо як помилки слів. Повноцінний Chrome 159.0.8154.107 додатково не стартував через обмеження сокетів цієї системи, тому не є результатом розпізнавання.

Артефакти: моделі 32 152 673 і 59 707 625 байтів; спільний WASM 1 297 108 байтів і JS 63 062 байти, не додані до гри. [Сумарні лічильники й таймінги](metrics.json).

## Відтворення

Потрібні Node.js, Python 3, ffmpeg, CMake, Git, Playwright з Chromium і [Emscripten 4.0.15](https://github.com/emscripten-core/emsdk). Запуск із кореня гри; збірка та скачані файли залишаються поза грою.

```bash
here="$PWD/status/review/stt/harness"
work="$(mktemp -d)"
python3 scripts/review-uk-wer.py prepare "$work/corpus"
curl -fL 'https://cdn.freesound.org/previews/215/215293_336074-hq.mp3' -o "$work/room.mp3"
python3 "$here/mix-room.py" "$work/corpus" "$work/room.mp3" "$work/fixture"
git clone https://github.com/ggml-org/whisper.cpp.git "$work/whisper"
git -C "$work/whisper" checkout c331e9ca30b539cb5104150cabd654b6d6cd011c
source /path/to/emsdk/emsdk_env.sh
bash "$here/build-wasm.sh" "$work/whisper" "$work/wasm"
mkdir "$work/models"
for model in tiny base; do
  curl -fL "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${model}-q5_1.bin?download=true" \
      -o "$work/models/ggml-${model}-q5_1.bin"
  node "$here/wasm-node.cjs" "$work/wasm/runtime.js" "$work/fixture" \
      "$work/models/ggml-${model}-q5_1.bin" "$work/node-${model}.json"
done
export PLAYWRIGHT_MODULE="$PWD/node_modules/playwright"
node "$here/browser.cjs" "$work"
node "$here/speech-file.cjs" "$work"
python3 "$here/summarize.py" "$work/fixture/corpus.json" \
  "$work"/node-{tiny,base}.json "$work"/chromium-{tiny,base,speech}.json > "$work/metrics.json"
```
