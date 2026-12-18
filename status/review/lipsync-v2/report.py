"""Generate the lip-sync model comparison from measured artifacts."""
import argparse
import json
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
import statistics
from corpus import load,BASE

def u(x,n=1):
    return "—" if x is None else f"{x:.{n}f}".replace(".",",")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,required=True)
    p.add_argument("--data",type=Path,required=True,help="Decision and paired model measurements JSON")
    a=p.parse_args()
    d=load(a.data)
    rows=[]
    for x in d["models"]:
        rate=x.get("matchRate")
        rows.append(f"| {x['name']} | {x.get('evaluated',0)}/20 | "
                    f"{x.get('matches','—')}/{x.get('events','—')} ({u(rate*100 if rate is not None else None)}%) | "
                    f"{u(x.get('mouthEdgeRms'),2)} | {u(x.get('skinTemporalHpP95'),3)} | "
                    f"{u(x.get('lseC'),2)} / {u(x.get('lseD'),2)} | {x['note']} |")
    table="\n".join(rows).replace("(—%)","—")
    samples="\n".join(f"- [{x['label']}]({x['path']})" for x in d.get("samples",[])) or "Зразків нового рендера немає."
    summary=f"""# Порівняння моделей ліпсинку

{d['decision']}

## Корпус і метрики

[Корпус](corpus.json): 20 незмінних реплік Piper, 10 для Mira №1 і 10 для Marko №1, з короткими фразами та довшими репліками різного темпу. Джерело: `{BASE}` (`call-neural-stream`, HD v4, 720×1280, 25 кадрів/с). У парних вимірах збережено AAC та часові мітки; для поточних файлів із попередньої заміни походження MFA підтверджено бітовою рівністю AAC. Жодної заміни тексту чи голосу.

| Модель | Файлів | Збіг MFA↔MediaPipe | Різкість зони губ ↑ | Несталість шкіри ↓ | LSE-C ↑ / LSE-D ↓ | Статус |
|---|---:|---:|---:|---:|---:|---|
{table}

- Для всіх пар використано ті самі оцінювані входження м/п/б/о/у/а, що і в поточному V4. Під час вимірювання кандидатів пропуски не зменшують знаменник; часткові прогони не порівнюються як повні. Числа описують геометричний критерій у вікні ±40 мс, не підтверджують точність ≤40 мс для сприйняття.
- Різкість: медіана RMS градієнта в нормалізованій зоні рота під час мовлення. Додатковий показник світлих малонасичених країв у CSV не є надійною маскою зубів; оцінку зубів звіряємо в крупних порівняльних кадрах. Несталість: медіана кліпових P95 покадрової різниці високих частот шкіри навколо рота після стабілізації за орієнтирами вихідного обличчя. Це індикатори втрати деталей/мерехтіння, не суб’єктивна шкала фотореалізму.
- LSE-C/D, якщо наведено, — середні по файлах, однаковий фіксований оригінальний crop для пар і Oxford SyncNet V2 для офлайн-дослідження. Відсутні дані не оцінювались як нуль.
- Поріг відбору для пакета: ≥75% на всіх 20 за відсутності помітного розмиття/мерехтіння. Запобіжні індикатори: медіана різкості не нижче 90% поточної, несталість шкіри не більше 120% поточної. Пакет із новим мовленням допускається лише після окремої перевірки всіх 318 мовних кліпів та ≤12 МБ на портрет разом зі станами.

Рядки по кліпах: [CSV](per-clip.csv). LSE окремо: файли `lse-*.json`, якщо запуск дав результат.

## Порівняльні ролики

{samples}

Формат ліворуч/праворуч, спільна оригінальна звукова доріжка, зверху портрет, знизу збільшена ділянка рота.

## Ліцензійний і технічний відбір

- [MuseTalk 1.5](https://github.com/TMElyralab/MuseTalk/tree/69963839c0cdb66f63a6530c98a329dc3015138b): код і [ваги MIT](https://huggingface.co/TMElyralab/MuseTalk/blob/b32b9e5e6dcb70f4c9206ca35d094a6e9eec5975/NOTICE). Автори окремо застерігають щодо комерціалізації HDTF, тож локальний тест не є юридичним погодженням. VAE і Whisper із зафіксованих release; DWPose/S3FD/парсер замінено на MediaPipe та локальну маску; фіксовані 25 кадрів/с, FP16, 10 Whisper-токенів на кадр, без заміни AAC.
- [LatentSync](https://github.com/bytedance/LatentSync): код Apache-2.0; [умови ваг OpenRAIL++](https://huggingface.co/ByteDance/LatentSync/discussions/3), не Apache-2.0. 1.5 можна розглядати як окремий дослідницький контроль; upstream вказує мінімум 8 ГБ для 1.5 та 18 ГБ для 1.6. Не вважаємо 1.6 придатною на цій RTX 4060 8 ГБ без окремого проходження.
- [EchoMimic V1](https://github.com/antgroup/echomimic), [ліцензія сховища ваг Apache-2.0](https://huggingface.co/BadToBest/EchoMimic/blob/987c98d1d00a5fd062c5f087719af663fa90bc53/LICENSE), опис авторів орієнтований на дослідження. Перевірено шлях EchoMimic як представника групи Hallo/EchoMimic; окремий запуск [Hallo](https://huggingface.co/fudan-generative-ai/hallo) не приписано EchoMimic.
- [Wav2Lip / GAN](https://github.com/Rudrabha/Wav2Lip#license-and-citation): публічні ваги некомерційні; окремий HD варіант спрямовує до комерційного сервісу, дозвільних локальних ваг не підтверджено. Не застосовували до пакетів і не вигадували метричних значень.
- [Oxford SyncNet V2](https://www.robots.ox.ac.uk/~vgg/software/lipsync/) використано лише для дослідницької метрики, не додається до гри. Жодних ваг у репозиторії.

{d.get('runtimeNote','')}

## Відтворення

`corpus.py` і `evaluate.py` використовують SHA-256, контроль PTS та однакові оціночні вікна з попереднього аудиту; `musetalk_bench.py` — ізольований локальний прогін; `compare.py` генерує синхронне відео для огляду. Параметри відтворення та результати адаптерів у цій папці, якщо вони були доступні.
"""
    (a.root/"README.md").write_bytes(summary.encode())

if __name__=="__main__":
    main()
