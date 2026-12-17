"""Experimental audio.cpp / Ampixa GGUF worker. stdout is strictly RGB24.

Run from the Python HLS host worker. The official CLI produces a complete
render before the host receives frames, so this is not incremental inference.
The only voice input is the same local mono PCM WAV scheduled by the call.
"""
from __future__ import annotations

import argparse
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import wave

from portrait_framing import REFERENCE_HEIGHT, REFERENCE_WIDTH, cover_filter, portrait_filter

MODEL_FPS = 25
MAX_SECONDS = 20
RGB = re.compile(r"RGB output:\s*([0-9]+)x([0-9]+),\s*25 fps")
EMOTIONS = ("neutral", "happy", "sad", "surprise", "angry", "disgust", "fear", "contempt")


def exe(name: str) -> str:
    if path := shutil.which(name):
        return path
    raise ValueError(f"executable not found: {name}")


def run() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cli", default=os.environ.get("AUDIOCPP_CLI", "audiocpp_cli"))
    p.add_argument("--ffmpeg", default=os.environ.get("NEURAL_FFMPEG", "ffmpeg"))
    p.add_argument("--ffprobe", default=os.environ.get("NEURAL_FFPROBE", "ffprobe"))
    p.add_argument("--model", default=os.environ.get("AUDIOCPP_MODEL"), type=Path)
    p.add_argument("--threads", type=int, default=min(6, os.cpu_count() or 1))
    p.add_argument("--timeout", type=int, default=240, help="CPU budget per utterance; set smaller for CUDA")
    p.add_argument("--portrait", required=True, type=Path)
    p.add_argument("--audio", required=True, type=Path)
    p.add_argument("--width", required=True, type=int)
    p.add_argument("--height", required=True, type=int)
    p.add_argument("--fps", required=True, type=int)
    p.add_argument("--device", required=True, choices=["cpu", "cuda"])
    p.add_argument("--mode", required=True, choices=["idle", "speech"])
    p.add_argument("--emotion", choices=EMOTIONS, default="neutral")
    p.add_argument("--review-gesture", help="local offline review only: explicit audio.cpp gesture JSON")
    args = p.parse_args()
    if not (128 <= args.width <= 1024 and 128 <= args.height <= 1536 and
            12 <= args.fps <= 30 and 1 <= args.threads <= 16 and 5 <= args.timeout <= 1200):
        raise ValueError("invalid render dimensions, FPS, thread count or time limit")
    if args.model is None or not args.model.is_file() or args.model.suffix.lower() != ".gguf":
        raise ValueError("pass a local Ampixa TalkingHead audio.cpp GGUF with --model or AUDIOCPP_MODEL")
    if not args.portrait.is_file() or args.portrait.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise ValueError("a local JPG, PNG or WebP portrait is required")
    with args.model.open("rb") as f:
        if f.read(4) != b"GGUF":
            raise ValueError("invalid GGUF header")
    with wave.open(str(args.audio), "rb") as handle:
        if handle.getnchannels() != 1 or handle.getsampwidth() != 2 or handle.getframerate() not in {16000,22050,24000,44100,48000}:
            raise ValueError("mono PCM16 WAV required")
        dur = handle.getnframes() / handle.getframerate()
    if not .25 <= dur <= MAX_SECONDS:
        raise ValueError(f"WAV must be 0.25–{MAX_SECONDS} s")
    cli, ffmpeg = exe(args.cli), exe(args.ffmpeg)
    target_frames = math.ceil(dur * args.fps)
    with tempfile.TemporaryDirectory(prefix="tykho-audiocpp-") as dirname:
        folder = Path(dirname)
        audio = folder / "speech.wav"
        face = folder / "portrait.jpg"
        frames = folder / "rgb"
        frames.mkdir()
        common = [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y"]
        # Give the model the exact composition we mean to display. Paste-back
        # composites animated facial pixels into this real 9:16 reference.
        # Never stretch a face or manufacture letterbox pixels around it.
        framing = portrait_filter(args.portrait, args.ffprobe)
        subprocess.run(common + ["-i", str(args.portrait.resolve()), "-frames:v", "1",
            "-vf", framing, "-q:v", "2", str(face)], check=True, stdout=subprocess.DEVNULL, timeout=30)
        subprocess.run(common + ["-i", str(args.audio.resolve()), "-vn", "-ar", "16000", "-ac", "1",
            "-c:a", "pcm_s16le", str(audio)], check=True, stdout=subprocess.DEVNULL, timeout=30)
        options = {
            "reference_image_file": str(face),
            "emotion": args.emotion if args.mode == "speech" else "neutral",
            "head_motion": "0.68" if args.mode == "speech" else "0.28",
            "drive_eyes": "true", "paste_back": "true", "conditioning": "source",
        }
        if args.mode == "speech" and dur > 1.5:
            options["gestures"] = args.review_gesture if args.review_gesture else "auto"
        cmd = [cli, "--family", "talkinghead", "--task", "gen", "--backend", args.device,
            "--threads", str(args.threads), "--model", str(args.model.resolve()),
            "--audio", str(audio), "--out-dir", str(frames), "--log"]
        for key, value in options.items():
            cmd += ["--request-option", key + "=" + value]
        log = folder / "renderer.log"
        with log.open("wb") as stream:
            result = subprocess.run(cmd, stdout=stream, stderr=subprocess.STDOUT, timeout=args.timeout)
        logs = log.read_text(encoding="utf-8", errors="replace")
        found = RGB.findall(logs)
        if result.returncode or not found:
            raise RuntimeError("model did not produce RGB24: " + logs[-2400:])
        w, h = map(int, found[-1])
        files = sorted(frames.glob("talkinghead_video_*.rgb"))
        if (not 2 <= w <= REFERENCE_WIDTH or not 2 <= h <= REFERENCE_HEIGHT or
                w * REFERENCE_HEIGHT != h * REFERENCE_WIDTH or not files or
                abs(len(files) - dur * MODEL_FPS) > 2 or
                any(f.name != f"talkinghead_video_{i:06d}.rgb" or f.stat().st_size != w*h*3
                    for i,f in enumerate(files))):
            raise RuntimeError("model frame sequence is incomplete or cannot be synchronized to audio")
        # A tiny hold covers 25-fps rounding only; output trim guarantees exact
        # server frame contract. Portrait cover-crop avoids black matte edges.
        vf = (f"fps={args.fps}," + cover_filter(args.width, args.height) +
              ",tpad=stop_mode=clone:stop_duration=0.15")
        mux = [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-f", "image2",
            "-c:v", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{w}x{h}",
            "-framerate", str(MODEL_FPS), "-i", str(frames / "talkinghead_video_%06d.rgb"),
            "-vf", vf, "-frames:v", str(target_frames), "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]
        subprocess.run(mux, check=True, timeout=60, stdout=sys.stdout.buffer)


if __name__ == "__main__":
    try:
        run()
    except (OSError, EOFError, ValueError, RuntimeError, subprocess.SubprocessError, wave.Error) as err:
        print(f"audio.cpp worker: {err}", file=sys.stderr)
        raise SystemExit(2)
