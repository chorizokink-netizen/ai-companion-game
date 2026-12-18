#!/usr/bin/env python3
"""Verify the frozen Pavel list, v3 preservation, and v4 H.264/AAC timing.

Piper timing is deliberately not reused for new entries. All 180 new clips
are independently decoded. Optional CTC + facial landmarks examine a fixed
18-clip sample; their ±40 ms search radius is not a measured lip-sync bound.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "neural-voice"))
import audit_neural_voice as base


CORPUS_COMMIT = "6f0a9aa4744f9d99ba566a0c0e8958ef31ebaf65"
CORPUS_SHA256 = "af1b3da1c47580c66c6fe25d01cd14ba921ebe40ec6ead60f4fa56bf9027f20f"
STARTUP_LIMIT = 12_000_000


def fail(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def wait_for(path, deadline):
    while not path.is_file() and time.monotonic() < deadline:
        time.sleep(2)
    if not path.is_file():
        raise FileNotFoundError(path)


def index_corpus(path):
    fail(base.sha(path) == CORPUS_SHA256, "The input is not the audited git blob")
    source = read(path)
    lines = source["lines"]
    fail(source["lineCount"] == len(lines) == len({x["id"] for x in lines}) == 60,
         "Expected 60 unique supplied line IDs")
    fail(Counter(x["persona"] for x in lines) == {"mira": 30, "marko": 30},
         "Expected 30 lines per persona")
    by_portrait = {p: {} for p in base.PORTRAITS}
    for line in lines:
        char = line["persona"]
        fail(set(line["portraitIds"]) == {f"{char}-{i}" for i in (1, 2, 3)},
             f"Wrong source portrait mapping for {line['id']}")
        fail(line["piper"]["speakerId"] == (0 if char == "mira" else 1),
             f"Wrong source Piper speaker for {line['id']}")
        for p in line["portraitIds"]:
            by_portrait[p][line["id"]] = line
    return by_portrait


def technical(path):
    with base.av.open(str(path)) as mux:
        fail(len(mux.streams.video) == 1 and mux.streams.video[0].codec_context.name == "h264",
             f"Expected exactly one H.264 track: {path}")
    x, aa = base.audio(path)
    fail(x is not None, f"Missing audio: {path}")
    vv = base.video(path)
    return x, {**aa, **vv}


def sample_geometry(path, x, row, models):
    tracker, session, vocab = models
    vv = base.video(path, tracker)
    row.update(vv)
    y = base.resample_poly(x, 1, 3)
    y = (y - y.mean()) / base.np.sqrt(y.var() + 1e-7)
    values = {"input_values": y[None].astype(base.np.float32),
              "attention_mask": base.np.ones((1, len(y)), base.np.int64)}
    logits = session.run(None, {m.name: values[m.name] for m in session.get_inputs()})[0][0]
    result = base.force_ctc(logits, base.normalized(row["text"], vocab), vocab)
    if result:
        row["ctc"] = result
        row["targetGraphemeGeometry"] = base.phonetic(row, result)


def open_models(landmarker, aligner):
    if landmarker is None and aligner is None:
        return None
    fail(landmarker is not None and aligner is not None, "Provide both --landmarker and --aligner")
    fail(base.sha(landmarker) == base.LANDMARK_HASH, "Unverified MediaPipe landmarker")
    model = aligner / "model_int8.onnx"
    fail(base.sha(model) == base.HASH, "Unverified Ukrainian XLSR model")
    import mediapipe as mp
    import onnxruntime as ort
    opts = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(landmarker.resolve())),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        num_faces=1, min_face_detection_confidence=.45)
    tracker = (mp.tasks.vision.FaceLandmarker.create_from_options(opts), mp)
    config = ort.SessionOptions()
    config.intra_op_num_threads = 2
    config.inter_op_num_threads = 1
    return (tracker, ort.InferenceSession(str(model), sess_options=config,
            providers=["CPUExecutionProvider"]), read(aligner / "vocab.json"))


def audit_portrait(p, args, corpus, reused, models, deadline):
    p4, p3 = args.packs / p, args.v3 / p
    manifest_path = p4 / "manifest.json"
    wait_for(manifest_path, deadline)
    m, old = map(read, (manifest_path, p3 / "manifest.json"))
    fail((m["version"], m["portraitId"], m["width"], m["height"]) == (4, p, 720, 1280),
         f"{p}: build is not v4/720p")
    fail(m["actor"] == old["actor"] and m.get("voiceProfile") == old.get("voiceProfile"),
         f"{p}: changed portrait actor or voice profile")
    fail(m["assets"] == old["assets"] and len(m["assets"]) == 6, f"{p}: state changed")
    old_phrases = old["phrases"]
    fail(m["phrases"][:23] == old_phrases and len(old_phrases) == 23,
         f"{p}: prior phrases changed")
    new = m["phrases"][23:]
    fail(len(new) == 30 and {q["id"] for q in new} == set(corpus),
         f"{p}: missing, duplicate or wrong-persona additions")
    entries = [*m["assets"].values(), *m["phrases"]]
    fail(len({q["file"] for q in entries}) == 59, f"{p}: duplicate filenames")
    ebytes = manifest_path.stat().st_size
    total = ebytes + sum(q["bytes"] for q in entries)
    startup = ebytes + sum(q["bytes"] for q in entries if q.get("tier") != "background")
    fail(startup <= STARTUP_LIMIT, f"{p}: priority size {startup} exceeds 12 MB")
    if total > STARTUP_LIMIT:
        fail(startup < total, f"{p}: large pack has no background clips")
    # Fixed independent sample, deterministic before observing audio or landmarks.
    # Cover all target letters and mix early, middle, and late source ranks when possible.
    covered = [q for q in new if set("мпбуо") <= set(q["text"].lower())]
    sample_ids = {covered[i]["id"] for i in (0, len(covered) // 2, len(covered) - 1)} if covered else set()
    rows = []
    for i, q in enumerate(entries):
        name = q["file"]
        fail(bool(re.fullmatch(r"[-a-z0-9]+\.mp4", name)), f"{p}: unsafe filename")
        clip = p4 / name
        fail(clip.stat().st_size == q["bytes"] and base.sha(clip) == q["sha256"],
             f"{p}/{name}: file/manifest mismatch")
        if i < 29:
            pre = reused.get((p, name, q["sha256"]))
            fail(pre is not None and pre["voiced"] == q["voiced"] and
                 pre["text"] == q.get("text", ""), f"{p}/{name}: missing exact v3 audit proof")
            continue
        supplied = corpus[q["id"]]
        fail(q["text"] == supplied["text"] and q.get("voiced") is True,
             f"{p}/{name}: differs from source text or voiced flag")
        x, diag = technical(clip)
        row = dict(diag, portraitId=p, id=q["id"], text=q["text"], file=name,
                   sha256=q["sha256"], bytes=q["bytes"], voiced=True, tier=q.get("tier", "startup"))
        row.update(transportStartSkewMs=base.r(row["audioStartMs"] - row["videoStartMs"]),
                   audioEndMinusVideoEndMs=base.r(row["audioEndMs"] - row["videoEndMs"]))
        speech_end = row["speechEndMs"]
        row["quietBeforeVideoEndMs"] = base.r(row["videoEndMs"] - speech_end) if speech_end is not None else None
        row["energyTailFlag"] = (speech_end is None or min(row["videoEndMs"], row["audioEndMs"]) - speech_end < 40)
        fail(abs(row["transportStartSkewMs"]) <= 40 and abs(row["audioEndMinusVideoEndMs"]) <= 40,
             f"{p}/{name}: endpoint A/V skew exceeds 40 ms")
        fail(row["maxDecodedAudioDiscontinuitySamples"] == 0 and row["maxVideoGridErrorMs"] == 0,
             f"{p}/{name}: noncontiguous decoded timeline")
        fail(not row["energyTailFlag"] and row["minFrameRgbMean"] >= 16,
             f"{p}/{name}: decoded tail or black-frame flag")
        fail(row["frames"] * 40 == q["durationMs"], f"{p}/{name}: manifest duration mismatch")
        if models and q["id"] in sample_ids:
            sample_geometry(clip, x, row, models)
            row["articulationSample"] = True
        rows.append(row)
    return rows, {
        "manifestSha256": base.sha(manifest_path), "priorityBytes": startup, "totalBytes": total,
        "backgroundBytes": total - startup, "backgroundClips": sum(q.get("tier") == "background" for q in new),
        "reusedV3Assets": 29, "newClips": len(new), "articulationSampleIds": sorted(sample_ids) if models else [],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("packs", "v3", "corpus", "v3-audit", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--aligner", type=Path)
    parser.add_argument("--landmarker", type=Path)
    parser.add_argument("--wait-seconds", type=float, default=0,
                        help="Wait for atomically published per-portrait manifests")
    parser.add_argument("--portrait", choices=base.PORTRAITS, action="append",
                        help="Optional isolated subset; default verifies all six")
    args = parser.parse_args()
    base.cv2.setNumThreads(1)
    corpus = index_corpus(args.corpus)
    reused = {(r["portraitId"], r["file"], r["sha256"]): r for r in read(args.v3_audit)["clips"]}
    fail(len(reused) == 174, "Expected exact v3 audit of 174 clips")
    selected = args.portrait or base.PORTRAITS
    fail(len(set(selected)) == len(selected), "Duplicate portrait filter")
    models = open_models(args.landmarker, args.aligner)
    start = time.monotonic()
    report = {
        "corpusCommit": CORPUS_COMMIT, "corpusSha256": CORPUS_SHA256,
        "definitions": {
            "timing": "Decoded stream PTS and cadence, not perceptual alignment.",
            "wordTail": "Quiet PCM margin after an RMS gate; no audible-level truncation flag is not manual validation of every ending.",
            "phoneticProxy": "Independent constrained Ukrainian CTC grapheme emissions plus mouth landmark geometry. ±40 ms is a search radius around an approximate CTC anchor, not a measured maximum lip-sync error. A narrower mouth alone does not establish rounding.",
        },
        "articulationModels": {"landmarkerSha256": base.LANDMARK_HASH, "ctcSha256": base.HASH,
                               "ctcRevision": base.REVISION} if models else None,
        "portraits": {}, "clips": [],
    }
    try:
        # Process each portrait as it is ready without blocking later-ready pairs.
        pending = list(selected)
        deadline = start + args.wait_seconds
        while pending:
            ready = [p for p in pending if (args.packs / p / "manifest.json").is_file()]
            if not ready:
                if time.monotonic() >= deadline:
                    raise FileNotFoundError(f"Missing ready manifests: {', '.join(pending)}")
                time.sleep(2)
                continue
            for p in ready:
                clips, package = audit_portrait(p, args, corpus[p], reused, models, deadline)
                report["portraits"][p] = package
                report["clips"].extend(clips)
                pending.remove(p)
                report["summary"] = base.summary(report["clips"])
                report["baselineProofRowsUsed"] = 29 * len(report["portraits"])
                report["elapsedSeconds"] = base.r(time.monotonic() - start)
                args.out.parent.mkdir(parents=True, exist_ok=True)
                scratch = args.out.with_suffix(".tmp")
                scratch.write_bytes((json.dumps(report, ensure_ascii=False, indent=2) + "\n").encode())
                scratch.replace(args.out)
                print(p, json.dumps(package), flush=True)
        fail(len(report["clips"]) == 30 * len(selected), "Wrong new decoded count")
        print("FINAL", json.dumps(report["summary"], ensure_ascii=False), flush=True)
    finally:
        if models:
            models[0][0].close()


if __name__ == "__main__":
    main()
