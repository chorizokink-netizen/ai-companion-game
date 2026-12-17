# Обличчя Міри й Марка

Крупні плани з активного відеодзвінка, **390 × 844 CSS px, DPR 3** (оригінали **1170 × 2532 px**). У кожній парі однакова камера, вечірнє світло, стандартний образ і поза.

| Персонаж | До | Після | Очі |
| --- | --- | --- | --- |
| Міра | [Кадр](mira-before@3x.jpg) | [Кадр](mira-after@3x.jpg) | [Крупний план](mira-eyes@3x.jpg) |
| Марко | [Кадр](marko-before@3x.jpg) | [Кадр](marko-after@3x.jpg) | [Крупний план](marko-eyes@3x.jpg) |

У виправленій версії рогівка не масштабується по вертикальній осі: саме переповнення цієї координати розтягувало прозорі трикутники до шиї та грудей. Перевірка меж рогівки після скінінгу тепер ловить цю помилку й у вихідних, і в стиснених GLB. Теплий пігмент удвічі слабший, з ширшими м'якими переходами; додаткову плямистість Марка приглушено.

Карти шкіри, пасма брів, вії, райдужки та рогівки підготовлено в Blender 4.3.2 без зовнішніх зображень і ШІ-генерації. У грі шкіра читає один 1024² атлас: RGB — нормалі, A — шорсткість. Легке тепле підсвічування тіней, сатинові лоб/ніс, матові щоки та вологіша межа губ залишаються на спрощеному Lambert-рендері; одяг і волосся не отримують нових шейдерних операцій. Прозора рогівка рухається на вихідному ригу очей.

[Аудит GLB](models.json) порівнює вихідні та готові до публікації моделі. Вихідні GLB зросли на **8,1% / 7,1%**, стиснені збіркою — на **12,0% / 10,0%** (Міра / Марко). У кожному вихідному GLB усі 355 наявних наборів морфів і списки кісток збережено. [Вимірювання FPS](performance.json): послідовність A/B/B/A на однаковому DPR рендера в мобільному профілі браузера; це не замір на фізичному iPhone.

## Відтворення

Після `npm ci`, з каталогу гри:

```sh
mkdir -p /tmp/face-portrait
for cast in mira marko; do
  git show adab5fbdc4c92f4a559a240c1502cac2be846b46:public/avatars/"$cast".glb > "/tmp/face-portrait/$cast.glb"
  node assets-src/talkinghead/transport.mjs prepare "/tmp/face-portrait/$cast.glb" "/tmp/face-portrait/$cast-blender.glb"
  node assets-src/talkinghead/pack-face-realism.mjs extract "/tmp/face-portrait/$cast.glb" /tmp/face-portrait "$cast"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/face-realism.py -- "/tmp/face-portrait/$cast-blender.glb" /tmp/face-portrait "$cast"
  node assets-src/talkinghead/pack-face-realism.mjs pack "/tmp/face-portrait/$cast.glb" /tmp/face-portrait "$cast" "public/avatars/$cast.glb"
done
node scripts/verify-face-realism.mjs /tmp/face-portrait public/avatars
```

Збери базову й оновлену версії з `npm run build -- --mode review` в окремі каталоги. Запусти по одному `scripts/review-server.mjs` із різними `REVIEW_PORT` (4197 і 4198) та відповідним `REVIEW_DIST`. Далі запусти `node scripts/review-faces-realism.mjs before after` для кадрів і `node scripts/review-faces-realism.mjs perf` для порівняння швидкості. Перевірити обидві стиснені збірки можна, додавши їхні каталоги `avatars` як третій і четвертий аргументи скрипту `verify-face-realism.mjs`.
