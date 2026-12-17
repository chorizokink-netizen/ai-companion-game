# Route D · локальний нейромережевий відеодзвінок

Це **приватний LAN-прототип**, не публічний сервер. Модель працює на ПК, FFmpeg запаковує її кадри й той самий WAV Piper у H.264 + AAC, Safari відтворює HLS. Коли модель не готова, ПК виключений, Safari відхилив доступ чи сплив строк очікування, гра лишається на Rocketbox і використовує звичайну українську озвучку. Звичайний запуск нічого не завантажує; окремий явний параметр --setup готує лише portable CUDA й ваги. Портрети, WAV, ваги й приватні ключі не комітяться.

## Windows RTX 4060 (8 ГБ): запуск у 5 кроків

1. **Підготуй ПК.** Windows 10/11 x64, актуальний [драйвер NVIDIA](https://www.nvidia.com/Download/index.aspx) (для CUDA 12.4 Update 1 брати 551.78 або новіший без припущень про minor-version compatibility), Python 3.10+ з launcher, Node.js 24 LTS і [FFmpeg](https://ffmpeg.org/download.html) із libx264/AAC у PATH. Повний CUDA Toolkit не потрібен для portable ZIP. Якщо бракує MSVC DLL, став лише [офіційний Visual C++ x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist?view=msvc-170). У корені відкрий окремий checkout гілки avatars-neural, не main чи звичайний Pages.
2. **Portable установка (явно).** У server/neural запусти start-rtx4060.bat --plan, щоб побачити джерела й SHA-256, потім start-rtx4060.bat --setup для завантаження трьох перевірених файлів у private/rtx4060/. Тут немає тихого запуску сторонніх EXE, адміністратора, редагування PATH, брандмауера чи встановлення CA. start-rtx4060.bat --verify-files перевіряє наявність CUDA DLL і хеш моделі без мережі. start-rtx4060.bat --build-web окремо запускає npm ci і npm run build у checkout. Обидві операції з мережею явно вмикаються своїм прапорцем.
3. **Два портрети й TLS.** Поклади дозволені портрети вигаданих дорослих у server/neural/private/; скопіюй config.example.json у config.local.json і заповни локальний adapter, права та bind із приватною IP ПК (наприклад 192.168.1.23). З окремим тестовим CA у [mkcert](https://github.com/FiloSottile/mkcert): `mkcert -cert-file private/tls.pem -key-file private/tls-key.pem 192.168.1.23`. На своєму iPhone встанови **тільки** публічний rootCA.pem зі свого CA та [дозволь повну довіру](https://support.apple.com/en-us/102390). Ключі CA/сервера не передавати. Дозволь 8443 і 4173 лише з локальної підмережі в Windows Firewall (Private); додай точний origin https://192.168.1.23:4173. Не відкривай порт на роутері й не запускай на публічному Wi‑Fi.
4. **Перевір і запусти хост.** start-rtx4060.bat --check перевірить конфіг і FFmpeg; start-rtx4060.bat запустить приватний сервер й покаже адресу з кодом. За потреби NEURAL_PYTHON вказує абсолютний шлях до python.exe для launcher; цей же інтерпретатор можна окремо прописати в adapter.command. На iPhone відкрий адресу з /health без обходу попереджень TLS. ready:true означає лише налаштований адаптер, не успішне використання GPU.
5. **Підключи гру.** У корені checkout в іншому вікні: `node server/neural/preview-branch.mjs 192.168.1.23 server/neural/private/tls.pem server/neural/private/tls-key.pem` зі своєю IP. На цьому ж Wi‑Fi відкрий у Safari адресу перегляду. Після завершеного дзвінка введи адресу й код у секції «Нейровідео з твого ПК» та обери «Застосувати до наступного дзвінка». Якщо Safari запитає, дай доступ саме до своєї локальної мережі. Один хост обслуговує один дзвінок. Зупини хост і перевір повернення до 3D з голосом; після тесту видали тимчасовий CA з iPhone.

### Що завантажується

| Файл | Розмір | Джерело |
|---|---:|---|
| audio.cpp CUDA 12.4 bin ZIP | 454,4 MiB | [Release](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic), Windows x64, SM 89 у [CI-рецепті](https://github.com/0xShug0/audio.cpp/blob/v0.9.8-mr3-acemusic/.github/workflows/release.yml) |
| Парний CUDA runtime ZIP (cuBLAS/cuFFT/cudart) | 579,1 MiB | Той самий release і CUDA 12.4; не змішувати з DLL 13.x |
| TalkingHead realtime F16 GGUF | 186,35 MiB | [Пін Hugging Face](https://huggingface.co/audio-cpp/TalkingHead-GGUF/tree/fbf257f22b6d3ea3715eb1ba75a66b9ec255341e), SHA-256 3e4820d531cbbdef210793e4f1e3102372f3299c0bb6633cccad02ff6f6a5219 |

Разом 1,28 GB завантаження; залиш 4 GiB вільними для тимчасової розпаковки. Варіант full F16 важить 262,46 MiB, але тут не встановлюється й не потрібен. Локальний CPU-приклад звірений із SHA GGUF; Windows архіви звірено за metadata релізу, **не запускали на RTX 4060**. [Сумісність драйвера](https://docs.nvidia.com/cuda/archive/12.4.1/cuda-toolkit-release-notes/index.html#cuda-driver) · [Модель і NOTICE](https://huggingface.co/audio-cpp/TalkingHead-GGUF#license-and-provenance)

### Реальний час: FPS і затримка

- **Цей v2:** модель віддає 25 fps, конфіг HLS за замовчуванням кодує 24 fps. Це частота відео, а не виміряна швидкість генерації. Кожну репліку окремий CLI спершу рендерить повністю, потім хост віддає її HLS. Наприклад, 5 с мовлення ≈125 кадрів: навіть **якщо** мати 25–40 кадрів/с на оптимізованому GPU, лише генерація триватиме ≈3,1–5 с, плюс запуск процесу, кодування, Wi‑Fi й буфер Safari. Для portable CUDA на 4060 точних FPS і затримки поки немає. Довга репліка, що не встигає до дедлайну клієнта, переходить у Rocketbox.
- **Для живого режиму:** один прогрітий GPU worker з моделлю та портретом у пам'яті, внутрішній chunked output без повнорозмірного RGB-файлу на кожний кадр, стабільно ≥25 згенерованих кадрів/с, транспорт з малим буфером (наприклад WebRTC). [audio.cpp streaming](https://github.com/0xShug0/audio.cpp/blob/v0.9.8-mr3-acemusic/docs/models/talkinghead.md) описує ≈3,9 с вхідного аудіо з lookahead перед першим повним motion-вікном; це властивість моделі навіть у resident режимі. Якщо PCM уже синтезовано Piper, його можна подати швидше за реальний час; якщо PCM ще надходить, не обіцяти субсекундний початок.
- **Контрольні цифри, не обіцянка для цієї збірки:** [Ampixa TensorRT](https://github.com/Ampixa/talkinghead#benchmarks) на RTX 3050 Ti: 40–44,4 мс/кадр у теплому циклі та 10,6 с на 8,5 с відео end-to-end. [audio.cpp cuDNN](https://github.com/0xShug0/audio.cpp/blob/v0.9.8-mr3-acemusic/docs/models/talkinghead.md#renderer) на RTX 5090: 2,30 с холодний та 1,80 с теплий розрахунок на 8,52 с без доставки. **Pinned Windows CUDA ZIP не збирає opt-in cuDNN**, тому цей поріг не переноситься на Windows. Справді швидкий 4060-пілот потребує порівняння цього CUDA ZIP з окремою оптимізованою збіркою (або Ampixa TensorRT backend), а потім окремого резидентного адаптера.
- **Перевірка на своїй карті:** nvidia-smi має показати RTX 4060 і драйвер. У PowerShell з папки server/neural запусти одноразово на своєму короткому дозволеному PCM16 mono 16 kHz WAV і схваленому портреті:
  ```powershell
  & .\private\rtx4060\bin\audiocpp_cli.exe --family talkinghead --task gen --backend cuda --model .\private\rtx4060\talkinghead-realtime-f16.gguf --audio .\private\benchmark-piper.wav --request-option "reference_image_file=private/mira.png" --out-dir .\private\bench-raw --log
  ```
  У логах перевір CUDA й обрану карту. Залиши вимір 1 холодного й 3 теплих повторів окремо від HLS/iPhone: FPS, VRAM peak, перший кадр, час до першого кадру в Safari, синхронізація губ. Тримай RGB, WAV і логи в private/; кеші моделі/портретів не публікуй.

### Приклад секції адаптера

```json
{
  "name": "audio.cpp TalkingHead",
  "device": "cuda",
  "cwd": ".",
  "command": [
    "python.exe", "audiocpp_driver.py",
    "--cli", "private/rtx4060/bin/audiocpp_cli.exe",
    "--model", "private/rtx4060/talkinghead-realtime-f16.gguf",
    "--ffmpeg", "ffmpeg", "--timeout", "30"
  ],
  "portraits": {
    "mira": "private/mira.png",
    "marko": "private/marko.png"
  },
  "rights": {
    "reviewed": false,
    "code": "",
    "checkpoints": "",
    "portraits": "",
    "piperVoices": ""
  }
}
```

Заміни цією секцією `"adapter": null` у локальному конфігу й заповни права відповідно до фактичних файлів; порожня/непідтверджена атестація не запустить адаптер. `idleClips` необов'язковий: `{"mira":"private/mira-idle.mp4","marko":"private/marko-idle.mp4"}` дозволяє використати вже створені схваленою моделлю короткі idle-ролики. Хост заглушує їхню вихідну доріжку й додає дві секунди тиші. Інакше він один раз рендерить нейронний idle кожного персонажа із тиші та кешує його лише до завершення поточного процесу.

## Контракт адаптера і протокол

Хост дописує до локально налаштованого масиву argv такі прапорці: `--portrait PATH --audio PATH --width W --height H --fps FPS --device cpu|cuda --mode idle|speech`. Шляхи до портрета і моно PCM16 WAV абсолютні. У stdout адаптер пише **лише** суміжні кадри RGB24 по `W*H*3` байтів, без заголовка; число кадрів дорівнює `ceil(тривалість WAV × FPS)` із допуском на один кадр. stderr для діагностики, ненульовий код означає відмову. Публічний API не приймає URL аудіо, шлях до файлу, текст або команди. Для контрольованої демонстрації в локальному `command` можна додати `--emotion happy` (або інше значення зі списку адаптера). Наразі застосунок не надсилає окрему мітку емоції з реплікою; драйвер керує жестами з аудіо та використовує нейтраль за замовчуванням. Модель, WAV і передача кадрів лишаються на пристроях у приватній мережі.

| Метод | Призначення |
|---|---|
| `GET /health` | `{ready,device,transport:'hls'}`. 503, якщо адаптера немає. |
| `POST /sessions` | Авторизація Bearer із кодом; JSON `{avatar:'mira'|'marko'}`. Повертає `{id,playlistUrl}` для тихого idle. |
| `GET /sessions/{id}` | Bearer; `{ready,state}` (`warming`, `live`, `failed`). Не починай HLS idle, доки `ready:true`. |
| `POST /sessions/{id}/audio` | Bearer; `audio/wav`, PCM16 mono 16–48 кГц, до 12 с. Повертає `{clipUrl,firstSegmentMs}` після появи читабельного початку. Таймкод поточного кліпу починається з нуля. |
| `DELETE /sessions/{id}` | Bearer; зупиняє роботу, прибирає тимчасові файли й відкликає HLS URL. Не зберігає WAV після кодування. |

Списки відтворення й сегменти використовують окремий випадковий URL-допуск із коротким життям, бо нативний Safari HLS не вміє додати заголовок Bearer. Не пересилай ці URL. Хост не журналює шляхи/коди; пускає лише точні налаштовані origins. Дозволено loopback або RFC1918 IPv4, TLS 1.2+, без мережевого доступу для сторонніх користувачів. Адаптер має бути довіреним локальним виконуваним файлом; він запускається з правами власника ПК. Припущення прототипу: аудіо, яке надсилається тут, це тільки вже синтезована репліка співрозмовника, не мікрофон, камера або транскрипт.

Хост може опублікувати окремий HLS сегмент до завершення решти кліпу, якщо адаптер видає кадри поступово. Адаптер audio.cpp CLI рендерить **цілу репліку першою**, тому FFmpeg передає її вже після генерації; цей шлях не є потоковою нейронною інференцією та не гарантує режиму в реальному часі. Це звичайний HLS з незалежними сегментами близько секунди, не LL‑HLS і не WebRTC. Реальна затримка включає warm-up, рендер, кодування, Wi‑Fi й буфер плеєра.

## Відтворювана перевірка транспорту

```sh
python3 server/neural/smoke_transport.py
```

На Linux потрібні `openssl`, `ffmpeg` і `ffprobe` в PATH. Тест піднімає TLS лише на loopback, перевіряє CA, CORS/PNA, обидва сеанси, відмову без коду/адаптера, відкликання URL і доставлення H.264/AAC із тією ж 440 Гц доріжкою. Тестові кольорові прямокутники **не модель і не відеопортрет**. Він не перевіряє справжній Safari на iPhone або RTX 4060.

## Огляд D v2: повноекранний портрет і офлайн CPU

У режимі 9:16 використовуй фото з видимими плечима та інтер’єром. Телефонний кадр — 360×640, квадратні пікселі; адаптер зберігає пропорції та робить центральний cover, не додаючи полів. Для вже підготовлених 9:16 портретів crop не потрібен; для інших джерел можна явно вказати рамку через sidecar, описаний у скрипті `portrait_framing.py`. Якість перевіряй на самому відео, а не лише на портреті.

Щоб відтворити CPU-огляд з тимчасовим записом кадрів по мірі генерації, поклади в робочу папку `input/mira-01.png` тощо (точно 9:16), `audio/mira.wav` і `audio/marko.wav` (моно PCM16/16 кГц, по 10–15 с), `toolchain/audiocpp/audiocpp_cli` та спільний `model.gguf` з описаними вище ліцензіями. На Linux виконай `bash server/neural/render_review_streaming.sh /path/to/work mira-01`. Потрібні `ffmpeg`, `ffprobe`, `python3` і `flock`; за потреби задай `AUDIOCPP_HOME` і `NEURAL_THREADS`. Це оглядовий скрипт з локальними кадрами, а не новий живий WebRTC/HLS transport. CPU-експорт не вимірює RTX 4060 й не повинен використовуватися для інтерактивних реплік.
