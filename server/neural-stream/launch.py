"""One-window developer/owner launcher. Keep pairing secrets local and ephemeral."""
from __future__ import annotations

import argparse
import base64
import hashlib
import html
import io
import json
import os
import platform
import queue
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

import qrcode

HERE = Path(__file__).resolve().parent
PAGES = "https://chorizokink-netizen.github.io/ai-companion-game/?video=1"
CLOUDFLARED_TAG = "2026.12.0"
CLOUDFLARED_WIN_SHA256 = "d0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba"
QUICK_URL = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com\b")
LOCAL = HERE / ".local"


def package_tunnel():
    shared = shutil.which("cloudflared")
    if shared:
        return shared
    if os.name != "nt" or platform.machine().lower() not in {"amd64", "x86_64"}:
        raise RuntimeError("Install cloudflared from its official download page, or run with --local.")
    LOCAL.mkdir(exist_ok=True)
    cloudflared = LOCAL / "cloudflared.exe"
    if cloudflared.exists() and digest(cloudflared) == CLOUDFLARED_WIN_SHA256:
        return str(cloudflared)
    link = f"https://github.com/cloudflare/cloudflared/releases/download/{CLOUDFLARED_TAG}/cloudflared-windows-amd64.exe"
    print(f"Downloading official Cloudflare {CLOUDFLARED_TAG} (Windows x64, SHA-256 checked)…", flush=True)
    pending = LOCAL / "cloudflared.download"
    try:
        # Never execute bytes before verifying the committed release checksum.
        with urllib.request.urlopen(link, timeout=30) as response, pending.open("wb") as target:
            count = 0
            while chunk := response.read(1024 * 1024):
                count += len(chunk)
                if count > 80 * 1024 * 1024:
                    raise RuntimeError("Cloudflare download exceeds expected size.")
                target.write(chunk)
        if digest(pending) != CLOUDFLARED_WIN_SHA256:
            raise RuntimeError("Cloudflare download checksum mismatch; not executed.")
        pending.replace(cloudflared)
    finally:
        pending.unlink(missing_ok=True)
    return str(cloudflared)


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def wait_for_health(local, server):
    deadline = time.monotonic() + (900 if os.environ.get("NEURAL_ADAPTER") else 30)
    while time.monotonic() < deadline:
        if server.poll() is not None:
            raise RuntimeError("The server stopped before health became ready.")
        try:
            with urllib.request.urlopen(local + "/health", timeout=1) as response:
                if response.status == 200 and json.load(response) == {"ok": True}:
                    return
        except (OSError, ValueError):
            pass
        time.sleep(.25)
    raise RuntimeError("The local server did not start within the health-check window.")


def quick_endpoint(process):
    lines = queue.Queue()
    found = threading.Event()

    def feed():
        for line in process.stdout:
            if not found.is_set():
                lines.put(line)
        if not found.is_set():
            lines.put(None)

    threading.Thread(target=feed, daemon=True, name="quick-tunnel-output").start()
    end = time.monotonic() + 45
    while time.monotonic() < end:
        try:
            line = lines.get(timeout=.5)
        except queue.Empty:
            continue
        if line is None:
            break
        if match := QUICK_URL.search(line):
            found.set()
            return match.group(0)
    raise RuntimeError("Quick Tunnel did not produce a public URL. Check network and existing .cloudflared configuration.")


def wait_public(endpoint, process):
    for _ in range(20):
        if process.poll() is not None:
            raise RuntimeError("Cloudflare Quick Tunnel stopped.")
        try:
            with urllib.request.urlopen(endpoint + "/health", timeout=3) as response:
                if response.status == 200 and json.load(response) == {"ok": True}:
                    return
        except (OSError, ValueError):
            pass
        time.sleep(.5)
    raise RuntimeError("Quick Tunnel URL was created, but its health check did not reach this server.")


def pairing(directory, page, endpoint, token, open_browser):
    packet = json.dumps({"v": 1, "url": endpoint, "token": token}, separators=(",", ":"), ensure_ascii=False)
    code = base64.urlsafe_b64encode(packet.encode("utf-8")).decode("ascii").rstrip("=")
    link = page + "#neural=" + code
    buf = io.BytesIO()
    qrcode.make(link, box_size=7, border=4).save(buf, format="PNG")
    qr = base64.b64encode(buf.getvalue()).decode("ascii")
    path = Path(directory) / "pair-neural.html"
    # This never becomes a web route and is removed when the launcher exits.
    path.write_text(f"""<!doctype html><html lang="uk"><meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Тихо вдома: підключення відео</title>
<style>body{{margin:2rem auto;max-width:42rem;padding:0 1rem;font:1.15rem system-ui;color:#172734;background:#fff}}img{{max-width:100%;height:auto}}textarea{{width:100%;height:5rem;font:1rem monospace}}</style>
<h1>Підключення відео</h1>
<p>Скануй QR-код або скопіюй код; у відеодзвінку торкнися відео, вибери «Під’єднати ПК» і підтвердь. Не пересилай цей код.</p>
<img alt="QR-код підключення до ПК" src="data:image/png;base64,{qr}">
<label for="code">Код підключення</label>
<textarea id="code" readonly spellcheck="false">{html.escape(code)}</textarea>
<p>Код працює тільки доки це вікно запуску відкрите.</p></html>""", encoding="utf-8")
    print(f"Pairing QR and copyable code: {path}", flush=True)
    if open_browser:
        webbrowser.open(path.as_uri())


def stop(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(6)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(4)


def select_page(value):
    # A user-supplied untrusted origin must never be given the bearer token by the QR.
    if value == PAGES:
        return value
    parsed = urlsplit(value)
    if not (
        parsed.scheme in {"http", "https"} and parsed.hostname in {"127.0.0.1", "localhost"}
        and not parsed.username and not parsed.password and not parsed.query and not parsed.fragment
    ):
        raise ValueError("Only the game Pages URL or a loopback development page can receive the pairing code.")
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--local", action="store_true", help="loopback signaling only; no external tunnel")
    parser.add_argument("--port", type=int, default=int(os.environ.get("NEURAL_PORT", "8765")))
    parser.add_argument("--page-url", default=PAGES)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    page = select_page(args.page_url)
    local = f"http://127.0.0.1:{args.port}"
    env = os.environ.copy()
    # Do not reuse the previous window's bearer token, even if set externally.
    env["NEURAL_TOKEN"] = secrets.token_urlsafe(32)
    if not args.local:
        if env.get("NEURAL_TEST_TONE") == "1":
            parser.error("The deterministic test tone may only be used with --local.")
        env.setdefault("NEURAL_STUN_URL", "stun:stun.cloudflare.com:3478")
    else:
        env.pop("NEURAL_STUN_URL", None)
        for key in ("NEURAL_TURN_URL", "NEURAL_TURN_USERNAME", "NEURAL_TURN_PASSWORD"):
            env.pop(key, None)
    if page != PAGES and "NEURAL_EXTRA_ORIGIN" not in env:
        parsed = urlsplit(page)
        env["NEURAL_EXTRA_ORIGIN"] = f"{parsed.scheme}://{parsed.netloc}"
    server = tunnel = None
    with tempfile.TemporaryDirectory(prefix="neural-pair-") as work:
        try:
            server = subprocess.Popen([sys.executable, "-u", str(HERE / "app.py"), "--port", str(args.port)], env=env)
            if env.get("NEURAL_ADAPTER"):
                print("Preparing the neural model (first TensorRT build may take several minutes)...", flush=True)
            wait_for_health(local, server)
            endpoint = local
            if not args.local:
                binary = package_tunnel()
                print("Opening the temporary HTTPS signaling tunnel. Ctrl+C closes it.", flush=True)
                # The tunnel doesn't need the bearer token or any optional TURN credentials.
                tunnel_env = {key: value for key, value in os.environ.items() if not key.startswith("NEURAL_")}
                tunnel = subprocess.Popen(
                    [binary, "tunnel", "--no-autoupdate", "--url", local],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    env=tunnel_env,
                )
                endpoint = quick_endpoint(tunnel)
                wait_public(endpoint, tunnel)
            pairing(work, page, endpoint, env["NEURAL_TOKEN"], not args.no_browser)
            print("Keep this window open for the call. Press Ctrl+C to stop.", flush=True)
            while server.poll() is None and (tunnel is None or tunnel.poll() is None):
                time.sleep(.4)
            raise RuntimeError("The server or tunnel stopped.")
        except KeyboardInterrupt:
            return 0
        except (OSError, ValueError, RuntimeError) as error:
            print(f"Launch failed: {error}", file=sys.stderr)
            return 1
        finally:
            stop(tunnel)
            stop(server)


if __name__ == "__main__":
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    raise SystemExit(main())
