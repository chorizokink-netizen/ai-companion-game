# Живі рухи Міри й Марка

Кадри взято в самій грі, на середині кожного кліпу: 390×844 CSS px, DPR 3 (файли 1170×2532). Камера, освітлення, одяг і зачіски штатні; інтерфейс дзвінка приховано лише для кадру.

| Рух | Міра | Марко |
| --- | --- | --- |
| Дихання й перенесення ваги | [Кадр](mira-breath-shift.webp) | [Кадр](marko-breath-shift.webp) |
| Прибрати волосся за вухо | [Кадр](mira-tuck-hair.webp) | [Кадр](marko-tuck-hair.webp) |
| Підперти щоку | [Кадр](mira-listen-cheek.webp) | [Кадр](marko-listen-cheek.webp) |
| Відпити з чашки | [Кадр](mira-sip-cup.webp) | [Кадр](marko-sip-cup.webp) |
| Розправити плечі | [Кадр](mira-shoulder-stretch.webp) | [Кадр](marko-shoulder-stretch.webp) |
| Тихий сміх | [Кадр](mira-soft-laugh.webp) | [Кадр](marko-soft-laugh.webp) |

[Журнал кадрів і матриця образів](capture.json) та [опис кліпів](../../../public/anims/README.md).

Відтворення в релізному рендері з режимом покадрової перевірки:
```sh
npm run build -- --mode review --outDir /tmp/tykho-idle-review
REVIEW_DIST=/tmp/tykho-idle-review REVIEW_PORT=4197 node scripts/review-server.mjs
# В іншому терміналі:
node scripts/review-idle-anims.mjs
```

Додатково: [аудит контактних положень Blender](contact-authoring.json), [перевірка спільних рухів із зачісками й одягом](shared-motion-fit.json), [запуск у Chromium і WebKit](production-smoke.json).

[Контроль волосся](contact-hair.json) перевіряє всі фактичні зачіски на відповідних траєкторіях із частотою 10 Гц. Непрозорі поверхні волосся, обличчя та чашки чисті на перевірених зразках. Окремі перетини низько біля стегон лишилися поза [штатним кадром по груди](low-hand-projection.json).
