#!/usr/bin/env python3
"""Render Markdown summary from the scored corpus (commas as decimal separators)."""
import json, pathlib, sys
p=pathlib.Path(sys.argv[1])
m=json.loads(p.read_text())
assert len(m)==5
def f(n, places=2):return f"{n:.{places}f}".replace(".",",")
def sec(v):return f(v/1000)
print("""| Розпізнавач | Середовище | WER усі 20 | WER чисто / шум | p50 чисто / шум | p50 / p95 / max (с) | ≤1,5 с |
| --- | --- | ---: | ---: | ---: | ---: | ---: |""")
for env in ("chromium","node"):
    label="Chromium, профіль iPhone 13" if env=="chromium" else "Node.js, Linux"
    for model in ("tiny","base"):
        run=m[f"{env}-{model}"]
        all_=run["exactCorpusWER"]["wer_percent"]
        c=run["conditionWER"]["clean"]
        n=run["conditionWER"]["room10"]
        l=run["latency"]
        print(f"| [{model} Q5_1]({env}-{model}.json) | {label} | {f(all_)}% | "
              f"{f(c['werPercent'])}% / {f(n['werPercent'])}% | "
              f"{sec(c['latency']['medianMs'])} / {sec(n['latency']['medianMs'])} с | "
              f"{sec(l['medianMs'])} / {sec(l['p95Ms'])} / {sec(l['maxMs'])} | {l['within1500Ms']}/20 |")
print("| [Web Speech API](chromium-speech.json) | Chromium, профіль iPhone 13 | Н/Д | Н/Д | Н/Д | Н/Д: 0 успішних запусків захоплення | Н/Д |")
