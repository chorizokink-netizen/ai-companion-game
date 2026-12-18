"""Recompute the proof against the released video-mode portraits with licensed ONNX weights."""
import argparse
import hashlib
import json
from pathlib import Path

import cv2 as cv
import numpy as np


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("portraits", type=Path, help="directory with the six reference WebP portraits")
parser.add_argument("yunet", type=Path)
parser.add_argument("sface", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[3] / "assets-src/neural-video"
proof = json.loads((root / "selfies-v2/checks.json").read_text())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, label):
    if not condition:
        raise ValueError(label)


require(sha(args.yunet) == "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4", "YuNet weights differ")
require(sha(args.sface) == "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79", "SFace weights differ")
cv.setNumThreads(1)
detector = cv.FaceDetectorYN.create(str(args.yunet), "", (320, 320), 0.82, 0.3, 100)
recognizer = cv.FaceRecognizerSF.create(str(args.sface), "")


def vector(path, expected_size=None):
    image = cv.imread(str(path))
    require(image is not None, f"Could not decode {path}")
    height, width = image.shape[:2]
    require(not expected_size or (width, height) == expected_size, f"Unexpected dimensions: {path}")
    detector.setInputSize((width, height))
    _, faces = detector.detect(image)
    require(faces is not None and len(faces) == 1, f"Need exactly one face: {path}")
    feature = recognizer.feature(recognizer.alignCrop(image, faces[0])).flatten()
    return feature / np.linalg.norm(feature)


refs = {}
for name, checksum in proof["referenceFiles"].items():
    path = args.portraits / (name + ".webp")
    require(sha(path) == checksum, f"Reference bytes differ: {path}")
    refs[name] = vector(path)
require(len(refs) == 6 and len(proof["files"]) == 24, "Wrong proof dimensions")
for name, entry in proof["files"].items():
    _, portrait, _ = name.split("/")
    path = root / name
    require(1024 <= path.stat().st_size == entry["bytes"] <= 60_000 and sha(path) == entry["sha256"], name)
    feature = vector(path, (480, 640))
    cosine = float(feature @ refs[portrait])
    other = max(float(feature @ ref_vector) for key, ref_vector in refs.items() if key != portrait)
    require(cosine >= 0.6 and cosine > other, f"Identity gate not met: {name}")
    require(abs(cosine - entry["cosine"]) <= 0.0005 and abs(other - entry["closestOther"]) <= 0.0005, f"Proof differs: {name}")
    print(f"{name}: {cosine:.6f} (closest other: {other:.6f})")
