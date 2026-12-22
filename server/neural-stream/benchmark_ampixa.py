"""Local renderer benchmark; no signaling, RTP, upload or phone performance claims."""
from __future__ import annotations
import argparse
from hashlib import sha256
import json
import platform
from pathlib import Path
import statistics
import time

from media_pipeline import AUDIO_RATE, FPS, Piper, validate_frame
from ampixa_adapter import create
from roster import CHARACTERS

CORPUS = (
    ("mira", "Привіт! Як ти сьогодні?"),
    ("mark", "Завтра в тебе співбесіда. Як ти почуваєшся?"),
    ("mira", "Мені подобається ідея спекти лимонний пиріг. Зробімо це разом на вихідних."),
    ("mark", "Мені шкода, що день видався складним. Можемо просто трохи посидіти разом, якщо хочеш."),
)


def run():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path)
    p.add_argument("--repeats", type=int, default=3, choices=range(1, 6))
    args = p.parse_args()
    clock = time.perf_counter
    setup = clock()
    piper = Piper()
    adapter = create()
    adapter.torch.cuda.reset_peak_memory_stats()
    adapter.warm()
    piper.warm()
    warm = clock()
    rows = []
    for rep in range(args.repeats):
        for actor, text in CORPUS:
            if actor not in CHARACTERS:
                continue
            t0 = clock()
            pcm = piper.synthesize(text, actor)
            t1 = clock()
            shape = adapter.idle_frame(actor).shape
            ready = []
            pixels = []
            for frame in adapter.render(pcm, AUDIO_RATE, actor, FPS):
                frame = validate_frame(frame)
                if frame.shape != shape:
                    raise RuntimeError("Neural video dimensions changed")
                pixels.append(sha256(frame).digest())
                ready.append(clock())
            if not ready or len(set(pixels)) < 2:
                raise RuntimeError("Did not observe generated motion")
            count = len(ready)
            expected = (len(pcm)*FPS + AUDIO_RATE-1)//AUDIO_RATE
            if count != expected:
                raise RuntimeError("A/V frame count mismatch")
            after = (count - 1) / max(1e-6, ready[-1] - ready[0])
            lag = max(max(0., t - ready[0] - i / FPS) for i, t in enumerate(ready))
            row = dict(actor=actor, repetition=rep+1, audioMs=round(len(pcm)*1000/AUDIO_RATE),
                frames=count, size=[shape[1],shape[0]], piperMs=round((t1-t0)*1000,1),
                synthesisToFirstFrameMs=round((ready[0]-t0)*1000,1), sustainedFps=round(after,2),
                maxLateAgainst25FpsMs=round(lag*1000,1), changedFrames=len(set(pixels)), **adapter.first_diagnostics)
            print(json.dumps(row), flush=True)
            rows.append(row)
    report = dict(gpu=adapter.device, os=platform.platform(), model="Ampixa TalkingHead",
        torch=adapter.torch.__version__, tensorrt=adapter.tensorrt_version, startupSeconds=round(warm-setup,2),
        torchPeakReservedMiB=round(adapter.torch.cuda.max_memory_reserved()/1048576),
        firstFrameMsMedian=round(statistics.median(r["synthesisToFirstFrameMs"] for r in rows),1),
        firstFrameWithin600=sum(r["synthesisToFirstFrameMs"] <= 600 for r in rows),
        sustainedAtLeast25=sum(r["sustainedFps"] >= 25 for r in rows),
        runs=rows, scope="Piper PCM + neural RGB; no WebRTC, phone, or WAN")
    serialized = json.dumps(report, indent=2) + "\n"
    if args.out:
        args.out.write_text(serialized, encoding="utf-8")
    print(serialized, flush=True)


if __name__ == "__main__":
    run()
