# Селфі у відеодзвінку

Аркуш: [шість облич × чотири локації](six-faces-four-selfies.webp). Порядок: кухня, вікно, вулиця, кафе. На аркуші підписано косинусну схожість кожного фінального JPEG з портретом його персонажа.

Змінюються локація, одяг, світло та перспектива фронтальної камери. Кожне зображення згенеровано заново на основі портрета вигаданого персонажа, а не взято з кадру поточного дзвінка. Селфі зберігаються як окремі статичні JPEG 480×640, не перевищують 60 000 байтів і не завантажуються у 3D-режимі. У браузер не потрапляє жодна модель генерації чи зіставлення облич.

## Ліцензії та перевірка

| Компонент | Точний випуск | Ліцензія ваг |
|---|---|---|
| Генерація й автоенкодер | [Black Forest Labs FLUX.2 Klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/tree/e7b7dc27f91deacad38e78976d1f2b499d76a294), [конверсія Q4_0](https://huggingface.co/leejet/FLUX.2-klein-4B-GGUF/tree/3b1f5a9dc3abb32238b053aeb3d823c30afdacbd) | Apache-2.0 |
| Текстовий енкодер | [Офіційний Qwen3-4B Q4_K_M](https://huggingface.co/Qwen/Qwen3-4B-GGUF/tree/bc640142c66e1fdd12af0bd68f40445458f3869b) | Apache-2.0 |
| Детектор облич і 5 орієнтирів | [OpenCV Zoo YuNet 2023mar](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet) | MIT |
| Вектори схожості облич | [OpenCV Zoo SFace 2021dec](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface) | Apache-2.0 (видавець явно ліцензує всі файли каталогу) |

InsightFace / antelopev2 та некомерційні варіанти FLUX не використовувалися. Генерація виконувалася локально під [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp/tree/9496c7b), без платного API. Моделі не входять до публікації.

Для перевірки використовували YuNet і п'ять опорних точок, `FaceRecognizerSF.alignCrop`, ознаки SFace та косинус між L2-нормованими векторами. На фінальному JPEG потрібне рівно одне обличчя, косинус не нижче 0.6 до портрета цього персонажа й вищий, ніж до решти п'яти портретів. Поріг застосовано до чисел до округлення; це метрика конкретно SFace, а не взаємозамінна шкала всіх моделей. [Оцінки й SHA-256](../../../assets-src/neural-video/selfies-v2/checks.json) перевіряються проти фактичних байтів під час збірки; вимірювання, генерація та ручний візуальний відбір не виконуються в CI.

SHA-256 файлів ваг:

```text
d1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4  FLUX Klein Q4_0
7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5  Qwen3 Q4_K_M
ca70d2202afe6415bdbcb8793ba8cd99fd159cfe6192381504d6c4d3036e0f04  FLUX VAE
8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4  YuNet
0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79  SFace
```

Щоб повторити вимірювання, завантажте шість файлів `video-mode/portraits/{mira,marko}-{1,2,3}.webp` з релізу гри, установіть `opencv-python-headless==5.1.0.95` і NumPy та виконайте `python status/review/selfies-v2/verify.py <каталог-портретів> <yunet.onnx> <sface.onnx>`.

Після публікації `node status/review/selfies-v2/verify-published.mjs` перевіряє всі 24 файли на Pages за SHA-256 і розміром.
