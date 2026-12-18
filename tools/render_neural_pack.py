#!/usr/bin/env python3
"""Offline neural state/phrase packs: the pinned live Ampixa/TensorRT and Ukrainian Piper stack.

From the repository root, use the Python installed by server/neural-stream/install-neural.bat:
    server/neural-stream/.local/python/python.exe -X utf8 tools/render_neural_pack.py --portrait-pack /path/to/verified/portraits
For an isolated checkout specify --models /path/to/the/installed/server/neural-stream/models.
The only visual input is the authorized, SHA-checked v2 still portrait for each identity.
"""
from __future__ import annotations

import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import math
import os
import struct
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "server" / "neural-stream"
FPS, RATE, WIDTH, HEIGHT = 25, 48000, 360, 640
SAMPLES_PER_FRAME = RATE // FPS
MAX_PACK_BYTES = 8 * 1024 * 1024
PORTRAITS = tuple((f"mira-{i}", f"marko-{i}") for i in range(1, 4))
STATES = {
    # seconds, decoder emotion, yaw/pitch/roll in degrees, repetitions of the soft nod/tilt
    "listen": (3.84, "neutral", 1.4, 1.9, 0.6, 1),
    "think": (2.24, "neutral", -5.0, -2.7, -2.0, 1),
    "smile": (2.04, "happy", 1.2, 1.6, 1.8, 1),
    "empathy": (2.24, "sad", -1.6, 2.4, -2.3, 1),
    "greet": (1.80, "happy", 2.1, 3.8, 1.1, 2),
    "farewell": (1.96, "neutral", -2.8, 2.5, 1.9, 1),
}
# Stable IDs and identical utterances across both voices. Tags help the caller use a
# safe shortlist rather than treating a vaguely similar string as an exact quote.
PHRASES = (
    ("hello", "Привіт!", ("greet", "вітання", "привіт"), "happy"),
    ("hi", "Вітаю!", ("greet", "вітання", "вітаю"), "happy"),
    ("aha", "Ага.", ("ack", "підтвердження", "ага", "угу"), "neutral"),
    ("yes", "Так.", ("agree", "згода", "так"), "neutral"),
    ("no", "Ні.", ("disagree", "незгода", "ні"), "neutral"),
    ("understand", "Розумію.", ("ack", "empathy", "розуміння", "розумію"), "neutral"),
    ("listening", "Я слухаю.", ("ack", "увага", "слухаю"), "neutral"),
    ("how-are-you", "Як ти?", ("question", "самопочуття", "як", "почуваєшся"), "neutral"),
    ("how-day", "Як минув день?", ("question", "день", "минув"), "neutral"),
    ("thank-you", "Дякую.", ("ack", "подяка", "дякую", "спасибі"), "happy"),
    ("please", "Будь ласка.", ("ack", "ввічливість", "будь", "ласка"), "neutral"),
    ("okay", "Гаразд.", ("agree", "згода", "гаразд", "окей", "добре"), "neutral"),
    ("of-course", "Звісно.", ("agree", "згода", "звісно", "авжеж"), "neutral"),
    ("good", "Добре.", ("agree", "згода", "добре"), "neutral"),
    ("great", "Чудово!", ("positive", "радість", "чудово", "супер", "клас"), "happy"),
    ("sorry", "Мені шкода.", ("empathy", "співчуття", "шкода"), "sad"),
    ("hard-day", "Це був важкий день.", ("empathy", "співчуття", "важкий", "день"), "sad"),
    ("together", "Можемо поговорити.", ("empathy", "увага", "поговорити"), "neutral"),
    ("see-you", "До зустрічі!", ("farewell", "прощання", "зустрічі", "побачення"), "happy"),
    ("bye", "Бувай!", ("farewell", "прощання", "бувай", "па"), "happy"),
    ("good-night", "На добраніч.", ("farewell", "night", "ніч", "добраніч"), "neutral"),
    ("intro-day", {"mira": "Привіт! Як до тебе звертатися?", "mark": "Привіт! Я Марко, а тебе як звати?"},
     ("greet", "question", "вітання", "знайомство", "імʼя"), "happy"),
    ("intro-night", {"mira": "Не спиться? Як до тебе звертатися?", "mark": "Не спиться? Я Марко, а тебе як звати?"},
     ("greet", "night", "question", "ніч", "знайомство", "імʼя"), "neutral"),
)


def profile(emotion, yaw, pitch, roll, cycles):
    return {"emotion": emotion, "yaw": yaw, "pitch": pitch, "roll": roll, "cycles": cycles}


def fmp4_atoms(data):
    pos, kinds = 0, []
    while pos < len(data):
        if len(data) - pos < 8:
            raise ValueError("truncated MP4 atom header")
        size, kind = struct.unpack_from(">I4s", data, pos)
        header = 8
        if size == 1:
            if len(data) - pos < 16:
                raise ValueError("truncated long MP4 atom header")
            size = struct.unpack_from(">Q", data, pos + 8)[0]
            header = 16
        if size == 0:
            size = len(data) - pos
        if size < header or pos + size > len(data):
            raise ValueError("invalid MP4 atom size")
        kinds.append(kind)
        pos += size
    return kinds


def normalized_sizes(path):
    data = path.read_bytes()
    atoms = fmp4_atoms(data)
    if atoms[:2] != [b"ftyp", b"moov"] or b"moof" not in atoms or b"mdat" not in atoms:
        raise ValueError(f"{path.name}: not self-contained fragmented MP4")
    return len(data), hashlib.sha256(data).hexdigest()


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def edge_gain(i, n, *, lead, tail):
    # Matching source endpoints and smooth crossfades suppress a pose jump both
    # at cyclic wrap and when switching to another clip from the same portrait.
    x = min(1.0, i / lead, (n - 1 - i) / tail)
    return 0.5 - 0.5 * math.cos(math.pi * x)


def encode(path, rgb_frames, pcm, reference, n, voiced, cv2, av):
    tmp = path.with_suffix(".tmp")
    mux = av.open(str(tmp), "w", format="mp4", options={
        "movflags": "+empty_moov+default_base_moof+frag_keyframe",
        "frag_duration": "1000000",
    })
    with mux:
        v = mux.add_stream("libx264", rate=FPS, options={
            "preset": "veryfast", "crf": "23", "tune": "fastdecode",
            "profile": "baseline", "level": "3.0", "keyint_min": "25",
            "sc_threshold": "0",
        })
        cv = v.codec_context
        cv.width, cv.height, cv.pix_fmt = WIDTH, HEIGHT, "yuv420p"
        cv.gop_size, cv.max_b_frames, cv.thread_count = FPS, 0, 2
        if voiced:
            a = mux.add_stream("aac", rate=RATE)
            a.codec_context.layout = "mono"
            a.codec_context.bit_rate = 64000

        cursor = 0
        count = 0
        for i, rgb in enumerate(rgb_frames):
            if rgb.shape != (HEIGHT, WIDTH, 3) or i >= n:
                raise ValueError(f"unexpected renderer frame {i}: {rgb.shape}")
            gain = edge_gain(i, n, lead=3 if voiced else 8, tail=4 if voiced else 8)
            rgb = cv2.addWeighted(rgb, gain, reference, 1.0 - gain, 0) if gain < 1 else rgb
            vf = av.VideoFrame.from_ndarray(rgb, format="rgb24")
            vf.pts, vf.time_base = i, Fraction(1, FPS)
            mux.mux(v.encode(vf))
            if voiced:
                while cursor < min(len(pcm), (i + 1) * SAMPLES_PER_FRAME):
                    end = min(len(pcm), cursor + 1024)
                    # Pad only if the final packet is short; indexed samples are unchanged.
                    af = av.AudioFrame.from_ndarray(pcm[None, cursor:end].copy(), format="s16", layout="mono")
                    af.sample_rate, af.pts, af.time_base = RATE, cursor, Fraction(1, RATE)
                    # AAC encoder priming precedes the zero timestamp, contains
                    # only padding, and must not shift video timestamps in fMP4.
                    for packet in a.encode(af):
                        if packet.pts >= 0:
                            mux.mux(packet)
                    cursor = end
            count += 1
        if count != n or (voiced and cursor != len(pcm)):
            raise ValueError(f"{path.name}: render truncated ({count}/{n})")
        mux.mux(v.encode(None))
        if voiced:
            mux.mux([packet for packet in a.encode(None) if packet.pts >= 0])
    tmp.replace(path)


def audit_clip(path, pcm, voiced, reference, n, cv2, av, np):
    from scipy.signal import correlate, correlation_lags

    size, sha = normalized_sizes(path)
    first, last, mid = None, None, None
    count, min_frame_luma = 0, 255.0
    with av.open(str(path)) as mux:
        v = mux.streams.video[0]
        if (v.codec_context.name, v.codec_context.width, v.codec_context.height, v.average_rate) != ("h264", WIDTH, HEIGHT, FPS):
            raise ValueError(f"{path.name}: expected H.264 in {WIDTH}×{HEIGHT} at {FPS} FPS")
        if len(mux.streams.audio) != int(voiced):
            raise ValueError(f"{path.name}: unexpected audio stream count")
        for frame in mux.decode(video=0):
            if abs(float(frame.pts * frame.time_base) - count / FPS) > .001:
                raise ValueError(f"{path.name}: shifted video timestamp at frame {count}")
            rgb = frame.to_ndarray(format="rgb24")
            sample = cv2.resize(rgb, (90, 160), interpolation=cv2.INTER_AREA).astype(np.int16)
            luma = float(sample.mean())
            min_frame_luma = min(min_frame_luma, luma)
            if first is None:
                first = sample
            if count == n // 2:
                mid = sample
            last = sample
            count += 1
    if count != n or min_frame_luma < 20.0:
        raise ValueError(f"{path.name}: truncated output or black frame ({count}, {min_frame_luma:.1f})")
    exact_ref = cv2.resize(reference, (90, 160), interpolation=cv2.INTER_AREA).astype(np.int16)
    seam = round(float(np.abs(first - last).mean()), 3)
    reference_edge = round(max(float(np.abs(exact_ref - first).mean()), float(np.abs(exact_ref - last).mean())), 3)
    if seam > 3 or reference_edge > 6:
        raise ValueError(f"{path.name}: discontinuous endpoints (seam {seam}, reference {reference_edge})")
    output = {"file": path.name, "bytes": size, "sha256": sha,
              "durationMs": n * 1000 // FPS, "voiced": voiced}
    qa = {"frames": count, "seamRgbMAE": seam, "edgeToReferenceRgbMAE": reference_edge,
          "minFrameLuma": round(min_frame_luma, 2)}
    if voiced:
        with av.open(str(path)) as mux:
            a = mux.streams.audio[0]
            if (a.codec_context.name, a.codec_context.sample_rate, a.codec_context.layout.name) != ("aac", RATE, "mono"):
                raise ValueError(f"{path.name}: wrong AAC audio stream")
            wave = np.concatenate([f.to_ndarray().reshape(-1)[0::4] for f in mux.decode(audio=0)]).astype(np.float32)
            stream_seconds = float(a.duration * a.time_base) if a.duration else len(wave) * 4 / RATE
            video_seconds = n / FPS
            if abs(stream_seconds - video_seconds) > 0.075:
                raise ValueError(f"{path.name}: A/V duration gap {stream_seconds - video_seconds:.3f}s")
        source = pcm[::4].astype(np.float32) / 32768
        cor = correlate(wave, source, mode="full", method="fft")
        lags = correlation_lags(len(wave), len(source))
        allowed = np.flatnonzero(np.abs(lags) <= 0.064 * RATE / 4)
        match = allowed[np.argmax(cor[allowed])]
        score = float(cor[match] / (np.linalg.norm(wave) * np.linalg.norm(source)))
        lag_ms = float(lags[match] * 4 * 1000 / RATE)
        if score < 0.95:
            raise ValueError(f"{path.name}: AAC did not reproduce Piper signal ({score:.3f})")
        qa.update(audioDurationMs=round(stream_seconds * 1000, 2), pcmCorrelation=round(score, 5),
                  pcmLagMs=round(lag_ms, 2))
    return output, qa, mid


def render(p):
    sys.path.insert(0, str(SERVER))
    os.environ["AMPIXA_TH_WEIGHTS"] = str(p.models / "ampixa")
    os.environ["NEURAL_PIPER_MODEL"] = str(p.models / "piper" / "uk_UA-ukrainian_tts-medium-q8.onnx")
    os.environ["NEURAL_PIPER_CONFIG"] = str(p.models / "piper" / "uk_UA-ukrainian_tts-medium.onnx.json")
    os.environ["NEURAL_VIDEO_HEIGHT"] = str(HEIGHT)
    os.environ.pop("NEURAL_TEST_TONE", None)
    import av
    import cv2
    import numpy as np
    from ampixa_adapter import Adapter
    from media_pipeline import Piper

    start = time.perf_counter()
    pkg_report = {
        "format": "fragmented MP4 with H.264/YUV420p and AAC mono (voiced clips only)",
        "width": WIDTH, "height": HEIGHT, "fps": FPS,
        "maxPackBytes": MAX_PACK_BYTES, "packages": [],
        "loopEndpointNote": "Both render endpoints blend to a shared source pose, then independent decoded endpoints are compared.",
    }
    piper = Piper()
    piper.warm()
    pcm_cache = {}
    for actor in ("mira", "mark"):
        for ident, text, _, _ in PHRASES:
            wave = piper.synthesize(text[actor] if isinstance(text, dict) else text, actor)
            if not len(wave) or np.max(np.abs(wave.astype(np.int32))) < 100:
                raise ValueError(f"silent Piper phrase: {actor}/{ident}")
            lead, tail = 4 * SAMPLES_PER_FRAME, 5 * SAMPLES_PER_FRAME
            padded = math.ceil((lead + len(wave) + tail) / SAMPLES_PER_FRAME) * SAMPLES_PER_FRAME
            pcm_cache[(actor, ident)] = np.pad(wave, (lead, padded-lead-len(wave)))

    for mira, marko in PORTRAITS:
        if p.portrait and not any(x in (mira, marko) for x in p.portrait):
            continue
        actor_ids = {"mira": mira, "mark": marko}
        tick = time.perf_counter()
        adapter = Adapter(portrait_pack=p.portrait_pack, portrait_ids=actor_ids, installed_piper_root=p.models / "piper")
        print(f"GPU ready: {adapter.device} (TensorRT {adapter.tensorrt_version}), pair {mira}/{marko}", flush=True)
        pkg_report.update(renderer=adapter.device, tensorrt=adapter.tensorrt_version)
        adapter.warm()
        for actor, ident in actor_ids.items():
            if p.portrait and ident not in p.portrait:
                continue
            tick = time.perf_counter()
            out = p.out / ident
            out.mkdir(parents=True, exist_ok=True)
            result = {"version": 1, "portraitId": ident, "actor": actor, "width": WIDTH, "height": HEIGHT,
                      "assets": {}, "phrases": []}
            evidence = {"portraitId": ident, "actor": actor, "clips": {}}
            reference = adapter.idle_frame(actor)
            midpoints = {}
            for state, (seconds, emotion, yaw, pitch, roll, count) in STATES.items():
                samples = round(seconds * FPS) * SAMPLES_PER_FRAME
                raw = np.zeros(samples, dtype=np.int16)
                n = len(raw) // SAMPLES_PER_FRAME
                dst = out / f"state-{state}.mp4"
                movement = profile(emotion, yaw, pitch, roll, count)
                encode(dst, adapter.render(raw, RATE, actor, FPS, motion_profile=movement), raw, reference, n, False, cv2, av)
                row, qa, mid = audit_clip(dst, raw, False, reference, n, cv2, av, np)
                result["assets"][state] = row
                evidence["clips"][dst.name] = qa
                midpoints[state] = mid
            evidence["minimumStateMidpointRgbMAE"] = round(min(
                float(np.abs(left - right).mean()) for key, left in midpoints.items()
                for other, right in midpoints.items() if key != other
            ), 4)
            if evidence["minimumStateMidpointRgbMAE"] < 0.022:
                raise ValueError(f"{ident}: near-identical state midpoints")
            for phrase, text, tags, emotion in PHRASES:
                raw = pcm_cache[(actor, phrase)]
                n = len(raw) // SAMPLES_PER_FRAME
                dst = out / f"say-{phrase}.mp4"
                movement = profile(emotion, 1.2, 1.5, 0.6, 1)
                encode(dst, adapter.render(raw, RATE, actor, FPS, motion_profile=movement), raw, reference, n, True, cv2, av)
                row, qa, _ = audit_clip(dst, raw, True, reference, n, cv2, av, np)
                result["phrases"].append({**row, "id": phrase, "text": text[actor] if isinstance(text, dict) else text, "tags": list(tags)})
                evidence["clips"][dst.name] = qa
            sum_bytes = sum(x["bytes"] for x in [*result["assets"].values(), *result["phrases"]])
            manifest = out / "manifest.json"
            write_json(manifest, result)
            evidence["bytes"] = sum_bytes + manifest.stat().st_size
            if evidence["bytes"] > MAX_PACK_BYTES:
                raise ValueError(f"{ident}: exceeded {MAX_PACK_BYTES}-byte cache budget")
            evidence["listenLoopSeamRgbMAE"] = evidence["clips"]["state-listen.mp4"]["seamRgbMAE"]
            evidence.update(states=len(STATES), voicedPhrases=len(PHRASES),
                            buildSeconds=round(time.perf_counter() - tick, 2))
            pkg_report["packages"].append(evidence)
            pkg_report["totalBuildSeconds"] = round(time.perf_counter() - start, 2)
            p.report.parent.mkdir(parents=True, exist_ok=True)
            write_json(p.report, pkg_report)
            print(f"{ident}: {evidence['states']} states + {evidence['voicedPhrases']} phrases, "
                  f"{evidence['bytes']} bytes, seam MAE {evidence['listenLoopSeamRgbMAE']}, "
                  f"{evidence['buildSeconds']} s; report {p.report}", flush=True)
        del adapter


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--portrait-pack", type=Path, required=True, help="Local v2 portraits directory with manifest.json")
    parser.add_argument("--models", type=Path, default=SERVER / "models", help="Models from install-neural.bat")
    parser.add_argument("--out", type=Path, default=ROOT / "public/neural-packs/v1")
    parser.add_argument("--report", type=Path, default=ROOT / "status/review/neural-pack/render-audit.json")
    parser.add_argument("--portrait", action="append", choices=[x for pair in PORTRAITS for x in pair],
                        help="Render just selected IDs for calibration or diagnosis (repeatable)")
    p = parser.parse_args()
    render(p)


if __name__ == "__main__":
    main()
