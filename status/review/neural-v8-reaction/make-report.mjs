import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
const review=path.dirname(fileURLToPath(import.meta.url));
const [chromium,webkit]=await Promise.all(["chromium","webkit"].map(async e=>{
 const d=JSON.parse(await fs.readFile(path.join(review,`reaction-${e}.json`),"utf8"));
 assert.equal(d.engine,e);
 assert.equal(d.count,100);
 for(const variant of ["before","after"]) assert.equal(d.summary[variant].latencyMs.n,50);
 return d;
}));
const number=n=>Number.isFinite(n)?n.toFixed(1).replace(".",","):"—";
const f=(o,worst)=>[number(o.p50),number(o.p95),o.max===null&&Number.isFinite(worst)?`— (видимий ${number(worst)})`:number(o.max)].join(" / ");
const row=(d,k)=> {
 const r=d.summary[k];
 return `| ${d.engine} ${d.version} | ${k==="before"?"До":"Після"} | ${f(r.latencyMs,r.worst.latencyMs)} | ${f(r.fullMs)} | ${f(r.gateMs)} | ${f(r.decodeDrawMs)} | ${r.withNetwork}/50 | ${r.warmed}/50 · ${r.prePresented}/50 | ${r.bridge}/50 | ${r.latencyMs.notMeasured}/50 · ${r.fullMs.notMeasured}/50 |`;
};
const worst=(d)=>{
 const r=d.summary.before.worst,g=r.gateMs;
 return `- ${d.engine}: ${number(r.latencyMs)} мс у ${r.portrait}; очікування дозволеного кадру ${number(g)} мс, активація (включно з паузою і можливим seek) ${number(r.seekMs)} мс, декодований кадр і draw ${number(r.decodeDrawMs)} мс, наступна нагода показу ${number(r.paintMs)} мс; запитів реакції після сигналу: ${r.reactionRequestsInWindow}.`;
};
const passes=[chromium,webkit].map(d=>Number.isFinite(d.summary.after.latencyMs.p95)&&d.summary.after.latencyMs.p95<=300);
const md=`# Neural v8 · перший кадр реакції

**Ціль p95 ≤300 мс:** Chromium ${passes[0]?"пройдено":"не пройдено"}, WebKit ${passes[1]?"пройдено":"не пройдено"}. Мілісекунди; кожна трійка: p50 / p95 / max (найближчий ранг).

**Повний цикл у WPE WebKit:** [18/18 підтверджених переходів](full-cycle-webkit.json) реакція → мовлення → слухання, усі шість портретів. Від першого кадру реакції до першого кадру мовлення 2,083–2,271 с (сам відеокліп реакції триває близько 2,04 с); від запиту на повернення до кадру слухання 26–94 мс. У цих повторних циклах 17/18 перших кадрів вклалися в 300 мс; один Марко-3 зайняв 449 мс. [Окремі 18 повних циклів Chromium](full-cycle-chromium/) також перевіряють усі шість портретів. Це окрема перевірка від 50 перших реплік на рушій.

| Рушій | Варіант | Сигнал → перший кадр із реакцією | Сигнал → повний кадр реакції | Очікування межі стану | play → decode + draw | Мережеві GET реакції у вікні | Успішний прогрів / показ з паузи | Коротке змішування | Без першого / повного кадру |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
${[chromium,webkit].flatMap(d=>["before","after"].map(k=>row(d,k))).join("\n")}

## Звідки брався довгий хвіст

«До» відтворює правило v7 на тому самому плеєрі та матеріалі: згасання мікроруху 120 мс плюс очікування наступного дозволеного за v6 кадру, вже без моргання, і лише потім відтворення реакції. Найдовша пауза між сусідніми дозволеними кадрами у шести денних портретів — 2,40–3,32 с. Найгірші спроби, які встигли показати кадр:
${[chromium,webkit].map(worst).join("\n")}

Тайм-аут межі v7 (3 650 мс) або пропущений перший кадр не підмінено ретраєм. Ці спроби ідуть після всіх видимих кадрів; «—» означає, що відповідний перцентиль або максимум минув останній видимий кадр. Якщо максимум недоступний, у дужках наведено найбільший підтверджений час показу.

Файли вже були відкриті (\`readyState ≥ 2\` до сигналу в ${chromium.summary.before.predecoded}/50 Chromium і ${webkit.summary.before.predecoded}/50 WebKit). Плеєр та медіа на одному локальному сервері; лічильник бачить фактичні браузерні запити до кліпу. Це показує, чи холодний transfer пояснює локальний хвіст, але не гарантує той самий час на повільній мережі або в реальному Safari.

## Зміна і межі

- Плеєр починає завантаження реакції вибраного портрета під час під'єднання. Якщо перший кадр біля 0 уже декодовано й відео стоїть на паузі, повторно використовуємо його без зайвого play/pause. Якщо ні, запускаємо беззвучний прогрів до справжнього callback декодованого кадру та перемотуємо той самий елемент. На репліці не чекаємо на ще не завершений прогрів: скасовуємо його і використовуємо звичайний шлях.
- Зберігаємо пряме склеювання v6, якщо дозволений кадр готовий вчасно. Інакше після приблизно 150 мс залишаємо останній видимий кадр слухання і показуємо поверх нього вже декодоване відео реакції (номінальне змішування 55 мс, перший змішаний кадр містить 24% нової картинки). Повний кадр вимірюємо окремо: в WebKit наступний кадр декодера може збільшити цю затримку. Холодне копіювання GPU-буфера і синхронну зупинку декодера з критичного переходу прибрано.
- Слухання продовжує просуватися поза видимим шаром, а після завершення мовлення повертаємо його без seek; останній кадр мовлення розчиняється окремим шаром. Якщо після повернення WPE не дає callback кадру, плеєр оновлює полотно лише за наявності декодованих даних і реального руху медіагодинника. Моргання, звук і самі файли мовлення не змінено.
- 50 проб на варіант і рушій, усі шість денних портретів, однакові зафіксовані фази, 300 мс однакового часу слухання перед запитом. Першу репліку міряємо у свіжій сторінці. Локальний Chromium/Windows і WPE WebKit/Linux, обидва з профілем iPhone 13 у Playwright; це не фізичний iPhone і не production. Момент показу — найближчий \`requestAnimationFrame\` після зміни кадру або видимості (справжній \`requestVideoFrameCallback\` або готовий нульовий кадр у паузі); аудіо не входить у замір. Та сама добірка v7, шість мовних MP4 перевіряємо за SHA-256 з \`anchors.json\`. ${webkit.batching??""}
- Вимірювання завершується після кадру реакції. Окремий [піксельний тест](frame-blend-check.mjs) знімає фактичну композицію двох шарів і перевіряє внесок 24%, повну реакцію та повторний перехід. [Тести прогріву](primer.test.mjs) перевіряють декодований кадр, перемотування і відміну/відмову autoplay. Це локальний шестипортретний перегляд, не виробничий плеєр гри. Фізичний Safari на iPhone, повільна мережа та сприйняття змішування не перевірені.

## Відтворення

У \`IDLE_PACK_ROOT\` поклади початкові \`public/neural-packs/v4/<portrait>/say-hello.mp4\` (наприклад, з \`call-neural-stream\` на \`d068fe1694beb17acf2d90d9292a99b54e26e944\`), вкажи \`IDLE_PLAYWRIGHT_ROOT\` і \`IDLE_TEMP\`. Запуски:

\`\`\`shell
node status/review/neural-v7-idle/run.mjs chromium bench50
LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe LP_NUM_THREADS=2 node status/review/neural-v7-idle/run.mjs webkit bench50
node status/review/neural-v8-reaction/frame-blend-check.mjs chromium
node status/review/neural-v8-reaction/frame-blend-check.mjs webkit
node --test status/review/neural-v8-reaction/primer.test.mjs
node status/review/neural-v7-idle/motion-qa.mjs
node status/review/neural-v8-reaction/validate-release.mjs
\`\`\`

[Chromium CSV](reaction-chromium.csv) · [WebKit CSV](reaction-webkit.csv) · [Chromium JSON](reaction-chromium.json) · [WebKit JSON](reaction-webkit.json) · [Chromium, повні цикли](full-cycle-chromium/) · [WebKit, 18 повних циклів](full-cycle-webkit.json) · [Рух медіагодинника і декодованих кадрів після повернення](webkit-visible-return.json).
`;
await fs.writeFile(path.join(review,"README.md"),md);
