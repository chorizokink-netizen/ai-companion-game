"""Install the pinned portable RTX 4060 runtime, only with --install."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import platform
import shutil
import stat
import sys
import tempfile
from urllib.parse import urlsplit
from urllib.request import HTTPSHandler, HTTPRedirectHandler, Request, build_opener
import zipfile

TAG = "v0.9.8-mr3-acemusic"
HF_REV = "fbf257f22b6d3ea3715eb1ba75a66b9ec255341e"
RELEASE = f"https://github.com/0xShug0/audio.cpp/releases/download/{TAG}/"
MODEL_FILE = "talkinghead-realtime-f16.gguf"
ARTIFACTS = (
    (f"audio-{TAG}-bin-windows-x64-cuda12.4.zip",
     476449968, "acc93c4ababc973b9cca29839314dcabdb0b67e0780e013c00aa5ca4fd9b28dc", RELEASE),
    (f"audio-{TAG}-cudart-windows-x64-cuda12.4.zip",
     607273675, "09ed0da309344dfbaafd5eb4729198ffa931a5a08f3579226f26dfc99e839405", RELEASE),
    (MODEL_FILE,
     195399872, "3e4820d531cbbdef210793e4f1e3102372f3299c0bb6633cccad02ff6f6a5219",
     f"https://huggingface.co/audio-cpp/TalkingHead-GGUF/resolve/{HF_REV}/"),
)
DEST = Path(__file__).resolve().parent / "private" / "rtx4060"
BIN_NAMES = ("audiocpp_cli.exe", "ggml-cuda.dll", "cudart64_*.dll", "cublas64_*.dll",
             "cublasLt64_*.dll", "cufft64_*.dll")
LIMIT = 4 * (1 << 30)
BLOCK = 4 * (1 << 20)


class HTTPSOnly(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, new_url):
        if urlsplit(new_url).scheme != "https":
            raise ValueError("refusing a non-HTTPS artifact redirect")
        return super().redirect_request(req, fp, code, msg, headers, new_url)


def manifest():
    return {
        "release": TAG,
        "checkout": "Windows x64 CUDA 12.4; binary and separately packaged runtime",
        "modelRevision": HF_REV,
        "downloadBytes": sum(n for _, n, _, _ in ARTIFACTS),
        "files": [{"name": name, "bytes": n, "sha256": sha, "url": root + name}
                  for name, n, sha, root in ARTIFACTS],
    }


def download(entry, directory):
    name, expected_bytes, expected_hash, root = entry
    path = directory / name
    sha = hashlib.sha256()
    size = 0
    print(f"Downloading {name} ({expected_bytes:,} bytes) ...", flush=True)
    opener = build_opener(HTTPSHandler(), HTTPSOnly())
    req = Request(root + name, headers={"User-Agent": "Tykho-route-D-setup/1"})
    with opener.open(req, timeout=90) as stream, path.open("xb") as file:
        while chunk := stream.read(BLOCK):
            size += len(chunk)
            if size > expected_bytes:
                raise ValueError(f"{name}: bytes exceed the pinned artifact")
            sha.update(chunk)
            file.write(chunk)
    if size != expected_bytes or sha.hexdigest() != expected_hash:
        raise ValueError(f"{name}: SHA-256 or size does not match; not extracting or installing")
    return path


def extract(archive, target):
    """Expand only ordinary ZIP entries into a fresh private staging directory."""
    with zipfile.ZipFile(archive) as source:
        if sum(item.file_size for item in source.infolist()) > LIMIT:
            raise ValueError(f"{archive.name}: expanded file size exceeds setup limit")
        for item in source.infolist():
            part = PurePosixPath(item.filename)
            if (not part.parts or part.is_absolute() or ".." in part.parts or
                    "\\" in item.filename or ":" in item.filename or
                    stat.S_ISLNK(item.external_attr >> 16)):
                raise ValueError(f"{archive.name}: unsafe archive entry")
            path = target.joinpath(*part.parts)
            if item.is_dir():
                path.mkdir(parents=True, exist_ok=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                with source.open(item) as src, path.open("xb") as dst:
                    shutil.copyfileobj(src, dst, BLOCK)


def hash_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(BLOCK):
            digest.update(chunk)
    return digest.hexdigest()


def validate(directory):
    absent = [name for name in BIN_NAMES
              if not any(path.is_file() for path in (directory / "bin").glob(name))]
    if absent:
        raise ValueError("Missing portable CUDA files: " + ", ".join(absent))
    name, size, sha, _ = ARTIFACTS[-1]
    model = directory / name
    if not model.is_file() or model.stat().st_size != size or hash_file(model) != sha:
        raise ValueError("The installed GGUF failed the pinned size/SHA-256 check")


def install():
    if platform.system() != "Windows" or platform.machine().lower() not in ("amd64", "x86_64"):
        raise ValueError("This installer is only for Windows x64. No files downloaded.")
    if DEST.exists():
        validate(DEST)
        print(f"Already present and verified: {DEST}. No changes.")
        return
    DEST.parent.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(DEST.parent).free < LIMIT:
        raise ValueError("Allow 4 GiB free disk space for the staged download and extract")
    with tempfile.TemporaryDirectory(prefix="rtx4060-stage-", dir=DEST.parent) as temp:
        staging = Path(temp)
        result = staging / "ready"
        bin_dir = result / "bin"
        bin_dir.mkdir(parents=True)
        for entry in ARTIFACTS:
            file = download(entry, staging)
            if entry[0].endswith(".zip"):
                extract(file, bin_dir)
                file.unlink()
            else:
                file.rename(result / file.name)
        validate(result)
        (result / "setup-lock.json").write_text(json.dumps(manifest(), indent=2) + "\n", encoding="utf-8")
        if DEST.exists():
            raise ValueError("Setup destination appeared during staging; not overwriting it")
        result.rename(DEST)
    print(f"Portable files installed and verified in {DEST}")
    print("No files were executed; driver, FFmpeg, config, TLS and GPU use still need checking.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--plan", action="store_true", help="show exact downloads without contacting any server")
    mode.add_argument("--install", action="store_true", help="explicitly download and verify all three artifacts")
    mode.add_argument("--check", action="store_true", help="check the installed model hash and CUDA file presence")
    args = parser.parse_args()
    if args.plan:
        print(json.dumps(manifest(), indent=2))
    elif args.install:
        install()
    else:
        validate(DEST)
        print("Portable files and pinned model present. This does not benchmark the GPU.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        print(f"RTX 4060 setup: {exc}", file=sys.stderr)
        raise SystemExit(2)
