"""Locally selected, integrity-checked character source images for Ampixa."""
from __future__ import annotations

import hashlib
import io
import json
import re
from collections.abc import Mapping
from pathlib import Path

from PIL import Image, UnidentifiedImageError

ENV_PACK = "NEURAL_PORTRAIT_PACK"
ENV_IDS = {"mira": "NEURAL_MIRA_PORTRAIT", "mark": "NEURAL_MARK_PORTRAIT"}
CANDIDATES = {
    "mira": frozenset(f"mira-{i}" for i in range(1, 4)),
    "mark": frozenset(f"marko-{i}" for i in range(1, 4)),
}
MAX_MANIFEST_BYTES, MAX_JPEG_BYTES = 16_384, 10 * 1024 * 1024
MAX_DIMENSION = 4096
_SHA256 = re.compile(r"[0-9a-f]{64}")


def _read_file(path: Path, limit: int) -> bytes:
    if not path.is_file():
        raise ValueError(f"{path.name} is missing from the portrait pack")
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{path.name} exceeds the portrait pack size limit")
    return data


def _pack_file(root: Path, name: str) -> Path:
    path = (root / name).resolve()
    if path.parent != root:
        raise ValueError(f"{name} must be inside the portrait pack")
    return path


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate portrait manifest key: {key}")
        result[key] = value
    return result


def _check_jpeg(image_bytes: bytes, image_id: str) -> None:
    try:
        with Image.open(io.BytesIO(image_bytes)) as im:
            w, h = im.size
            if im.format != "JPEG" or im.mode != "RGB":
                raise ValueError(f"{image_id}: expected an RGB JPEG")
            if min(w, h) < 144 or max(w, h) > MAX_DIMENSION or 16 * w != 9 * h:
                raise ValueError(f"{image_id}: expected an exact 9:16 portrait (at least 144 × 256)")
            if im.getexif().get(274, 1) != 1:
                raise ValueError(f"{image_id}: physically orient the JPEG; do not rely on EXIF rotation")
            im.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError(f"{image_id}: invalid portrait image") from exc


def load_selected_portraits(
    pack: str | Path | None, choices: Mapping[str, str],
) -> dict[str, tuple[str, bytes]]:
    """Read verified bytes once, so the exact bytes hashed are the bytes rendered."""
    if not choices:
        return {}
    if not pack:
        raise ValueError(f"Set {ENV_PACK} to the folder containing manifest.json and candidate JPEGs")
    for character, image_id in choices.items():
        if image_id not in CANDIDATES.get(character, ()):
            raise ValueError(f"Unknown portrait candidate {image_id!r} for {character!r}")

    root = Path(pack).resolve()
    data = _read_file(_pack_file(root, "manifest.json"), MAX_MANIFEST_BYTES)
    try:
        manifest = json.loads(data.decode("utf-8-sig"), object_pairs_hook=_unique_pairs)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValueError("Invalid UTF-8 portrait manifest") from exc
    if not isinstance(manifest, dict) or type(manifest.get("version")) is not int or manifest["version"] != 1:
        raise ValueError("Unsupported portrait manifest version")
    records = manifest.get("portraits")
    if not isinstance(records, dict):
        raise ValueError("Portrait manifest must include a portraits object")
    allowed = CANDIDATES["mira"] | CANDIDATES["mark"]
    for image_id, value in records.items():
        if image_id not in allowed or not isinstance(value, str) or not _SHA256.fullmatch(value):
            raise ValueError(f"Invalid portrait manifest record: {image_id!r}")

    selected = {}
    for character, image_id in choices.items():
        filename = f"{image_id}.jpg"
        expected = records.get(image_id)
        if expected is None:
            raise ValueError(f"{image_id!r} is not listed in manifest.json")
        image_bytes = _read_file(_pack_file(root, filename), MAX_JPEG_BYTES)
        if hashlib.sha256(image_bytes).hexdigest() != expected:
            raise ValueError(f"{filename} did not match the manifest SHA-256")
        _check_jpeg(image_bytes, image_id)
        selected[character] = (image_id, image_bytes)
    return selected
