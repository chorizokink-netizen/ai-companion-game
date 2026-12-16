# Іконка, заставки й постери «Тихо вдома»

- [Іконка на сітці iOS](ios-home-grid.webp), макет із плиткою 60 pt.
- [Заставка iPhone 13](../../../public/splash/iphone-13.png) · [iPhone SE 2/3](../../../public/splash/iphone-se.png) · [iPhone SE 1](../../../public/splash/iphone-se-1.png)
- Міра: [футболка й каре](poster-mira-tee-default.webp), [картата сорочка й хвилі](poster-mira-plaid-shoulder-waves.webp).
- Марко: [футболка й коротка стрижка](poster-marko-tee-default.webp), [светр із горлом і зачесане назад волосся](poster-marko-turtleneck-brushed-back.webp).

[Усі 18 постерів](../../../public/posters) знято з першого показаного 3D-кадру гри на її штатних вечірніх фонах. viewport 390×844, DPR 3; експорт WebP 390×844. Одяг і волосся, які користувач вибрав раніше, мають завантажитися до того, як постер поступиться місцем 3D. Для денного режиму залишився чинний портрет: окремі набори для дня не додавалися.

[Журнал кадрів](poster-capture.json) містить розміри, SHA-256, роздільність рендера і лічильник першого кадру. Відтворення кадрів із виробничими (компактними) GLB:
```sh
npm run build -- --mode review --outDir /tmp/app-art-review
REVIEW_DIST=/tmp/app-art-review REVIEW_PORT=4192 node scripts/review-server.mjs
# В іншому терміналі:
REVIEW_URL=http://127.0.0.1:4192/ai-companion-game/ node scripts/capture-app-art-posters.mjs
```

Іконку й заставки змодельовано та відрендерено в Blender. iOS отримує [стартові зображення через apple-touch-startup-image](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html). Макет і браузерна емуляція не замінюють перевірки встановлення на фізичному iPhone.

[Перевірка релізу](production-smoke.json): Chromium і WebKit вибирають відповідну заставку для кожного розміру, завантажують лише один потрібний постер і не показують 3D до готовності вибраного одягу та зачіски.
