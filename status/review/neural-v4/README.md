# Нейровідео v4 · міміка у відеодзвінку

Готові всі шість портретів. Для Міри 2–3 та Марка 2–3 використано ті самі криві виразу й налаштування рендеру, що й для схвалених Міри 1 та Марка 1. Оригінали Inal і файли v2/v3 не змінено.

| Стан | Міра 1 | Марко 1 | Відмінність |
|---|---|---|---|
| Слухає | [MP4](clips/mira-1-listen.mp4) · [кадр](frames/mira-1-listen.webp) | [MP4](clips/marko-1-listen.mp4) · [кадр](frames/marko-1-listen.webp) | Закритий або ледь відкритий, нерухомий рот; погляд у камеру; моргання й два неквапливі кивки |
| Думає | [MP4](clips/mira-1-think.mp4) · [кадр](frames/mira-1-think.webp) | [MP4](clips/marko-1-think.mp4) · [кадр](frames/marko-1-think.webp) | Погляд убік і вгору приблизно на секунду, губи зімкнуті |
| Усмішка | [MP4](clips/mira-1-smile.mp4) · [кадр](frames/mira-1-smile.webp) | [MP4](clips/marko-1-smile.mp4) · [кадр](frames/marko-1-smile.webp) | Усмішка без мовлення, підняті щоки й легкий прищур |
| Співчуття | [MP4](clips/mira-1-empathy.mp4) · [кадр](frames/mira-1-empathy.webp) | [MP4](clips/marko-1-empathy.mp4) · [кадр](frames/marko-1-empathy.webp) | Підняті внутрішні кутики брів, м’який погляд, закритий рот і легкий нахил голови |
| Привітання | [MP4](clips/mira-1-hello.mp4) · [кадр](frames/mira-1-hello.webp) | [MP4](clips/marko-1-hello.mp4) · [кадр](frames/marko-1-hello.webp) | Виразніша усмішка, відкритіший погляд і один кивок |
| Прощання | [MP4](clips/mira-1-goodbye.mp4) · [кадр](frames/mira-1-goodbye.webp) | [MP4](clips/marko-1-goodbye.mp4) · [кадр](frames/marko-1-goodbye.webp) | Тихіша усмішка, нахил в інший бік і два менші кивки |

**Аркуші шести виразів:** [Міра 1](sheets/mira-1.webp) · [Марко 1](sheets/marko-1.webp)  
**Кадри в часі:** [Міра 1](sheets/mira-1-motion.webp) · [Марко 1](sheets/marko-1-motion.webp)  
**Порівняння v3 / v4:** [Міра 1](sheets/mira-1-v3-v4.webp) · [Марко 1](sheets/marko-1-v3-v4.webp)

Усі MP4: 720×1280, H.264, 25 FPS, без аудіо. Привітання і прощання тут невербальні: кивок замість помаху, бо LivePortrait анімує обличчя, а не кисті. Нижче від обличчя під час слухання додано тільки ледь помітний циклічний рух тканини. Контрольні метрики руху, розміри й час кожного кліпу: [metrics.json](metrics.json).


## Ще чотири портрети

| Портрет | Аркуш станів | Кадри в часі | MP4 |
|---|---|---|---|
| Міра 2 | [6 станів](sheets/mira-2.webp) | [рух](sheets/mira-2-motion.webp) | [Слухає](clips/mira-2-listen.mp4) · [Думає](clips/mira-2-think.mp4) · [Усмішка](clips/mira-2-smile.mp4) · [Співчуття](clips/mira-2-empathy.mp4) · [Привітання](clips/mira-2-hello.mp4) · [Прощання](clips/mira-2-goodbye.mp4) |
| Міра 3 | [6 станів](sheets/mira-3.webp) | [рух](sheets/mira-3-motion.webp) | [Слухає](clips/mira-3-listen.mp4) · [Думає](clips/mira-3-think.mp4) · [Усмішка](clips/mira-3-smile.mp4) · [Співчуття](clips/mira-3-empathy.mp4) · [Привітання](clips/mira-3-hello.mp4) · [Прощання](clips/mira-3-goodbye.mp4) |
| Марко 2 | [6 станів](sheets/marko-2.webp) | [рух](sheets/marko-2-motion.webp) | [Слухає](clips/marko-2-listen.mp4) · [Думає](clips/marko-2-think.mp4) · [Усмішка](clips/marko-2-smile.mp4) · [Співчуття](clips/marko-2-empathy.mp4) · [Привітання](clips/marko-2-hello.mp4) · [Прощання](clips/marko-2-goodbye.mp4) |
| Марко 3 | [6 станів](sheets/marko-3.webp) | [рух](sheets/marko-3-motion.webp) | [Слухає](clips/marko-3-listen.mp4) · [Думає](clips/marko-3-think.mp4) · [Усмішка](clips/marko-3-smile.mp4) · [Співчуття](clips/marko-3-empathy.mp4) · [Привітання](clips/marko-3-hello.mp4) · [Прощання](clips/marko-3-goodbye.mp4) |

Павлу для інтеграції після [PR #105](https://github.com/chorizokink-netizen/ai-companion-game/pull/105): [карта 24 тихих кліпів](video-mode-assets.json) містить назви цільових файлів, тривалість, розмір і SHA-256; озвучені фрази Inal не замінюються.

Діагностика в [metrics.json](metrics.json): геометричні заміри брів доповнюють оцінку виразу там, де автоматичний бал MediaPipe не досягає порога; контрольні кадри перевірено окремо.

## Як зроблено

Рот, очі, усмішка, брови, погляд і поворот голови керуються окремими кривими. Замість нейромоделі, що прогнозує рух за звуком, цей перегляд використовує [LivePortrait 9b294b3](https://github.com/KlingAIResearch/LivePortrait/tree/9b294b3d0536135442ea73cb01e6cb3ca7029dd3): ліп-ретаргетинг утримує рот у спокої, eye-retargeting керує морганням/прищуром, а вираз і поза змінюються незалежно від аудіо. Модель рендерить ділянку обличчя; вихідні 720×1280 поза нею зберігаються. Це офлайн-огляд, не новий режим сайту.

Оригінали: [Inal, v2](../neural-v2/README.md). [Пін офіційних ваг](https://huggingface.co/KlingTeam/LivePortrait/tree/82a4fa6735ca58432b6ce39301b4b9ee066dea47), [MIT](tools/LIVEPORTRAIT-LICENSE.txt). Кроп і виміри зроблено MediaPipe Face Landmarker, не вагами InsightFace. Ваги не включені. [Відтворення](tools/README.md).
