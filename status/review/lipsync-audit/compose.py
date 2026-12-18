"""Write the Ukrainian report from the actual result files."""
import argparse
from collections import Counter
import json
from pathlib import Path
from score import TARGET, read, summarize

def percent(m,n):
    return f"{100*m/n:.1f}".replace(".",",")+"%" if n else "—"
def counts(c):
    return f"{c['matched']}/{c['scored']} ({percent(c['matched'],c['scored'])})"

def add(d,key):
    return sum(v.get(key,0) for v in d.values())

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--report",type=Path,required=True)
    a=p.parse_args()
    s=read(a.report/"summary.json")
    stats=s["candidateResults"]
    before,after=s["baseline"],s["final"]
    initial,final=s["baselineMatched"],s["finalMatched"]
    n,m=s["baselineScored"],s["finalScored"]
    paragraphs=[
      "# Аудит ліпсинку українських HD-реплік",
      "Вхід: `call-neural-stream` на `cc135110cec96a245666e2cd0b322b41e4ba5f8d`, `public/neural-packs/v4`. "
      "Версії v1–v3 й файли Leonid не змінено. Підсумок не є оцінкою людським оком.",
      "## Підсумок",
      f"Перевірено **{s['allClips']}** MP4: **{s['mfaVoicedClips']}** із мовленням (10 110 вирівняних фонем), "
      f"**{before['silent']}** без мовлення, з яких фонемних збігів не рахували. "
      f"Із 318 реплік {before['not-scored']} не містять оцінюваних фонем. "
      f"На решті: **{initial}/{n} ({percent(initial,n)}) → {final}/{m} ({percent(final,m)})** збігів геометричного критерію.",
      f"Поріг для кліпу **≥80%**: {before['pass']} → {after['pass']} пройшли; "
      f"усі **{before['retry']}** кліпів нижче порога були подані на новий рендер, "
      f"замінено **{stats.get('replaced',0)}**, залишилось **{after['retry']}** нижче порога. "
      f"Помилки рендера: {stats.get('render-error',0)}. Таблиця [по кліпах](paired-clips.json).",
      f"Контроль зсувом +160 мс (за придатними вікнами контролю): "
      f"{s['controlMatched']}/{s['controlScored']} ({percent(s['controlMatched'],s['controlScored'])}). "
      "Вроджена схожість сусідніх артикуляцій і малі вибірки не дають використовувати цей тест як гарантію якості.",
      "## По портретах",
      "| Портрет | До | Після | Перший пакет / повний, МБ |\n|---|---:|---:|---:|"
    ]
    b=s["byPortraitBefore"]; z=s["byPortraitAfter"]
    for ident in sorted(b):
        power=s["budgetWithValidatedCandidates"][ident]
        conv=lambda d: f"{add(d,'matched')}/{add(d,'scored')} ({percent(add(d,'matched'),add(d,'scored'))})"
        paragraphs[-1]+=f"\n| {ident} | {conv(b[ident])} | {conv(z[ident])} | {power['startupBytes']/1e6:.2f} / {power['totalBytes']/1e6:.2f} |"
    paragraphs.extend(["## По фонемах",
       "| Група фонем | До | Після |\n|---|---:|---:|"])
    for q in TARGET:
        c=Counter(); d=Counter()
        for ident in b:
            c.update(b[ident][q]); d.update(z[ident][q])
        paragraphs[-1]+=f"\n| {q} | {counts(c)} | {counts(d)} |"
    paragraphs += [
      "[Матриця портрет × фонема](portrait-phoneme.csv) містить сирі чисельники, знаменники та відсотки. "
      "[Інтервали MFA](phone-times.json) містять час слів і всіх фонем вихідних файлів з їхніми SHA-256. "
      "У прийнятих нових відео аудіо й часові мітки AAC лишилися ідентичні, тому інтервали не перераховували.",
      "## Метод і межі",
      "1. З готового MP4 декодовано аудіо, ресемпловано у WAV 16 кГц, вирівняно до тексту маніфесту з MFA v3.4.5. "
      "Для 51 слова, відсутнього у словнику, додано до двох варіантів вимови українською G2P тої самої версії; "
      "у фінальному вирівнюванні нема міток невідомої фонеми. Час MFA є оцінкою моделі, а не ручною розміткою. "
      "CTC XLSR використано окремо як додаткову перевірку, не як джерело фонемної статистики.",
      "2. MediaPipe Face Landmarker на 25 кадр/с вимірює просвіт губ по нормалі до лінії куточків та нормує ширину рота "
      "за відстанню між зовнішніми кутиками очей; базова форма береться з тихих кадрів цього кліпу. "
      "Для м/п/б: просвіт/ширина ≤0,095; для о/у: ширина ≤94% спокійного значення та видимий овальний отвір; "
      "для а: просвіт/ширина ≥0,20 та абсолютне відкриття вище тихої бази. Враховано м’які/довгі варіанти приголосних "
      "та близькі алофони голосних. Для п/б береться рання частина інтервалу, не вибух наприкінці.",
      "3. Форма повинна спостерігатися в кадрі в межах ±40 мс від цільової точки, також не далі 20 мс за межами "
      "змодельованого інтервалу. Вікно пошуку, крок відео 40 мс і 2D-виміри **не доводять перцептивний ліпсинк ≤40 мс** "
      "і не вимірюють випинання губ у глибину. Кліпи з 1–2 входженнями мають особливо нестійку частку.",
      "4. Повторний HD-рендер використовує обмежену локальну деформацію губ, плавне підведення на сусідніх кадрах, "
      "NVENC і біт-точне копіювання AAC. Не змінює голос, повороти голови чи портрет. "
      "Заміна допускається лише при ≥80%, без втрати вже зарахованих фонем, зі сталим знаменником, без суттєвого "
      "падіння незалежної CTC-перевірки, після перевірок кількості кадрів, PTS, чорних кадрів і ліміту кешу. "
      "Кліпи, що не пройшли, не опубліковано як виправлені.",
      "## Відтворення та ліцензії",
      "На Linux: `./run_mfa.sh /path/to/old-v4 /path/to/scratch` (або `bash run_mfa.sh …`), встановлені MFA 3.4.5 і FFmpeg. "
      "Скрипт завантажує і звіряє SHA-256 для "
      "[акустичної моделі](https://github.com/MontrealCorpusTools/mfa-models/releases/tag/acoustic-ukrainian_mfa-v2.0.0), "
      "[словника](https://github.com/MontrealCorpusTools/mfa-models/releases/tag/dictionary-ukrainian_mfa-v2.0.0) "
      "і [G2P](https://github.com/MontrealCorpusTools/mfa-models/releases/tag/g2p-ukrainian_mfa-v2.0.0) "
      "McAuliffe & Sonderegger, Ukrainian MFA v2.0.0, CC BY 4.0; ваги в репозиторій не додано.",
      "На комп’ютері з установкою Ampixa: `extract.py` зі шляхом до репозиторію, CTC і Face Landmarker, "
      "потім `score.py --raw RAW.json --mfa phones.json --out baseline.json`; `rerender.py --help` та "
      "`finalize.py --help` для кандидатів. Та сама модель "
      "[XLSR-53 українською](https://huggingface.co/anton-l/wav2vec2-large-xlsr-53-ukrainian) та її "
      "[зафіксований INT8 ONNX](https://huggingface.co/XDcobra/wav2vec2-large-xlsr-53-ukrainian/tree/f8c74e379faedf97caf62c2d5240aa2c1f2a1c5c) "
      "Apache-2.0; MediaPipe [Face Mesh V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf), "
      "Apache-2.0. Контрольні суми для ONNX та landmarker зафіксовані в попередніх інструментах аудиту.",
      "Для відтворення базової таблиці використовуйте саме вхідний коміт вище. "
      "`finalize.py` без `--apply` не змінює пакети. Підсумки машинного порівняння: [summary.json](summary.json)."
    ]
    (a.report/"README.md").write_bytes(("\n\n".join(paragraphs)+"\n").encode())

if __name__=="__main__":
    main()
