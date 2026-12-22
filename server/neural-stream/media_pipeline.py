"""Shared Ukrainian Piper model and a bounded video adapter for the release roster."""
from __future__ import annotations

import importlib
import json
import os
import re
import threading
import time
import unicodedata
from collections import deque
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw
from roster import CHARACTERS

HERE = Path(__file__).resolve().parent
FPS = 25
AUDIO_RATE = 48000
MAX_SECONDS = 35
VOWELS = re.compile(r"[а-яіїєґ]", re.I)
DIGITS = ("нуль", "один", "два", "три", "чотири", "п’ять", "шість", "сім", "вісім", "дев’ять")


class Piper:
    def __init__(self) -> None:
        import onnxruntime as ort

        ort.disable_telemetry_events()

        voice_dir = HERE.parents[1] / "public" / "voice"
        stem = "uk_UA-ukrainian_tts-medium"
        model = Path(os.environ.get("NEURAL_PIPER_MODEL", voice_dir / f"{stem}-q8.onnx"))
        config = Path(os.environ.get("NEURAL_PIPER_CONFIG", voice_dir / f"{stem}.onnx.json"))
        self.config = json.loads(config.read_text(encoding="utf-8"))
        if self.config["phoneme_type"] != "text" or self.config["audio"]["sample_rate"] != 22050:
            raise ValueError("Expected the bundled Ukrainian Piper text model at 22.05 kHz")
        if self.config["speaker_id_map"] != {"lada": 0, "mykyta": 1, "tetiana": 2}:
            raise ValueError("Expected Lada and Mykyta in the bundled Piper configuration")
        options = ort.SessionOptions()
        options.intra_op_num_threads = min(max(int(os.environ.get("NEURAL_PIPER_THREADS", "4")), 1), 8)
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(model), sess_options=options, providers=["CPUExecutionProvider"])

    def warm(self) -> None:
        for character in CHARACTERS:
            self.synthesize("Привіт!", character)

    def synthesize(self, text: str, character: str) -> np.ndarray:
        if character not in CHARACTERS:
            raise ValueError("Companion is disabled in this release")
        # Preserve commas, stops and apostrophes; speak digits individually rather than lose them.
        cleaned = re.sub(r"https?://\S+|www\.\S+", "посилання", text.lower(), flags=re.I)
        cleaned = re.sub(r"[0-9]+", lambda m: " " + " ".join(DIGITS[int(x)] for x in m[0]) + " ", cleaned)
        cleaned = re.sub(r"[’‘ʼ`]", "'", cleaned)
        parts = re.findall(r"[^.!?]+[.!?]*", cleaned)
        pmap = self.config["phoneme_id_map"]
        inference = self.config["inference"]
        waves = []
        sample_rate = self.config["audio"]["sample_rate"]
        accumulated = 0
        for part in parts[:12]:
            ids = [*pmap["^"], *pmap["_"]]
            letters = 0
            for symbol in unicodedata.normalize("NFD", part.strip()):
                if symbol not in pmap or symbol in "_^$":
                    continue
                ids.extend(pmap[symbol])
                ids.extend(pmap["_"])
                letters += int(symbol.isalpha())
            if not letters:
                continue
            ids.extend(pmap["$"])
            audio = self.session.run(
                None,
                {
                    "input": np.asarray([ids], np.int64),
                    "input_lengths": np.asarray([len(ids)], np.int64),
                    "scales": np.asarray([inference[key] for key in ("noise_scale", "length_scale", "noise_w")], np.float32),
                    "sid": np.asarray([0 if character == "mira" else 1], np.int64),
                },
            )[0].reshape(-1)
            if not 0 < audio.size <= sample_rate * MAX_SECONDS or not np.isfinite(audio).all():
                raise ValueError("Invalid Piper audio")
            if waves:
                waves.append(np.zeros(round(sample_rate * .18), dtype=np.float32))
                accumulated += waves[-1].size
            waves.append(audio)
            accumulated += audio.size
            if accumulated > sample_rate * MAX_SECONDS:
                raise ValueError("Piper audio too long")
        if not waves:
            raise ValueError("No compatible Ukrainian speech")
        amplitude = np.concatenate(waves)
        audible = np.flatnonzero(np.abs(amplitude) >= .02)
        if audible.size:
            amplitude = amplitude[max(0, int(audible[0]) - round(.025 * sample_rate)) :]
        # Deterministic interpolation from 22.05 kHz to the 48 kHz mono Opus clock.
        positions = np.arange(round(amplitude.size * AUDIO_RATE / sample_rate)) * sample_rate / AUDIO_RATE
        resampled = np.interp(positions, np.arange(amplitude.size), amplitude)
        normalized = resampled * (28400 / max(float(np.max(np.abs(resampled))), .04))
        return np.round(normalized).clip(-32768, 32767).astype(np.int16)


class StubAdapter:
    """Owned test clip with a PCM-driven mouth. Never advertised as a neural face."""

    def __init__(self):
        with av.open(str(HERE / "stub-avatar.mp4")) as video:
            self.clip = tuple(f.to_ndarray(format="rgb24") for f in video.decode(video=0))
        if not self.clip or len(self.clip) > 48:
            raise ValueError("Invalid stub fixture")

    def idle_frame(self, character):
        return self.clip[0]

    def render(self, pcm, sample_rate, character, fps):
        hop = sample_rate // fps
        for i, start in enumerate(range(0, len(pcm), hop)):
            signal = pcm[start : start + hop].astype(np.float32)
            gain = np.sqrt(np.mean(signal * signal)) / 32768 if signal.size else 0
            opening = min(19, max(2, round(gain * 95)))
            img = Image.fromarray(self.clip[i % len(self.clip)])
            draw = ImageDraw.Draw(img)
            draw.rectangle((0, 0, 27, 27), fill=(22, 246, 194))
            draw.rectangle((115, 214, 172, 238), fill=(207, 151, 129))
            draw.ellipse((118, 226 - opening // 2, 170, 226 + opening // 2), fill=(80, 43, 53))
            if opening > 8:
                draw.rounded_rectangle((131, 224, 158, 226), radius=1, fill=(248, 224, 213))
            yield np.asarray(img)


def load_adapter():
    reference = os.environ.get("NEURAL_ADAPTER", "")
    if not reference:
        return StubAdapter(), "stub"
    module, separator, factory = reference.partition(":")
    if not separator or not module or not factory:
        raise ValueError("NEURAL_ADAPTER must be a locally installed module:factory")
    adapter = getattr(importlib.import_module(module), factory)()
    if not callable(getattr(adapter, "render", None)) or not callable(getattr(adapter, "idle_frame", None)):
        raise TypeError("Adapter needs idle_frame(character) and render(pcm, sample_rate, character, fps)")
    if callable(getattr(adapter, "warm", None)):
        adapter.warm()
    return adapter, "neural"


def validate_frame(frame) -> np.ndarray:
    if (
        not isinstance(frame, np.ndarray)
        or frame.ndim != 3
        or frame.shape[2] != 3
        or frame.dtype != np.uint8
        or not 16 <= frame.shape[0] <= 1280
        or not 16 <= frame.shape[1] <= 1280
        or frame.shape[0] % 2
        or frame.shape[1] % 2
    ):
        raise ValueError("Expected even-sized HWC RGB uint8 frame, at most 1280×1280")
    return np.array(frame, dtype=np.uint8, order="C", copy=True)


class SpeechJob:
    """Renderer thread with ≤12 queued video frames, never one copy per WebRTC packet."""

    def __init__(self, uid, loop, piper, adapter, character, mode, text, frame_shape):
        self.uid, self.loop, self.piper, self.adapter = uid, loop, piper, adapter
        self.character, self.mode, self.text = character, mode, text
        self.frame_shape = frame_shape
        self.ready = loop.create_future()
        self.cancel = threading.Event()
        self.done = threading.Event()
        self.condition = threading.Condition()
        self.frames: deque[tuple[int, np.ndarray]] = deque()
        self.last_frame = None
        self.audio = None
        self.started = self.play_at = self.first_frame_ms = None
        self.emitted_ms = None
        self.failed = False

    def start(self):
        threading.Thread(target=self._run, daemon=True, name="neural-speech").start()

    def _notify(self, ready):
        if not self.ready.done():
            self.ready.set_result(ready)

    def _run(self):
        try:
            self.started = time.monotonic()
            self.audio = self.piper.synthesize(self.text, self.character)
            self.text = None
            if self.cancel.is_set():
                return
            frames = iter(self.adapter.render(self.audio, AUDIO_RATE, self.character, FPS))
            first = validate_frame(next(frames))
            if first.shape != self.frame_shape:
                raise ValueError("Adapter idle frame and speech frame dimensions differ")
            self.first_frame_ms = round((time.monotonic() - self.started) * 1000)
            with self.condition:
                self.frames.append((0, first))
            self.loop.call_soon_threadsafe(self._notify, True)
            max_frames = (len(self.audio) * FPS + AUDIO_RATE - 1) // AUDIO_RATE
            for index in range(1, max_frames):
                with self.condition:
                    while len(self.frames) >= 12 and not self.cancel.is_set():
                        self.condition.wait(timeout=.1)
                    if self.cancel.is_set():
                        break
                try:
                    frame = validate_frame(next(frames))
                except StopIteration:
                    # Preserve the last frame for a sub-frame tail. Larger underruns are explicit.
                    if index < max_frames - 1:
                        raise ValueError("Adapter ended before the Piper audio")
                    break
                if frame.shape != first.shape:
                    raise ValueError("Adapter frame dimensions changed during speech")
                with self.condition:
                    self.frames.append((index, frame))
        except Exception:
            self.failed = True
            if not self.loop.is_closed():
                self.loop.call_soon_threadsafe(self._notify, False)
        finally:
            self.text = None
            self.done.set()

    @property
    def duration(self):
        return 0 if self.audio is None else len(self.audio) / AUDIO_RATE

    def stop(self):
        self.cancel.set()
        with self.condition:
            self.condition.notify_all()

    def frame(self, index):
        with self.condition:
            while self.frames and self.frames[0][0] <= index:
                self.last_frame = self.frames.popleft()[1]
            self.condition.notify_all()
            return self.last_frame
