# Зачіски Міри й Марка

Кадри з відеодзвінка у власних вечірніх кімнатах. Полотно WebGL відрендерено при DPR 3 (1170 × 2532), знімки збережено в 390 × 844.

У цій ревізії оновлено волосся біля скронь Міри, пасма зачесаної назад зачіски та кінчики чубчика Марка. GLB хвиль Міри залишився байт-у-байт тим самим.

| Зачіска | GLB, байти | Кадри |
| --- | ---: | --- |
| Міра · низький хвіст | 256 620 | [Анфас](mira-low-ponytail-front.jpg) · [¾](mira-low-ponytail-three-quarter.jpg) · [Змах](mira-low-ponytail-wave.jpg) |
| Міра · хвилі до плечей | 251 820 | [Анфас](mira-shoulder-waves-front.jpg) · [¾](mira-shoulder-waves-three-quarter.jpg) · [Змах](mira-shoulder-waves-wave.jpg) |
| Марко · чубчик набік | 143 380 | [Анфас](marko-side-sweep-front.jpg) · [¾](marko-side-sweep-three-quarter.jpg) · [Змах](marko-side-sweep-wave.jpg) |
| Марко · зачесане назад | 236 436 | [Анфас](marko-brushed-back-front.jpg) · [¾](marko-brushed-back-three-quarter.jpg) · [Змах](marko-brushed-back-wave.jpg) |

- [Повороти камери −60°/+60°](orbit-checks.webp) показують лінію волосся, скроні, потилицю та кінчики.
- [Змах і знизування плечима](fit-checks.webp) перевірено з усіма чотирма речами з [PR #62](https://github.com/chorizokink-netizen/ai-companion-game/pull/62). Для цього тесту підключено саме GLB та код посадки з #62, не додано їх до цієї гілки.
- [Дані перевірки геометрії](fit-audit.json): Blender порівняв трикутники волосся з тканиною та руками/плечима у збережених позах гри. Спрацьовування між сусідніми пасмами не є цілями цього тесту; базові моделі й одяг не змінено.
- [Перевірка файлів](model-audit.json) · [Параметри зйомки](capture.json) · [Перевірка збірки в браузері](production-smoke.json).
