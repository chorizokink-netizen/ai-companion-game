#!/usr/bin/env python3
"""Merge the two non-overlapping browser batches after a temporary-disk interruption."""
import json, sys
from pathlib import Path
batch1_log, batch2_file, corpus_file = map(Path, sys.argv[1:])
corpus = json.loads(corpus_file.read_text())["entries"]
phase1 = [json.loads(x) for x in batch1_log.read_text().splitlines() if x.strip()]
phase2 = json.loads(batch2_file.read_text())
assert len(phase1) + len(phase2["entries"]) == 20
variant = phase2["model"].split("-")[1]
for r in phase1:
    assert r.pop("variant") == variant
entries = []
for i, (row, ref) in enumerate(zip(phase1 + phase2["entries"], corpus)):
    assert row["id"] == ref["id"]
    entries.append(dict(row, condition=ref["condition"], batch=1 if i < len(phase1) else 2))
phase2["entries"] = entries
phase2["runNotes"] = ("Two non-overlapping timed batches after a temporary-volume interruption. "
                      "Runtime and model boot timings above refer to the second batch only.")
print(json.dumps(phase2,ensure_ascii=False,indent=2))
