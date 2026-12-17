#!/usr/bin/env python3
"""Mix 10 alternate clips with a CC0 room recording at +10 dB clip RMS SNR."""
from array import array
import hashlib, json, math, pathlib, subprocess, sys, wave

source, room, dest = map(pathlib.Path, sys.argv[1:])
manifest = json.loads((source / "corpus.json").read_text())
dest.mkdir(parents=True, exist_ok=True)
def pcm(file):
    return array("h", subprocess.check_output(["ffmpeg","-v","error","-i",str(file),
                   "-ar","16000","-ac","1","-f","s16le","-"]))
def rms(data):
    return math.sqrt(sum(x * x for x in data) / len(data))
ambient = pcm(room)
for i, row in enumerate(manifest["entries"]):
    raw = source / row["wav"]
    assert hashlib.sha256(raw.read_bytes()).hexdigest() == row["sha256"]
    audio = pcm(raw)
    if i % 2:
        offset = (i * 52193) % len(ambient)
        noise = [ambient[(offset + j) % len(ambient)] for j in range(len(audio))]
        vol = rms(audio) / (rms(noise) * math.sqrt(10))
        added = [a + vol * n for a, n in zip(audio, noise)]
        scale = min(1, 32000 / max(abs(x) for x in added))
        audio = array("h", [round(x * scale) for x in added])
        row.update(condition="room10", noiseOffsetSamples=offset, roomSnrDb=10,
                   peakScale=round(scale, 9))
    else:
        row.update(condition="clean")
    row["actualAudioSeconds"] = len(audio) / 16000
    with wave.open(str(dest / row["wav"]), "wb") as stream:
        stream.setparams((1,2,16000,0,"NONE","not compressed"))
        stream.writeframes(audio.tobytes())
    row["testWavSha256"] = hashlib.sha256((dest / row["wav"]).read_bytes()).hexdigest()
manifest["roomTone"] = dict(author="pushkin",license="CC0",
    source="https://freesound.org/people/pushkin/sounds/215293/",
    preview="https://cdn.freesound.org/previews/215/215293_336074-hq.mp3",
    sha256=hashlib.sha256(room.read_bytes()).hexdigest())
(dest / "corpus.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n")
