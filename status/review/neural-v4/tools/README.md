# Відтворити CPU-огляд

1. Завантажити [LivePortrait на 9b294b3](https://github.com/KlingAIResearch/LivePortrait/tree/9b294b3d0536135442ea73cb01e6cb3ca7029dd3) і [5 ваг з офіційного набору](https://huggingface.co/KlingTeam/LivePortrait/tree/82a4fa6735ca58432b6ce39301b4b9ee066dea47/liveportrait) за шляхами в `weights.sha256`. Виконати `sha256sum -c weights.sha256` від кореня LivePortrait. Не потрібні модулі/ваги InsightFace.
2. У Python 3.12 встановити PyTorch CPU 2.6.0, torchvision 0.21, numpy, scipy, opencv-python-headless, PyYAML, rich, Pillow та mediapipe. Потрібні FFmpeg/ffprobe і [офіційна модель Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker#models). Використати той самий оригінальний [manifest і JPEG](../../neural-v2/portraits).
3. Вказати корінь LivePortrait у `PYTHONPATH` і запустити з цієї папки:

    PYTHONPATH=/path/to/LivePortrait OPENBLAS_NUM_THREADS=1 python render.py --task /path/to/face_landmarker.task --portraits ../../neural-v2/portraits --out /tmp/portrait-v4 --threads 7
    PYTHONPATH=/path/to/LivePortrait OPENBLAS_NUM_THREADS=1 python review.py --task /path/to/face_landmarker.task --out /tmp/portrait-v4

Рендер створює тільки першу пару, 25 унікальних позицій на секунду без інтерполяції. Декодер перевіряє формат і відносні, а не абсолютні ознаки виразу; фінальна оцінка природності візуальна. З іншими версіями бібліотек байти можуть відрізнятися.
