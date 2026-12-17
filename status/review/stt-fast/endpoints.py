"""Independently mark the final voiced frame on 20 aligned, clean source clips."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
import onnxruntime as ort

work = Path(sys.argv[1])
pinned = json.loads((Path(__file__).parent.parent / "stt/corpus.json").read_text())
model = work / "tiny-assets/silero_vad.onnx"
assert hashlib.sha256(model.read_bytes()).hexdigest() == "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31"
opt = ort.SessionOptions()
opt.intra_op_num_threads = opt.inter_op_num_threads = 1
session = ort.InferenceSession(str(model), opt, providers=["CPUExecutionProvider"])
endpoints = {}
for row in pinned["entries"]:
    source = work / "corpus" / row["wav"]
    assert hashlib.sha256(source.read_bytes()).hexdigest() == row["sha256"]
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(source),
                                   "-ac", "1", "-ar", "16000", "-f", "s16le", "-"])
    x = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
    state = np.zeros((2, 1, 128), dtype=np.float32)
    context = np.zeros(64, dtype=np.float32)
    active = False
    last = first = 0
    for start in range(0, x.size, 512):
        frame = x[start:start+512]
        frame = np.pad(frame, (0, 512-frame.size))
        probabilities, state = session.run(None, {"input": np.r_[context, frame][None, :],
                                      "state": state, "sr": np.array(16000, dtype=np.int64)})
        context = frame[-64:]
        prob = probabilities[0, 0]
        if prob >= .5 and not active:
            active = True
            first = start
        if active and (prob < .35 or start+512 >= x.size):
            if start+512-first >= 1536:
                last = min(x.size, start+512)
            active = False
    if not last:
        raise RuntimeError(f"No speech endpoint in {row['id']}")
    endpoints[row["id"]] = dict(voicedEndMs=last/16, audioMs=x.size/16)
Path(sys.argv[2]).write_text(json.dumps(endpoints, ensure_ascii=False, indent=2)+"\n")
