# Міра й Марко: порівняння аватарів на телефоні

**C · фотограметрія, пробна версія.** Ліворуч поточний Rocketbox, праворуч кандидат.
Перенесено фототекстуру й частину геометрії обличчя на наявний риг; волосся-картки, очі, губи та міміка переважно залишилися від Rocketbox. Це не повна заміна голови. 

| | Анфас | ¾ | «А» | Усмішка | Rocketbox → скан, FPS | GLB скана |
|---|---|---|---|---|---:|---:|
| Міра | [Відкрити](mira-scan-vs-rocketbox-front.webp) | [Відкрити](mira-scan-vs-rocketbox-three-quarter.webp) | [Відкрити](mira-scan-vs-rocketbox-a.webp) | [Відкрити](mira-scan-vs-rocketbox-smile.webp) | 60.00 → 59.99 | 3,013,340 Б |
| Марко | [Відкрити](marko-scan-vs-rocketbox-front.webp) | [Відкрити](marko-scan-vs-rocketbox-three-quarter.webp) | [Відкрити](marko-scan-vs-rocketbox-a.webp) | [Відкрити](marko-scan-vs-rocketbox-smile.webp) | 59.99 → 59.97 | 2,772,132 Б |

Окремі кадри: 390×844 CSS, DPR 3 (1170×2532 px), справжній рендер дзвінка з однаковою постановкою поз, камери й світла. FPS: медіана п’яти однакових вікон у браузерному профілі iPhone 13 (Chromium SwiftShader, рендер DPR 1); це не тест фізичного iPhone. Див. [сирі заміри й SHA-256](audit-scan.json), [рухомі канали Міри](mira-rig-audit.json), [Марка](marko-rig-audit.json), [відтворення сканів](../../../scripts/photogrammetry/) і [ліцензії](../../../public/avatars/licenses/Photogrammetry-Route-C.txt).

**A · MetaHuman.** [П’ять дій в UE 5.6 і скрипти конвеєра](../../../scripts/metahuman/). Перевірено два тестові прогони Blender/GLB з 67 каналами й сумісним скелетом. Реальних файлів із UE, кадрів і мобільних замірів ще немає; міст UE on Windows не перевірений.

**B · Avaturn.** Очікує входу власника; T2 GLB ще не експортовано, тому кадрів і замірів немає.

Жодного з кандидатів не зливали в `main` і не виводили на Pages.
