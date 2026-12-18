"""Recompute the evidence from final JPEG bytes using the released portrait references."""
import argparse
import hashlib
import json
import math
from pathlib import Path

import cv2 as cv
import numpy as np


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("portraits", type=Path, help="directory with the six reference WebP portraits")
parser.add_argument("yunet", type=Path)
parser.add_argument("sface", type=Path)
parser.add_argument("--build-portraits", type=Path, help="optionally check local build output independently")
parser.add_argument("--write-manifest", action="store_true", help="generate the proof after measuring")
args = parser.parse_args()
root = Path(__file__).resolve().parents[3] / "assets-src/neural-video"
original = json.loads((root / "selfies-v2/checks.json").read_text())
manifest_path = root / "selfies-v3/checks.json"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, label):
    if not condition:
        raise ValueError(label)


require(sha(args.yunet) == "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4", "YuNet weights differ")
require(sha(args.sface) == "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79", "SFace weights differ")
require(len(original["referenceFiles"]) == 6, "Need six original references")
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
    norm = np.linalg.norm(feature)
    require(np.isfinite(norm) and norm > 0, f"Invalid embedding: {path}")
    eyes = faces[0][4:8].reshape(2, 2)
    dx, dy = eyes[1] - eyes[0]
    framing = (float(eyes[:, 0].mean() / width), math.degrees(math.atan2(float(dy), float(dx))))
    return feature / norm, framing


refs = {}
for portrait, checksum in original["referenceFiles"].items():
    path = args.portraits / (portrait + ".webp")
    require(sha(path) == checksum, f"Reference bytes differ: {path}")
    refs[portrait], _ = vector(path)

built_refs = None
if args.build_portraits:
    built_refs = {}
    for portrait in refs:
        path = args.build_portraits / (portrait + ".webp")
        built_refs[portrait], _ = vector(path)
        if sha(path) != original["referenceFiles"][portrait]:
            print(f"{portrait} build bytes differ; measuring this derivative separately")

seen = {checks["sha256"] for checks in original["files"].values()}
files = {}
for portrait, expected in refs.items():
    poses = []
    for scene in ("park", "library"):
        name = f"selfies-v3/{portrait}/{scene}.jpg"
        path = root / name
        size, checksum = path.stat().st_size, sha(path)
        require(1024 <= size <= 60_000 and checksum not in seen, f"Bad size or duplicate: {name}")
        seen.add(checksum)
        feature, framing = vector(path, (480, 640))
        poses.append(framing)
        if built_refs is not None:
            build_cosine = float(feature @ built_refs[portrait])
            build_other = max(float(feature @ ref_vector) for key, ref_vector in built_refs.items() if key != portrait)
            require(build_cosine >= 0.6 and build_cosine > build_other, f"Build identity gate not met: {name}")
            print(f"{name} against local build: {build_cosine:.6f} (closest other: {build_other:.6f})")
        cosine = float(feature @ expected)
        other = max(float(feature @ ref_vector) for key, ref_vector in refs.items() if key != portrait)
        require(cosine >= 0.6 and cosine > other, f"Identity gate not met: {name}")
        files[name] = dict(cosine=round(cosine, 8), closestOther=round(other, 8), bytes=size, sha256=checksum)
        print(f"{name}: {cosine:.6f} (closest other: {other:.6f}, {size} B)")
    (ax, ar), (bx, br) = poses
    print(f"{portrait} framing difference: eye center x {abs(ax - bx):.2%}, eye line {abs(ar - br):.2f}°")

proof = {"version": 3, "metric": original["metric"], "referenceFiles": original["referenceFiles"], "files": files}
if args.write_manifest:
    manifest_path.write_text(json.dumps(proof, indent=2) + "\n")
else:
    checked = json.loads(manifest_path.read_text())
    require(all(checked.get(key) == proof[key] for key in ("version", "metric", "referenceFiles")), "Proof header differs")
    require(checked["files"].keys() == files.keys(), "Proof file list differs")
    for name, actual in files.items():
        entry = checked["files"][name]
        require(entry["bytes"] == actual["bytes"] and entry["sha256"] == actual["sha256"], f"Image bytes differ: {name}")
        for field in ("cosine", "closestOther"):
            require(abs(actual[field] - entry[field]) <= 0.0005, f"Proof differs ({field}): {name}")
