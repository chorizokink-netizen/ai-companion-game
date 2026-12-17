# Кухня Міри й лоджія Марка

Кадри з першого 3D-кадру гри: 390×844, DPR 3 (вихідний буфер 1170×2532).
Для наближення використано ту саму сцену й освітлення, з камерою ближче до обличчя.

| Кімната | День | Вечір |
| --- | --- | --- |
| Кухня Міри | [Кадр](mira-kitchen-day.jpg) · [наближення](mira-kitchen-day-close-up.jpg) | [Кадр](mira-kitchen-evening.jpg) · [наближення](mira-kitchen-evening-close-up.jpg) |
| Лоджія Марка | [Кадр](marko-loggia-day.jpg) · [наближення](marko-loggia-day-close-up.jpg) | [Кадр](marko-loggia-evening.jpg) · [наближення](marko-loggia-evening-close-up.jpg) |

[Журнал кадрів і зіставлення зі стартовими постерами](capture.json) ·
перемикання, збереження вибору й повторний запуск: [Chromium](switch.json), [WebKit](switch-webkit.json).
Після злиття локального діалогу в `main` у WebKit перевірено, що субтитри
не перекривають меню кімнат, діалог і 3D-кадр тривають після перемикання,
а після повторного запуску з’являється постер вибраної кімнати. Реальний мікрофон
і системний голос у цій перевірці не використовувалися.

```sh
npm run build -- --mode review --outDir /tmp/tykho-room-review
REVIEW_DIST=/tmp/tykho-room-review REVIEW_PORT=4197 node scripts/review-server.mjs
# В іншому терміналі:
node scripts/review-rooms-2.mjs
REVIEW_ROOMS_SWITCH=1 node scripts/review-rooms-2.mjs
REVIEW_ENGINE=webkit REVIEW_ROOMS_SWITCH=1 node scripts/review-rooms-2.mjs
node scripts/review-rooms-dialog.mjs
```

Щоб перезаписати чотири постери, виконай перший перегляд з
`REVIEW_WRITE_POSTERS=1`, після цього перебудуй гру і повтори перевірку.
