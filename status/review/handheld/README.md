# Телефон у руці · Міра / Марко

Кадри зроблені в самому дзвінку через Playwright: iPhone 13, 390×844, DPR 3 (файл і WebGL canvas — **1170×2532**). Камеру ставить на контрольні секунди той самий сценарій, який працює в грі. WebM — **12 с** послідовних кадрів справжнього WebGL-рендера гри, без інтерполяції та повторів (390×844, VP9, 24 кадри/с, без звуку). Міра — денна кухня, Марко — вечірня лоджія. Це браузерна емуляція, не тест на фізичному iPhone.

| Сценарій | Міра | Марко | Кадри |
| --- | --- | --- | --- |
| Зміна хвату | [WebM](mira-grip.webm) | [WebM](marko-grip.webm) | `{mira,marko}-grip-*.webp` |
| Ближче / далі | [WebM](mira-distance.webm) | [WebM](marko-distance.webm) | `{mira,marko}-distance-*.webp` |
| Телефон на столі | [WebM](mira-table.webm) | [WebM](marko-table.webm) | `{mira,marko}-table-*.webp` |
| Встати / пройтися / сісти | [WebM](mira-walk.webm) | [WebM](marko-walk.webm) | `{mira,marko}-walk-*.webp` |
| Повернути камеру й показати кімнату | [WebM](mira-show.webm) | [WebM](marko-show.webm) | `{mira,marko}-show-*.webp` |

`*-capture.json` містять час, положення камери й аватара, фазу кадру, дані WebM і кількість фактично намальованих кадрів; `*-fps.json` — п'ять однакових вікон по 1,3 с до і після зміни. FPS вимірюється лічильником **намальованих** кадрів без запису відео чи скриншотів, на тому самому браузері, з однаковою фіксованою внутрішньою роздільністю 1× (екран залишається DPR 3); другий набір порівняння охоплює п'ять сценаріїв з активною 3D-кімнатою. Різниця менш ніж один кадр за вікно (0,77 FPS) вкладається в дискретність вимірювання, а не підтверджує фізичний FPS на телефоні. `*-speech.json` перевіряють реальне вбудоване привітання та силу тремтіння під час мовлення і тиші.

## Повторити

Спочатку запустіть версію кандидата і точний baseline з `main` в режимі Vite `review`, на різних портах. Браузер можна встановити через `npx playwright install chromium`; для відео потрібні FFmpeg і FFprobe.

```sh
REVIEW_URL=http://127.0.0.1:4276/ node scripts/review-call-handheld.mjs
REVIEW_MODE=fps REVIEW_URL=http://127.0.0.1:4276/ REVIEW_BASELINE_URL=http://127.0.0.1:4275/ node scripts/review-call-handheld.mjs
REVIEW_MODE=speech REVIEW_URL=http://127.0.0.1:4276/ node scripts/review-call-handheld.mjs
REVIEW_MODE=smoke node scripts/review-call-handheld.mjs
```

Додатково: `REVIEW_CAST=mira`, `REVIEW_SCENARIOS=grip,walk`, `REVIEW_MEDIA=frames` або `video`, `REVIEW_OUTPUT=...`, `CHROMIUM_BIN=...`. Production smoke не вмикає review-контролер: відкриває обох у звичайній збірці, дочікується 3D-кімнати й перевіряє рендер, видиму реакцію на реальний touch-свайп і команду «Покажи кімнату» через поле дзвінка.
