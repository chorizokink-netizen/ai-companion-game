#!/usr/bin/env python3
"""Download fixed public FLEURS clips or score a complete 20-utterance ASR run."""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import re
import unicodedata
import urllib.request

SOURCE = "https://huggingface.co/datasets/google/fleurs"
MIRROR = "https://huggingface.co/datasets/rasgaard/fleurs_test"
REVISION = "34796466bf999eeb4658c895dba00069dc9e810c"
ROWS = ("https://datasets-server.huggingface.co/rows?dataset=rasgaard%2Ffleurs_test"
        "&config=uk_ua&split=train&offset=0&length=20")
IDS = [f"uk_ua_{i:04d}" for i in range(20)]

def fetch(url):
    with urllib.request.urlopen(url, timeout=30) as f:
        return f.read()

def prepare(out):
    roots = json.loads(fetch(ROWS))["rows"]
    rows = [r["row"] for r in roots]
    if [r["id"] for r in rows] != IDS or len({r["transcription"] for r in rows}) != 20:
        raise ValueError("Corpus row identities changed")
    out.mkdir(parents=True, exist_ok=True)

    def download(row):
        url = row["audio"][0]["src"]
        if not url.startswith("https://datasets-server.huggingface.co/cached-assets/"
                              f"rasgaard/fleurs_test/--/{REVISION}/"):
            raise ValueError("Corpus revision or asset host changed")
        data = fetch(url)
        if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
            raise ValueError(f"{row['id']} was not WAV")
        wav = row["id"] + ".wav"
        (out / wav).write_bytes(data)
        return dict(id=row["id"], text=row["raw_transcription"], wav=wav,
                    sha256=hashlib.sha256(data).hexdigest(),
                    duration_seconds=round(row["duration"], 3))

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        entries = list(pool.map(download, rows))
    if len({r["sha256"] for r in entries}) != 20:
        raise ValueError("Duplicate recording")
    manifest = dict(source=SOURCE, mirror=MIRROR, revision=REVISION,
                    license="https://creativecommons.org/licenses/by/4.0/",
                    corpus="Google Research FLEURS uk_ua test (mirror rows 0–19)",
                    entries=entries)
    (out / "corpus.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n",
                                      encoding="utf-8")
    print(f"Prepared {len(entries)} native-speaker recordings in {out}")

def tokens(text):
    text = unicodedata.normalize("NFKC", text).casefold().translate(str.maketrans("’‘ʼ`", "''''"))
    return re.findall(r"[^\W_]+(?:'[^\W_]+)*", text, flags=re.UNICODE)

def edits(ref, hyp):
    a, b = tokens(ref), tokens(hyp)
    # tuple is substitutions, deletions, insertions; ties are deterministic.
    prev = [(0, 0, j) for j in range(len(b)+1)]
    for i, wanted in enumerate(a, 1):
        next_row = [(0, i, 0)]
        for j, given in enumerate(b, 1):
            s, d, k = prev[j-1]
            substitution = (s + (wanted != given), d, k)
            s, d, k = prev[j]
            deletion = (s, d+1, k)
            s, d, k = next_row[-1]
            insertion = (s, d, k+1)
            next_row.append(min((substitution, deletion, insertion), key=sum))
        prev = next_row
    s, d, k = prev[-1]
    return dict(words=len(a), substitutions=s, deletions=d, insertions=k)

def score(manifest, hypotheses):
    refs = {r["id"]:r["text"] for r in manifest["entries"]}
    ids = [r["id"] for r in hypotheses]
    if set(refs) != set(IDS) or len(ids) != 20 or set(ids) != set(IDS):
        raise ValueError("Need exactly 20 unique matched clips; no WER from a partial run")
    metrics = []
    for row in hypotheses:
        outcome, value = row.get("outcome"), row.get("text")
        if outcome == "no-match" and value == "":
            pass  # actual acoustic attempt with no recognised words: all deletions
        elif outcome != "ok" or not isinstance(value, str) or not tokens(value):
            raise ValueError(f"{row['id']}: missing/unsupported/permission error makes WER unavailable")
        metrics.append(dict(id=row["id"], outcome=outcome, **edits(refs[row["id"]], value)))
    keys = ("words", "substitutions", "deletions", "insertions")
    counts = {k:sum(r[k] for r in metrics) for k in keys}
    return dict(utterances=20, **counts,
                wer_percent=round(100*sum(counts[k] for k in keys[1:])/counts["words"], 3),
                entries=metrics)

def load(path):
    return json.loads(path.read_text(encoding="utf-8"))

def self_test():
    assert edits("М’який знак!", "м'який знак")==dict(words=2, substitutions=0, deletions=0, insertions=0)
    assert edits("Це мій дім", "Це твій дім зараз") == dict(words=3, substitutions=1, deletions=0, insertions=1)
    assert edits("Чую тебе", "") == dict(words=2, substitutions=0, deletions=2, insertions=0)
    entries = [dict(id=i, text="Мене звати Олена") for i in IDS]
    hyp = [dict(id=i, outcome="ok", text="Мене звати Олена") for i in IDS]
    hyp[0].update(outcome="no-match", text="")
    assert score(dict(entries=entries), hyp)["wer_percent"] == 5.0
    try:
        score(dict(entries=entries), hyp[:-1])
    except ValueError:
        pass
    else:
        raise AssertionError("partial result was scored")
    print("WER tests passed")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("prepare").add_argument("out", type=Path)
    scoring = sub.add_parser("score")
    scoring.add_argument("corpus", type=Path)
    scoring.add_argument("hypotheses", type=Path)
    sub.add_parser("self-test")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare(args.out)
    elif args.action == "score":
        print(json.dumps(score(load(args.corpus), load(args.hypotheses)), ensure_ascii=False, indent=2))
    else:
        self_test()
