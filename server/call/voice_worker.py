"""Private UTF-8 NDJSON adapter for a resident Piper 1.9.2 voice."""
import base64
import io
from itertools import chain
import unicodedata
import json
import re
import sys
import wave

from piper_tts import PiperVoice, SynthesisConfig

DIGITS = "нуль один два три чотири п'ять шість сім вісім дев'ять".split()


def speak(text, speaker):
    # This voice is trained on normalized letters, not spelled phone numbers.
    text = unicodedata.normalize("NFC", text.lower()).translate(str.maketrans({"’": "'", "ʼ": "'", "—": ",", "–": ",", "…": "."}))
    text = re.sub(r"[0-9]+", lambda m: " ".join(DIGITS[int(d)] for d in m[0]), text)
    chunks = iter(voice.synthesize(text, SynthesisConfig(speaker_id=speaker), include_alignments=True))
    first = next(chunks)
    samples = io.BytesIO()
    alignments = []
    position = 0
    with wave.open(samples, "wb") as target:
        target.setframerate(first.sample_rate)
        target.setnchannels(first.sample_channels)
        target.setsampwidth(first.sample_width)
        for chunk in chain((first,), chunks):
            payload = chunk.audio_int16_bytes
            frames = len(payload) // (chunk.sample_channels * chunk.sample_width)
            if alignments is not None and chunk.phoneme_alignments:
                end = position
                for segment in chunk.phoneme_alignments:
                    if segment.num_samples:
                        alignments.append([segment.phoneme, end])
                        end += int(segment.num_samples)
                if end != position + frames:
                    alignments = None
            else:
                alignments = None
            position += frames
            target.writeframes(payload)
    return {
        "base64": base64.b64encode(samples.getvalue()).decode("ascii"),
        "alignment": alignments,
        "sampleRate": first.sample_rate,
    }


def send(data):
    print(json.dumps(data, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    # Keep one shared ONNX session for both character voices.
    voice = PiperVoice.load(sys.argv[1], include_alignments=True)
    send({"ready": True})
    for line in sys.stdin:
        request = json.loads(line)
        try:
            send({"id": request["id"], **speak(request["text"], request["speaker"])})
        except Exception:
            # Do not log guest dialogue or include it in errors.
            send({"id": request["id"], "error": True})
