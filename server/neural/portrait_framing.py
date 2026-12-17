"""Geometry-only 9:16 framing for offline inference, HLS and review.

An optional adjacent ``portrait.ext.frame.json`` defines source/image and
crown-to-chin box in pixels: {"size":[W,H],"head":[left,top,right,bottom]}.
This metadata describes an already oriented photo; it is never remote input.
"""
from __future__ import annotations

import json
from pathlib import Path
import subprocess

REFERENCE_WIDTH, REFERENCE_HEIGHT = 360, 640
HEAD_HEIGHT = 0.35
HEAD_CENTER_Y = 0.39


def cover_filter(width: int, height: int) -> str:
    """Use one isotropic scale and a centered crop; do not pad or stretch."""
    return (f"scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,"
            f"crop={width}:{height}:exact=1,setsar=1")


def head_crop(width: int, height: int, box: list[int]) -> tuple[int, int, int, int]:
    """Pick an exact 9:16 source crop, placing crown/chin in ~35% height."""
    if (type(width) is not int or type(height) is not int or not 1 <= width <= 8192
            or not 1 <= height <= 8192 or not isinstance(box, list) or len(box) != 4
            or any(type(x) is not int for x in box)):
        raise ValueError("invalid portrait framing metadata")
    left, top, right, bottom = box
    if not (0 <= left < right <= width and 0 <= top < bottom <= height):
        raise ValueError("portrait head box is outside the source")
    # Numerator in exact 9:16 units; use even crop dimensions for 4:2:0 JPEG.
    units = min(round((bottom - top) / (HEAD_HEIGHT * 32)), width // 18, height // 32)
    if units <= 0:
        raise ValueError("portrait is too small for 9:16")
    w, h = units * 18, units * 32
    if not .31 <= (bottom - top) / h <= .39 or (right - left) > .76 * w:
        raise ValueError("the source needs more room around the face for the 35% framing target")
    x = max(0, min(width - w, round((left + right) / 2 - w / 2)))
    y = max(0, min(height - h, round((top + bottom) / 2 - HEAD_CENTER_Y * h)))
    if not (x <= left < right <= x + w and y <= top < bottom <= y + h):
        raise ValueError("the face cannot fit inside a 9:16 source crop")
    return w, h, x, y


def portrait_filter(source: Path, ffprobe: str, width: int = REFERENCE_WIDTH,
                    height: int = REFERENCE_HEIGHT) -> str:
    sidecar = source.with_name(source.name + ".frame.json")
    fallback = cover_filter(width, height)
    if not sidecar.is_file():
        return fallback
    if sidecar.stat().st_size > 2048:
        raise ValueError("portrait framing metadata exceeds 2 KiB")
    metadata = json.loads(sidecar.read_text(encoding="utf-8"))
    if not isinstance(metadata, dict) or set(metadata) != {"size", "head"} or not isinstance(metadata["size"], list) or len(metadata["size"]) != 2:
        raise ValueError("invalid portrait framing metadata")
    result = subprocess.run([ffprobe, "-v", "error", "-select_streams", "v:0",
                             "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", str(source.resolve())],
                            capture_output=True, check=True, text=True, timeout=15)
    actual = [int(x) for x in result.stdout.strip().split("x")]
    if actual != metadata["size"]:
        raise ValueError("portrait framing metadata does not match the oriented source dimensions")
    w, h, x, y = head_crop(*actual, metadata["head"])
    return f"crop={w}:{h}:{x}:{y}:exact=1,{fallback}"
