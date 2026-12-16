"""Private UTF-8 NDJSON adapter for a resident Piper 1.9.2 voice."""
import base64
import io
from itertools import chain
from array import array
import unicodedata
import json
import re
import sys
import wave

from piper_tts import PiperVoice, SynthesisConfig

DIGITS = "нуль один два три чотири п'ять шість сім вісім дев'ять".split()


def leading_quiet_samples(pcm, rate):
    samples = array("h")
    samples.frombytes(pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    window = max(1, rate // 100)
    low = (32768 * .003) ** 2 * window
    cap = min(len(samples) - window, rate)
    for offset in range(0, cap, window):
        if sum(x * x for x in samples[offset:offset + window]) >= low:
            return max(0, offset - 3 * window)
    return 0


def speak(text, speaker):
    # This voice is trained on normalized letters, not spelled phone numbers.
    text = unicodedata.normalize("NFC", text.lower()).translate(str.maketrans({"’": "'", "ʼ": "'", "—": ",", "–": ",", "…": "."}))
    text = re.sub(r"[0-9]+", lambda m: " ".join(DIGITS[int(d)] for d in m[0]), text)
    chunks = iter(voice.synthesize(text, SynthesisConfig(speaker_id=speaker), include_alignments=True))
    first = next(chunks)
    samples = io.BytesIO()
    alignments = []
    position = 0
    payloads = []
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
        payloads.append(payload)
    pcm = b"".join(payloads)
    # Piper sometimes leaves hundreds of milliseconds of initial silence
    # inside the WAV. Trim only pre-roll and retain 30 ms before any speech
    # (including quiet initial consonants). Shift recovered alignments too.
    if first.sample_channels == 1 and first.sample_width == 2:
        trim = leading_quiet_samples(pcm, first.sample_rate)
        pcm = pcm[trim * 2:]
        if alignments and trim:
            previous = next((phone for phone, at in reversed(alignments) if at < trim), None)
            alignments = [[phone, at - trim] for phone, at in alignments if at >= trim]
            if previous is not None and (not alignments or alignments[0][1] > 0):
                alignments.insert(0, [previous, 0])
    with wave.open(samples, "wb") as target:
        target.setframerate(first.sample_rate)
        target.setnchannels(first.sample_channels)
        target.setsampwidth(first.sample_width)
        target.writeframes(pcm)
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
