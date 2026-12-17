#!/usr/bin/env python3
"""Aggregate exact 20-utterance WER and latency; unavailable ASR does not get scored."""
import argparse, importlib.util, json, math, statistics
from collections import Counter
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("corpus", type=Path)
p.add_argument("runs", type=Path, nargs="+")
p.add_argument("--scorer", type=Path, default=None)
a = p.parse_args()
if a.scorer is None:
    a.scorer = Path(__file__).resolve().parent / "../../../../scripts/review-uk-wer.py"
spec = importlib.util.spec_from_file_location("wer", a.scorer)
wer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wer)
corpus = json.loads(a.corpus.read_text())
refs = {entry["id"]:entry for entry in corpus["entries"]}
assert len(refs)==20
def calc(rows):
    return sum(row["substitutions"]+row["deletions"]+row["insertions"] for row in rows) / sum(row["words"] for row in rows) * 100
def stats(v):
    if not v:return None
    v=sorted(v)
    return dict(observations=len(v),medianMs=round(statistics.median(v),3),p95Ms=round(v[math.ceil(0.95 * len(v))-1],3),
                maxMs=round(max(v),3),within1500Ms=sum(x <= 1500 for x in v))
result={}
for file in a.runs:
    bench=json.loads(file.read_text())
    rows=bench["entries"]
    if len(rows)!=20 or {r["id"] for r in rows}!=set(refs):
        raise ValueError(f"{file}: incomplete or duplicate evaluation")
    counts=Counter(r["outcome"] for r in rows)
    metrics=dict(coverage=dict(counts),errors=dict(Counter(r["error"] for r in rows if r.get("error"))),
                 latency=stats([r["ms"] for r in rows if r.get("ms") is not None]),
                 diagnosticsAttemptTime=stats([r["totalAttemptMs"] for r in rows if r.get("totalAttemptMs") is not None]),
                 exactCorpusWER=None)
    if set(counts)<= {"ok","no-match"}:
        score=wer.score(corpus,rows)
        stats_by_condition={}
        for condition in ("clean","room10"):
            sub=[r for r in score["entries"] if refs[r["id"]]["condition"]==condition]
            stats_by_condition[condition]=dict(werPercent=round(calc(sub),3),
                words=sum(r["words"] for r in sub),utterances=len(sub),
                latency=stats([r["ms"] for r in rows if refs[r["id"]]["condition"]==condition and r.get("ms") is not None]))
        metrics.update(exactCorpusWER=score,conditionWER=stats_by_condition)
    result[file.stem]=metrics
print(json.dumps(result,ensure_ascii=False,indent=2))
