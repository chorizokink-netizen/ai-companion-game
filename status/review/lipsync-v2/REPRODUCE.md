# Відтворення порівняння

Windows, NVIDIA GeForce RTX 4060 (8 188 MiB доступної за звітом драйвера пам’яті), Python 3.12.10, PyTorch 2.5.1+cu121, PyAV 19.1.0, OpenCV 4.14.0, MediaPipe 1.4.0. Кандидати генеруються по черзі; оцінювання геометрії та Oxford SyncNet виконуються на CPU. Потрібен зафіксований checkout `968e394e5beb6fdbd04a83bb4cffa091547f57c8`, а не змінений `main`.

| Модель | Ревізія коду | Параметри |
|---|---|---|
| MuseTalk 1.5 | `69963839c0cdb66f63a6530c98a329dc3015138b` | `tight`, batch 6, 25 FPS, FP16, 256 px, локальна м’яка маска. |
| EchoMimic V1 | `c32b3a557003f84ead1483a2d2386035685d984d` | Accelerated checkpoint, FP16, 256 px, 6 DDIM кроків, context 4, seed 420, композит тільки нижньої частини обличчя. |
| LatentSync 1.5 | `a229c3948406bc2cf6eaf4873e662e70c6a04746` | Compact, 8 frames, 20 DDIM кроків, guidance 1.0, FP16, таймаут кліпу 125 с. Не є тестом LatentSync 1.6. |

Шаблони команд (`REPO`, `FACE`, каталоги вхідних ваг і виводу замінити локальними абсолютними шляхами):

```text
python corpus.py --repo REPO --out corpus.json
python musetalk_bench.py --repo REPO --landmarker FACE --musetalk MUSE_CODE --weights MUSE_WEIGHTS --deps MUSE_DEPS --profile tight --batch 6 --out MUSE_OUT
python echo_bench.py --repo REPO --landmarker FACE --out ECHO_OUT --size 256 --steps 6 --context 4 --seed 420
python runner.py --repo REPO --face FACE --vae VAE --out LATENT_OUT --profile compact --frames 8 --steps 20 --clip-timeout 125
python evaluate.py --repo REPO --landmarker FACE --out paired.json --candidate musetalk=MUSE_OUT --candidate echomimic=ECHO_OUT --candidate latentsync=LATENT_OUT
python compare.py --repo REPO --landmarker FACE --out CLIPS --candidate MuseTalk=MUSE_OUT --cpu
```

Контроль SHA-256, frame count, PTS та точна рівність AAC-пакетів відбуваються до оцінювання й публікації контрольних відео. Ваги та залежності не включені. Ревізії й SHA-256 див. у відповідних адаптерах/файлах provenance. Числа не є заявою про якість на інших мовах, GPU чи браузерах. Кандидатські ролики призначені для порівняння, не для підміни пакетів.
