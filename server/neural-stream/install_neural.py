"""Install the exact reviewed Ampixa artifacts into a local Windows x64 runtime."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

HERE = Path(__file__).resolve().parent
MODELS = HERE / "models"
LOCAL = HERE / ".local"
MANIFEST = json.loads((HERE / "windows-artifacts.json").read_text(encoding="utf-8"))
TORCH_WHEEL = "torch-2.5.1+cu121-cp312-cp312-win_amd64.whl"
TORCH_SHA256 = "473d76257636c66b22cbfac6f616d6b522ef3d3473c13decb1afda22a7b059eb"
TORCH = ("torch @ https://download-r2.pytorch.org/whl/cu121/"
         + quote(TORCH_WHEEL) + "#sha256=" + TORCH_SHA256)
TENSORRT = "tensorrt==11.5.0.63"
TENSORRT_LIBS = ("tensorrt-cu13-libs @ https://pypi.nvidia.com/tensorrt-cu13-libs/"
                  "tensorrt_cu13_libs-11.5.0.63-py3-none-win_amd64.whl"
                  "#sha256=d656f2e523e822993915ef8d7b70557afab69182f19315ddc8c326eacef2d645")
BLOCK = 1024 * 1024


class HTTPSOnly(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, new_url):
        if urlsplit(new_url).scheme != "https":
            raise ValueError("refusing a non-HTTPS artifact redirect")
        return super().redirect_request(req, fp, code, msg, headers, new_url)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(path, entry):
    if not path.is_file() or path.stat().st_size != entry["bytes"]:
        return False
    return digest(path) == entry["sha256"]


def transfer(dst, entry, read, *, installing=True):
    """Validate size and hash before atomically replacing the destination."""
    if verify(dst, entry):
        return
    if not installing:
        raise ValueError(f"{dst.name}: missing or mismatched size/SHA-256")
    dst.parent.mkdir(parents=True, exist_ok=True)
    pending = None
    try:
        with tempfile.NamedTemporaryFile(prefix=".model-", suffix=".part", dir=dst.parent, delete=False) as out:
            pending = Path(out.name)
            with read() as src:
                count = 0
                while chunk := src.read(BLOCK):
                    count += len(chunk)
                    if count > entry["bytes"]:
                        raise ValueError(f"{dst.name}: payload larger than the pinned file")
                    out.write(chunk)
        if not verify(pending, entry):
            raise ValueError(f"{dst.name}: SHA-256 or size mismatch; downloaded bytes not installed")
        pending.replace(dst)
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)


def fetch(dst, entry, url, *, installing=True):
    if urlsplit(url).scheme != "https":
        raise ValueError("artifacts require HTTPS")
    def read():
        print(f"Downloading {dst.name} ({entry['bytes']:,} bytes), checking SHA-256", flush=True)
        opener = build_opener(HTTPSOnly())
        return opener.open(Request(url, headers={"User-Agent": "Tykho-neural-install/1"}), timeout=90)
    transfer(dst, entry, read, installing=installing)


def verify_models(root=None, *, piper_root=None):
    """Check the selected Ampixa tree and the installed bundled Piper files, entirely offline."""
    ampixa_root = Path(root) if root is not None else MODELS / "ampixa"
    piper_root = Path(piper_root) if piper_root is not None else MODELS / "piper"
    for base, manifest_key in ((ampixa_root, "ampixa"), (piper_root, "piper")):
        for entry in MANIFEST[manifest_key]:
            path = base / entry["file"]
            if not verify(path, entry):
                raise ValueError(f"{path}: missing or mismatched size/SHA-256; run install-neural.bat")


def install_piper_from_checkout(source_root, target_root):
    for entry in MANIFEST["piper"]:
        name = entry["file"]
        source, target = source_root / name, target_root / name
        if name == "uk_UA-ukrainian_tts-medium.onnx.json":
            # Git for Windows may checkout this tracked text as CRLF. Pin the
            # canonical Git blob bytes; do not normalize any binary model.
            if source.stat().st_size > 2 * entry["bytes"]:
                raise ValueError(f"{name}: repository Piper config has unexpected size")
            canonical = source.read_bytes().replace(b"\r\n", b"\n")
            if len(canonical) != entry["bytes"] or hashlib.sha256(canonical).hexdigest() != entry["sha256"]:
                raise ValueError(f"{name}: repository Piper config did not match its pinned SHA-256")
            transfer(target, entry, lambda: BytesIO(canonical))
        else:
            if not verify(source, entry):
                raise ValueError(f"{name}: repository Piper asset did not match its pinned SHA-256")
            transfer(target, entry, lambda: source.open("rb"))


def models():
    revision = MANIFEST["ampixaWeightsRevision"]
    base = f"https://huggingface.co/ampixa/talkinghead/resolve/{revision}/"
    def ampixa(entry):
        name = entry["file"]
        fetch(MODELS / "ampixa" / name, entry, base + quote(name) + "?download=true")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(ampixa, MANIFEST["ampixa"]))
    install_piper_from_checkout(HERE.parents[1] / "public" / "voice", MODELS / "piper")
    print("Ampixa ONNX and bundled Ukrainian Piper model/config SHA-256 checks passed.", flush=True)


def pip(*args):
    subprocess.run([sys.executable, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check",
                    "--cache-dir", str(LOCAL / "pip-cache"), *args], check=True)


def torch_requirement():
    supplied = os.environ.get("NEURAL_TORCH_WHEEL")
    if not supplied:
        return TORCH
    wheel = Path(supplied).resolve(strict=True)
    if wheel.name != TORCH_WHEEL or not wheel.is_file() or digest(wheel) != TORCH_SHA256:
        raise ValueError("NEURAL_TORCH_WHEEL must match the pinned Windows CUDA wheel name and SHA-256")
    # Keep pip's own hash check enabled even if the cached file is changed
    # after our preflight, and work with Windows paths containing spaces.
    return "torch @ " + wheel.as_uri() + "#sha256=" + TORCH_SHA256


def requirements():
    ampixa_source = LOCAL / "ampixa-887c7fc.zip"
    pin = MANIFEST["ampixaSource"]
    fetch(ampixa_source, pin, pin["url"])
    # Embedded Python's _pth intentionally ignores the PYTHONPATH that pip
    # normally uses to expose its isolated build environment. Install the
    # pinned build tools in this private interpreter, then use them explicitly.
    pip("install", "--no-input", "--only-binary=:all:", "setuptools==80.9.0", "wheel==0.45.1")
    # Resolve the official NVIDIA DLL wheel directly: the PyPI libs stub would
    # otherwise need a separate wheel-stub build environment and unpacker.
    pip("install", "--no-input", "--no-build-isolation", "--prefer-binary",
        "-r", str(HERE / "requirements.txt"), str(ampixa_source), torch_requirement(),
        TENSORRT, TENSORRT_LIBS)
    pip("check")
    # Prove CUDA and TensorRT are usable before making the embedded environment active.
    subprocess.run([sys.executable, "-I", "-c",
        "import torch, tensorrt as trt; "
        "assert torch.cuda.is_available(), 'CUDA execution unavailable'; "
        "assert (torch.tensor([2], device='cuda') ** 2).item() == 4; "
        "assert trt.Builder(trt.Logger(trt.Logger.ERROR)), 'TensorRT builder unavailable'; "
        "print('CUDA and TensorRT smoke:', torch.cuda.get_device_name(), trt.__version__)"], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--models-only", action="store_true", help="repair or download pinned model files without pip")
    modes.add_argument("--check-models", action="store_true", help="offline integrity check; do not download or write")
    args = parser.parse_args()
    if args.check_models:
        verify_models()
        print("Offline Ampixa and Piper SHA-256 checks passed.")
        return
    if not args.models_only and (sys.platform != "win32" or sys.version_info[:2] != (3, 12)):
        raise ValueError("the packaged runtime requires Windows x64 and its embedded Python 3.12")
    models()
    if not args.models_only:
        requirements()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f"Neural installer: {exc}", file=sys.stderr)
        raise SystemExit(2)
