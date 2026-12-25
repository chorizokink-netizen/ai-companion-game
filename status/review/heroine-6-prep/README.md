# Підготовчий етап обличчя №6 — 25.12

База `f28034fc4d976bf46e6af449ba78d605b0097e8c` (PR #147 вже у main). Активний descriptor не змінено; Міра 2 залишається в грі й резерві. Нових зображень, голосів або відео не створено, Git-джерела не видалено.

- Локально 25/25 тестів пройшли (10 нових контрактів, 14 існуючих/розширених validator tests, 1 isolated single-config route test); реальний FFmpeg smoke декодував лише наявний контрольний файл, не нову героїню.
- `npm run validate:heroine6` та `npm run validate:heroine6:release` **FAIL**: у main станом на цей commit немає `assets-src/heroine-candidates/heroine-006/source`; на той час матеріали Леоніда ще не підтверджено. Оновлення: [REFERENCE-DEC25](REFERENCE-DEC25.md) підтверджує статичний пакет, не реліз. Не було нового нативного чи WebKit-прогону. Підготовлений код не є релізною збіркою або green CI.
- Додано source manifest шаблон, fail-closed intake і release receipt verifier. `config` формується лише із перевіреного портрета та координат рота. Після доставки матеріалів потрібні фактичні 30fps відео/анімація, усі підписані voice clips, перевірка PR147, актуальна single-clip native інтеграція, реальні web/iOS tests і скриншоти. Див. `docs/heroine-6-intake.md`.
