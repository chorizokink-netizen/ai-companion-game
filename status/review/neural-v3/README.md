# Міра й Марко · нейровідео v3

Ті самі шість вигаданих облич, які Inal опублікував у [v2](../neural-v2/README.md). Порівняй стани і назви один ID для Міри й один для Марка. Нічого у v2 не змінено.

| Образ | Слухає | Думає | Усмішка | Співчуття | Привітання | Прощання | Аркуш кадрів |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Міра 1 (mira-1) | [MP4](clips/mira-1-listen.mp4) | [MP4](clips/mira-1-think.mp4) | [MP4](clips/mira-1-smile.mp4) | [MP4](clips/mira-1-empathy.mp4) | [MP4](clips/mira-1-hello.mp4) | [MP4](clips/mira-1-goodbye.mp4) | [WebP](sheets/mira-1.webp) |
| Міра 2 (mira-2) | [MP4](clips/mira-2-listen.mp4) | [MP4](clips/mira-2-think.mp4) | [MP4](clips/mira-2-smile.mp4) | [MP4](clips/mira-2-empathy.mp4) | [MP4](clips/mira-2-hello.mp4) | [MP4](clips/mira-2-goodbye.mp4) | [WebP](sheets/mira-2.webp) |
| Міра 3 (mira-3) | [MP4](clips/mira-3-listen.mp4) | [MP4](clips/mira-3-think.mp4) | [MP4](clips/mira-3-smile.mp4) | [MP4](clips/mira-3-empathy.mp4) | [MP4](clips/mira-3-hello.mp4) | [MP4](clips/mira-3-goodbye.mp4) | [WebP](sheets/mira-3.webp) |
| Марко 1 (marko-1) | [MP4](clips/marko-1-listen.mp4) | [MP4](clips/marko-1-think.mp4) | [MP4](clips/marko-1-smile.mp4) | [MP4](clips/marko-1-empathy.mp4) | [MP4](clips/marko-1-hello.mp4) | [MP4](clips/marko-1-goodbye.mp4) | [WebP](sheets/marko-1.webp) |
| Марко 2 (marko-2) | [MP4](clips/marko-2-listen.mp4) | [MP4](clips/marko-2-think.mp4) | [MP4](clips/marko-2-smile.mp4) | [MP4](clips/marko-2-empathy.mp4) | [MP4](clips/marko-2-hello.mp4) | [MP4](clips/marko-2-goodbye.mp4) | [WebP](sheets/marko-2.webp) |
| Марко 3 (marko-3) | [MP4](clips/marko-3-listen.mp4) | [MP4](clips/marko-3-think.mp4) | [MP4](clips/marko-3-smile.mp4) | [MP4](clips/marko-3-empathy.mp4) | [MP4](clips/marko-3-hello.mp4) | [MP4](clips/marko-3-goodbye.mp4) | [WebP](sheets/marko-3.webp) |

Усі стани: 720×1280, 9:16 без полів, H.264, 25 кадрів/с відтворення. 720p зберігає оригінальний інтер’єр, волосся та одяг; модель окремо генерує рух обличчя. Привітання й прощання мають репліки [українського Piper](../../../public/voice/README.md) і кивки. Руки не анімувалися. Для слабкого мовчазного усміху допускається делікатний рух куточків губ і щік зі збереженням текстури, не заміна зубів і не зміна ліпсинку. У слуханні моргання й кивок генерує модель, рух тканини від дихання дуже легкий, а петлі декодовано як три послідовні повтори й порівняно обидва стики із сусідніми кадрами.

## Якість на телефоні й час

Порівняння мовлення із v2, шість роликів 720p та проби 1080p: [якість, метод і обмеження](resolution/README.md). Різкість збільшено без заміни обличчя або домальовування зубів із чужих даних. Для станів використовували нативний 720×1280 композит, для порівняння старого мовлення — відновлення деталей з вихідного портрета. 1080p — тест, не доказ нативної 1080p деталі.

[GFPGAN](https://github.com/TencentARC/GFPGAN/blob/master/LICENSE) поширюється за Apache 2.0 з окремими умовами для сторонніх компонентів, а [CodeFormer](https://github.com/sczhou/CodeFormer/blob/master/LICENSE) має ліцензію S-Lab 1.0 для некомерційного використання. Жодну з цих моделей не застосовано: для порівняння використали реальну текстуру вихідного портрета й обмежили підсилення в рухомих зонах.

36 MP4: 16.06 МБ загалом, 0.20–1.09 МБ на файл. Нейрогенерація й первинне кодування одного стану на CPU: 73.5–454.6 с (5 або 8 потоків залежно від прогону; без підготовки аркушів).

Часи CPU й байти записано окремо для кожного ролика в [metrics.json](metrics.json). Для порівняння, [вимір Inal на RTX 4060](https://github.com/chorizokink-netizen/ai-companion-game/blob/call-neural-stream/status/review/neural-stream/RTX4060.md#L20-L34): 36,91–43,74 згенерованого кадру/с у прогрітому Ampixa TensorRT при 360×640, 157–402 мс від Piper до першого RGB на сервері. Окремі шість MP4 у v2 дали 41,3–43,3 кадру/с із кодуванням; це інший тест. Якщо припустити 10–30% втрат через композитинг і кодування 720p, орієнтир 26–39 кадрів/с (приблизно 4,5–6,8 с для семисекундної петлі без запуску та передачі). 1080p, додаткове відновлення і Warp/GGML можуть бути повільніші. Це оцінка для того ж RTX-бекенда, не вимір v3 чи гарантія живого дзвінка.

Артефакти є офлайн-переглядом. Режим гри і main не змінено.
