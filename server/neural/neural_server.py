#!/usr/bin/env python3
"""Private-LAN HLS transport for a separately installed portrait model.

Stdlib HTTPS, FFmpeg H.264/AAC, no downloads or default model. The adapter runs
locally under the operator's account and must supply RGB24 video on stdout.
"""
from __future__ import annotations

import argparse
import hmac
import io
import ipaddress
import json

import os
from pathlib import Path
import re
import secrets
import signal
import shutil
import ssl
import subprocess as sp
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import wave

PAIR_MIN = 20
MAX_BODY = 2_000_000
MAX_SESSION = 25 * 60
MAX_IDLE = 5 * 60
MAX_TURNS = 16
MAX_WAV_SECONDS = 12
SEGMENT_SECONDS = 1
AVATARS = ("mira", "marko")
DEVICES = ("cpu", "cuda")
# Only native HLS resources, never WAV, reference photos, adapter stdout or logs.
MEDIA_PATH = re.compile(r"/hls/([A-Za-z0-9_-]{32})/([A-Za-z0-9_-]{16})/(index\.m3u8|segment-\d{6}\.ts)\Z")
API_PATH = re.compile(r"/sessions/([A-Za-z0-9_-]{24})(/audio)?\Z")
RFC1918 = tuple(ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def local_bind(host: str) -> ipaddress.IPv4Address:
    addr = ipaddress.IPv4Address(host)
    if not (addr.is_loopback or any(addr in net for net in RFC1918)):
        raise ValueError("bind must be loopback or the Windows PC's private IPv4 address (not 0.0.0.0)")
    return addr


def origin_valid(value: str) -> bool:
    if not isinstance(value, str) or any(c.isspace() for c in value):
        return False
    try:
        url = urlsplit(value)
        # Force validation of the port, too, and reject user info/paths.
        host = url.hostname
        url.port
    except ValueError:
        return False
    try:
        loopback = bool(host and ipaddress.ip_address(host).is_loopback)
    except ValueError:
        loopback = host == "localhost"
    return bool(url.netloc and host and "@" not in url.netloc and
                not url.path and not url.query and not url.fragment and
                (url.scheme == "https" or (url.scheme == "http" and loopback)))


@dataclass(frozen=True)
class Adapter:
    command: list[str]
    cwd: Path
    portraits: dict[str, Path]
    name: str
    device: str
    idle_clips: dict[str, Path] = field(default_factory=dict)


@dataclass(frozen=True)
class Settings:
    bind: str
    port: int
    cert: Path
    key: Path
    origins: frozenset[str]
    pairing: str
    ffmpeg: str
    adapter: Adapter | None
    width: int = 360
    height: int = 640
    fps: int = 24
    ready_timeout: float = 10.0
    run_timeout: float = 45.0
    test_fixture: bool = False

    @property
    def base_url(self) -> str:
        # Don't trust a possibly forged Host header in generated URLs.
        return f"https://{self.bind}:{self.port}"


def load_settings(config_path: Path) -> Settings:
    cfg = json.loads(config_path.read_text(encoding="utf-8-sig"))
    root = config_path.resolve().parent
    host = str(local_bind(cfg.get("bind", "127.0.0.1")))
    port = cfg.get("port", 8443)
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("port must be 1024–65535")
    pair = os.environ.get("NEURAL_PAIRING_CODE") or secrets.token_urlsafe(21)
    if len(pair) < PAIR_MIN or not re.fullmatch(r"[A-Za-z0-9_-]+", pair):
        raise ValueError("NEURAL_PAIRING_CODE needs >=20 URL-safe characters")
    origins = frozenset(cfg["origins"])
    if not origins or any(not origin_valid(origin) for origin in origins):
        raise ValueError("origins must contain exact HTTPS origins (no slashes or wildcard)")
    cert = (root / cfg["tlsCert"]).resolve()
    key = (root / cfg["tlsKey"]).resolve()
    if not cert.is_file() or not key.is_file():
        raise ValueError("set tlsCert and tlsKey to the owner's local certificate and private key")
    ffmpeg_value = cfg.get("ffmpeg", "ffmpeg")
    ffmpeg = shutil.which(ffmpeg_value) or shutil.which(str(root / ffmpeg_value))
    if ffmpeg is None:
        raise ValueError("FFmpeg with libx264/AAC not found; install it first")
    encoder_list = sp.run([ffmpeg, "-hide_banner", "-encoders"], stdout=sp.PIPE,
                          stderr=sp.DEVNULL, check=True, timeout=8).stdout
    if b" libx264 " not in encoder_list or b" aac " not in encoder_list:
        raise ValueError("FFmpeg must include libx264 and native AAC encoders")
    width, height, fps = (cfg.get(key, default) for key, default in
                          (("width", 360), ("height", 640), ("fps", 24)))
    if (type(width) is not int or type(height) is not int or width % 2 or height % 2 or
            not 128 <= width <= 720 or not 128 <= height <= 1024 or
            max(width, height) * min(width, height) > 720 * 720 or fps not in (15, 20, 24, 25, 30)):
        raise ValueError("resolution must be even, 128≤W≤720, 128≤H≤1024; fps 15/20/24/25/30")
    # Keep phone/PWA fallback bounded. A slower model cannot rescue the reply
    # after Safari's own startup deadline; a diagnostic CLI may use longer.
    ready = cfg.get("readyTimeoutSeconds", 10)
    run = cfg.get("runTimeoutSeconds", 45)
    if not isinstance(ready, (int, float)) or not isinstance(run, (int,float)) or not 2 <= ready <= 25 or not ready + 1 <= run <= 150:
        raise ValueError("ready time 2–25s; runtime >ready time to 150s")
    adapter = None
    spec = cfg.get("adapter")
    if spec is not None:
        if not isinstance(spec, dict):
            raise ValueError("adapter must be an object or null")
        approvals = spec.get("rights")
        if not isinstance(approvals, dict) or approvals.get("reviewed") is not True:
            raise ValueError("operator must explicitly review permissions for code, all weights and both portraits")
        for what in ("code", "checkpoints", "portraits", "piperVoices"):
            if not isinstance(approvals.get(what), str) or not approvals[what].strip():
                raise ValueError(f"adapter rights review missing {what}")
        device = spec.get("device")
        if device not in DEVICES:
            raise ValueError("adapter device must be cpu or cuda")
        command = spec.get("command")
        if not isinstance(command, list) or not command or not all(isinstance(s, str) and s for s in command):
            raise ValueError("adapter command must be a nonempty argument list (never a shell string)")
        cwd = (root / spec.get("cwd", ".")).resolve()
        executable = shutil.which(str(cwd / command[0])) or shutil.which(command[0])
        if executable is None or not cwd.is_dir() or Path(executable).suffix.lower() in (".bat", ".cmd"):
            raise ValueError("adapter requires a local executable (use python.exe and a .py file, not .bat)")
        paths = {name: (root / spec["portraits"][name]).resolve() for name in AVATARS}
        if not all(path.is_file() for path in paths.values()):
            raise ValueError("provide both locally licensed, fictional-identity portrait files")
        idle_clips = {}
        for name, value in spec.get("idleClips", {}).items():
            clip = (root / value).resolve()
            if name not in AVATARS or clip.suffix.lower() != ".mp4" or not clip.is_file():
                raise ValueError("optional idleClips must be operator-approved local neural MP4s, one per named avatar")
            idle_clips[name] = clip
        adapter = Adapter([executable, *command[1:]], cwd, paths,
                          str(spec.get("name", "local-model"))[:48], device, idle_clips)
    return Settings(host, port, cert, key, origins, pair, ffmpeg, adapter,
                    width, height, fps, ready, run)


def wav_seconds(payload: bytes) -> float:
    try:
        with wave.open(io.BytesIO(payload), "rb") as wav:
            frames, rate = wav.getnframes(), wav.getframerate()
            if (wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getcomptype() != "NONE" or
                    not 16_000 <= rate <= 48_000 or not 0.11 <= frames / rate <= MAX_WAV_SECONDS):
                raise ValueError("unsupported WAV format")
            if len(wav.readframes(frames)) != 2 * frames:
                raise ValueError("truncated WAV")
            return frames / rate
    except (wave.Error, EOFError, ZeroDivisionError, OverflowError) as error:
        raise ValueError("invalid WAV") from error


def silence() -> bytes:
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, 24_000, 0, "NONE", "not compressed"))
        wav.writeframes(bytes(24_000 * 4))  # Exactly two seconds.
    return output.getvalue()


@dataclass
class Clip:
    id: str
    dir: Path
    ready: threading.Event = field(default_factory=threading.Event)
    done: threading.Event = field(default_factory=threading.Event)
    failed: bool = False
    first_segment_ms: int | None = None

    @property
    def playlist(self) -> Path:
        return self.dir / "index.m3u8"


@dataclass
class Session:
    id: str
    token: str
    avatar: str
    dir: Path
    idle: Clip
    clips: dict[str, Clip]
    created: float = field(default_factory=time.monotonic)
    last_access: float = field(default_factory=time.monotonic)
    stop: threading.Event = field(default_factory=threading.Event)
    active: threading.Thread | None = None
    turns: int = 0


def terminate_owned(proc, *, tree=False):
    """Stop only a subprocess launched for this session and its adapter children."""
    if proc is None or proc.poll() is not None:
        return
    try:
        if tree and os.name == "nt":
            # Use the system binary, never a request-controlled executable.
            system = Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32" / "taskkill.exe"
            sp.run([str(system), "/PID", str(proc.pid), "/T", "/F"],
                   stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=3, check=False)
        elif tree:
            os.killpg(proc.pid, signal.SIGKILL)
    except (OSError, sp.SubprocessError):
        pass
    if proc.poll() is None:
        proc.kill()
    proc.wait(timeout=2)


class State:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.temp = tempfile.TemporaryDirectory(prefix="tykho-neural-")
        self.base = Path(self.temp.name)
        self.lock = threading.RLock()
        self.sessions: dict[str, Session] = {}
        self.idle_cache: dict[str, Path] = {}
        self.expired = threading.Event()
        self.janitor = threading.Thread(target=self._reap, daemon=True)
        self.janitor.start()

    def _reap(self):
        while not self.expired.wait(7):
            now = time.monotonic()
            with self.lock:
                for sess in list(self.sessions.values()):
                    if now - sess.created > MAX_SESSION or now - sess.last_access > MAX_IDLE:
                        self.drop(sess)

    def close(self):
        self.expired.set()
        with self.lock:
            sessions = list(self.sessions.values())
            for sess in sessions:
                self.drop(sess)
        for sess in sessions:
            if sess.active is not None:
                sess.active.join(2)
        self.janitor.join(1)
        self.temp.cleanup()

    def drop(self, session: Session):
        with self.lock:
            if self.sessions.get(session.id) is not session:
                return
            self.sessions.pop(session.id)
            session.stop.set()
            if session.active is None or not session.active.is_alive():
                shutil.rmtree(session.dir, ignore_errors=True)

    def new(self, avatar: str) -> Session:
        with self.lock:
            if self.sessions:
                raise RuntimeError("model_busy")
            id_, token = secrets.token_urlsafe(18), secrets.token_urlsafe(24)
            directory = self.base / id_
            directory.mkdir(mode=0o700)
            clip_id = secrets.token_urlsafe(12)
            idle = Clip(clip_id, directory / clip_id)
            session = Session(id_, token, avatar, directory, idle, {idle.id: idle})
            self.sessions[id_] = session
            cached = self.idle_cache.get(avatar)
            if cached and cached.is_dir():
                # Immutable two-second, silent, avatar-specific video. Never
                # cache personalised voice/interaction, and expire URLs with
                # sessions even when they share these already rendered bytes.
                shutil.copytree(cached, idle.dir)
                idle.first_segment_ms = 0
                idle.ready.set()
                idle.done.set()
            else:
                self._start(session, idle, silence(), "idle")
            return session

    def job(self, session: Session, audio: bytes) -> Clip:
        with self.lock:
            if session.stop.is_set() or session.id not in self.sessions:
                raise RuntimeError("session_expired")
            if session.idle.failed:
                raise RuntimeError("adapter_failed")
            if not session.idle.done.is_set() or (session.active and session.active.is_alive()):
                raise RuntimeError("model_busy")
            if session.turns >= MAX_TURNS:
                raise RuntimeError("session_turn_limit")
            session.turns += 1
            id_ = secrets.token_urlsafe(12)
            clip = Clip(id_, session.dir / id_)
            session.clips[id_] = clip
            self._start(session, clip, audio, "speech")
            return clip

    def _start(self, session: Session, clip: Clip, audio: bytes, mode: str):
        session.active = threading.Thread(target=self.transcode, args=(session, clip, audio, mode),
                                          name=f"neural-{mode}", daemon=True)
        session.active.start()

    def url(self, session: Session, clip: Clip) -> str:
        return f"{self.settings.base_url}/hls/{session.token}/{clip.id}/index.m3u8"

    def transcode(self, session: Session, clip: Clip, audio: bytes, mode: str):
        cfg = self.settings
        begin = time.monotonic()
        model = mux = None
        wav = clip.dir / "input.wav"
        work = clip.dir / "worker-temp"
        try:
            if cfg.adapter is None or session.stop.is_set():
                raise RuntimeError("adapter unavailable")
            length = wav_seconds(audio)
            clip.dir.mkdir(mode=0o700)
            wav.write_bytes(audio)
            run_args = [*cfg.adapter.command, "--portrait", str(cfg.adapter.portraits[session.avatar]),
                        "--audio", str(wav), "--width", str(cfg.width), "--height", str(cfg.height),
                        "--fps", str(cfg.fps), "--device", cfg.adapter.device, "--mode", mode]
            # No shell, no request-supplied paths/commands, no child logs sent
            # to clients. Production operation assumes the reviewed adapter is
            # trusted and the workstation has no untrusted local peers.
            with tempfile.TemporaryFile() as logs:
                prerendered = cfg.adapter.idle_clips.get(session.avatar) if mode == "idle" else None
                if prerendered:
                    video_source = ["-stream_loop", "-1", "-i", str(prerendered)]
                else:
                    work.mkdir(mode=0o700)
                    env = {**os.environ, "TEMP": str(work), "TMP": str(work), "TMPDIR": str(work)}
                    model = sp.Popen(run_args, cwd=cfg.adapter.cwd, stdout=sp.PIPE,
                                     stderr=logs, stdin=sp.DEVNULL, env=env,
                                     start_new_session=os.name != "nt",
                                     creationflags=sp.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0)
                    video_source = [
                        "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{cfg.width}x{cfg.height}",
                        "-framerate", str(cfg.fps), "-i", "pipe:0",
                    ]
                try:
                    mux = sp.Popen([
                        cfg.ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-filter_threads", "1",
                        *video_source, "-i", str(wav), "-map", "0:v:0", "-map", "1:a:0", "-t", f"{length:.6f}",
                        *(["-vf", f"fps={cfg.fps},scale={cfg.width}:{cfg.height}:force_original_aspect_ratio=increase:flags=lanczos,"
                                  f"crop={cfg.width}:{cfg.height}:exact=1,setsar=1"] if prerendered else ["-vf", "setsar=1"]),
                        "-c:v", "libx264", "-threads:v", "2", "-preset", "veryfast", "-tune", "zerolatency",
                        "-profile:v", "baseline", "-pix_fmt", "yuv420p",
                        "-g", str(cfg.fps), "-keyint_min", str(cfg.fps), "-sc_threshold", "0",
                        "-force_key_frames", "expr:gte(t,n_forced*1)",
                        "-c:a", "aac", "-b:a", "80k", "-ar", "48000", "-ac", "1",
                        "-f", "hls", "-hls_time", str(SEGMENT_SECONDS), "-hls_playlist_type", "vod" if mode == "idle" else "event",
                        "-hls_list_size", "0", "-hls_flags", "independent_segments+temp_file",
                        "-hls_segment_filename", str(clip.dir / "segment-%06d.ts"), str(clip.playlist),
                    ], stdin=model.stdout if model else sp.DEVNULL, stdout=sp.DEVNULL, stderr=logs)
                finally:
                    # FFmpeg now owns its own copy of this pipe. Release even
                    # if starting FFmpeg threw, so the model cannot hang here.
                    if model:
                        model.stdout.close()
                count_min = 2 if length >= 2.0 else 1
                while mux.poll() is None:
                    if session.stop.wait(.04) or time.monotonic() - begin > cfg.run_timeout:
                        raise TimeoutError("neural adapter or encoder timed out")
                    manifest = clip.playlist.read_text("utf-8") if clip.playlist.exists() else ""
                    n_segments = manifest.count("#EXTINF:")
                    if n_segments and clip.first_segment_ms is None:
                        clip.first_segment_ms = round(1000 * (time.monotonic() - begin))
                    # Idle must be complete before a native looping player
                    # starts; playable speech can start while tail renders.
                    if mode == "speech" and n_segments >= count_min:
                        clip.ready.set()
                if model and model.poll() is None:
                    # Reader may exit on -t when the adapter emits a surplus
                    # frame. A compliant adapter ends within one frame.
                    model.wait(timeout=2)
                if mux.returncode or (model and model.returncode != 0):
                    raise RuntimeError(f"adapter or encoder returned an error")
                manifest = clip.playlist.read_text("utf-8")
                content_seconds = sum(float(n) for n in re.findall(r"#EXTINF:([\d.]+),", manifest))
                if not manifest.count("#EXTINF:") or "#EXT-X-ENDLIST" not in manifest or abs(content_seconds - length) > .16:
                    raise RuntimeError("model did not generate the expected A/V duration")
                if clip.first_segment_ms is None:
                    clip.first_segment_ms = round(1000 * (time.monotonic() - begin))
                clip.ready.set()
                if mode == "idle":
                    with self.lock:
                        if not session.stop.is_set() and session.avatar not in self.idle_cache:
                            cache = self.base / ("idle-cache-" + session.avatar)
                            cache.mkdir(mode=0o700)
                            for asset in clip.dir.iterdir():
                                if asset.suffix in (".m3u8", ".ts"):
                                    shutil.copy2(asset, cache / asset.name)
                            self.idle_cache[session.avatar] = cache
        except (OSError, RuntimeError, TimeoutError, ValueError, sp.SubprocessError) as error:
            clip.failed = True
            # Never include paths, raw text, tokens or user audio in logs.
            print(f"neural {mode} failed ({error.__class__.__name__}); check the local adapter/configuration",
                  file=sys.stderr, flush=True)
            clip.ready.set()
        finally:
            for proc, tree in ((mux, False), (model, True)):
                try:
                    terminate_owned(proc, tree=tree)
                except (OSError, sp.SubprocessError):
                    pass
            shutil.rmtree(work, ignore_errors=True)
            try:
                wav.unlink(missing_ok=True)
            except OSError:
                # The caller-selected Windows adapter may keep a handle open;
                # the session janitor will attempt removal again on expiry.
                pass
            if clip.failed:
                shutil.rmtree(clip.dir, ignore_errors=True)
            clip.done.set()
            if session.stop.is_set():
                shutil.rmtree(session.dir, ignore_errors=True)


class SecureLANServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 12

    def __init__(self, state: State):
        self.state = state
        cfg = state.settings
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.minimum_version = ssl.TLSVersion.TLSv1_2
        self.context.load_cert_chain(cfg.cert, cfg.key)
        super().__init__((cfg.bind, cfg.port), API)

    def get_request(self):
        # Keep a slow/invalid TLS handshake from blocking all other requests.
        sock, client = super().get_request()
        wrapped = self.context.wrap_socket(sock, server_side=True, do_handshake_on_connect=False)
        return wrapped, client

    def process_request_thread(self, request, client_address):
        request.settimeout(8)
        return super().process_request_thread(request, client_address)

    def handle_error(self, request, client_address):
        # Verify error paths through statuses, not URL-bearing tracebacks.
        return


class API(BaseHTTPRequestHandler):
    server_version = "TykhoNeural/0.1"
    sys_version = ""

    @property
    def cfg(self) -> Settings:
        return self.server.state.settings

    def log_message(self, _format, *args):
        # Access paths embed capability tokens. Do not retain them.
        return

    def _origin(self):
        return self.headers.get("Origin")

    def _cors(self):
        if self._origin() in self.cfg.origins:
            self.send_header("Access-Control-Allow-Origin", self._origin())
            self.send_header("Vary", "Origin")

    def _reply(self, status: int, data, mime: str = "application/json; charset=utf-8", head: bool = False):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if not head and self.command != "HEAD":
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ssl.SSLError):
                pass

    def _check_origin(self):
        if self._origin() is None or self._origin() in self.cfg.origins:
            return True
        self._reply(403, {"error": "origin_not_allowed"})
        return False

    def _auth(self):
        wanted = "Bearer " + self.cfg.pairing
        got = self.headers.get("Authorization", "")
        if hmac.compare_digest(wanted.encode(), got.encode()):
            return True
        self._reply(401, {"error": "pairing_required"})
        return False

    def _body(self, limit, content_types):
        if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() not in content_types:
            self._reply(415, {"error": "unsupported_media_type"})
            return None
        length = self.headers.get("Content-Length", "")
        if not length.isascii() or not length.isdecimal() or len(length) > 7:
            self._reply(411, {"error": "content_length_required"})
            return None
        if not 0 < int(length) <= limit:
            self._reply(413, {"error": "body_out_of_range"})
            return None
        data = self.rfile.read(int(length))
        if len(data) != int(length):
            self._reply(400, {"error": "truncated_body"})
            return None
        return data

    def _session(self, id_):
        state = self.server.state
        with state.lock:
            session = state.sessions.get(id_)
            if session and not session.stop.is_set():
                session.last_access = time.monotonic()
                return session
        self._reply(404, {"error": "session_expired"})
        return None

    def do_OPTIONS(self):
        if not self._check_origin():
            return
        if urlsplit(self.path).path not in ("/health", "/sessions") and not (
                API_PATH.fullmatch(self.path) or MEDIA_PATH.fullmatch(self.path)):
            self._reply(404, {"error": "not_found"})
            return
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Allow-Methods", "GET,HEAD,POST,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization,Content-Type,Range")
        if self._origin() in self.cfg.origins and self.headers.get("Access-Control-Request-Private-Network") == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "300")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self._get(head=True)

    def do_GET(self):
        self._get()

    def _get(self, head=False):
        if not self._check_origin():
            return
        state = self.server.state
        if self.path == "/health":
            adapter = self.cfg.adapter
            self._reply(200 if adapter else 503, {"ready": adapter is not None,
                        "device": adapter.device if adapter else None, "transport": "hls",
                        "mode": "fixture" if self.cfg.test_fixture else "neural"}, head=head)
            return
        media = MEDIA_PATH.fullmatch(self.path)
        if media:
            token, clip_id, filename = media.groups()
            with state.lock:
                session = next((s for s in state.sessions.values()
                                if hmac.compare_digest(s.token, token)), None)
                clip = session.clips.get(clip_id) if session and not session.stop.is_set() else None
                if session and clip:
                    session.last_access = time.monotonic()
            if not clip:
                self._reply(404, {"error": "not_found"}, head=head)
                return
            if clip.failed:
                self._reply(503, {"error": "adapter_failed"}, head=head)
                return
            try:
                data = (clip.dir / filename).read_bytes()
            except FileNotFoundError:
                self._reply(425 if not clip.done.is_set() else 404, {"error": "media_not_ready"}, head=head)
                return
            playlist = filename == "index.m3u8"
            if playlist:
                # A session playlist starts with this exact reply's first
                # sound, not near the live edge (which could skip its words).
                # MPEG-TS audio/video still share the same source timestamps.
                data = data.replace(b"#EXTM3U\n", b"#EXTM3U\n#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES\n", 1)
            mime = "application/vnd.apple.mpegurl" if playlist else "video/mp2t"
            self._reply(200, data, mime, head=head)
            return
        api = API_PATH.fullmatch(self.path)
        if api and not api[2]:
            if not self._auth():
                return
            session = self._session(api[1])
            if session:
                idle = session.idle
                status = "failed" if idle.failed else "live" if idle.done.is_set() else "warming"
                # An adapter could be reviewed but not operational. Only a
                # successfully encoded HLS head is called live.
                data = {"ready": status == "live", "state": status}
                if idle.first_segment_ms is not None:
                    data["firstSegmentMs"] = idle.first_segment_ms
                if idle.failed:
                    data["error"] = "adapter_failed"
                self._reply(200, data, head=head)
            return
        self._reply(404, {"error": "not_found"}, head=head)

    def do_POST(self):
        if not self._check_origin() or not self._auth():
            return
        state = self.server.state
        if self.path == "/sessions":
            if self.cfg.adapter is None:
                self._reply(503, {"error": "adapter_not_configured"})
                return
            data = self._body(160, {"application/json"})
            if data is None:
                return
            try:
                avatar = json.loads(data)["avatar"]
                if avatar not in AVATARS:
                    raise ValueError("unknown avatar")
            except (ValueError, KeyError, TypeError, UnicodeError):
                self._reply(400, {"error": "select_mira_or_marko"})
                return
            try:
                session = state.new(avatar)
            except RuntimeError as error:
                self._reply(409, {"error": str(error)})
                return
            self._reply(201, {"id": session.id, "playlistUrl": state.url(session, session.idle)})
            return
        api = API_PATH.fullmatch(self.path)
        if api and api[2]:
            session = self._session(api[1])
            if not session:
                return
            data = self._body(MAX_BODY, {"audio/wav", "audio/x-wav"})
            if data is None:
                return
            try:
                wav_seconds(data)
            except ValueError:
                self._reply(422, {"error": "expected_pcm16_mono_wav_16_to_48khz_up_to_12s"})
                return
            try:
                clip = state.job(session, data)
            except RuntimeError as error:
                self._reply(409, {"error": str(error)})
                return
            if not clip.ready.wait(self.cfg.ready_timeout) or session.stop.is_set():
                # Do not advertise a playable response after the client's
                # deadline. Drop expired work and let the app use Rocketbox.
                state.drop(session)
                self._reply(503, {"error": "avatar_not_ready_within_limit"})
                return
            if clip.failed:
                self._reply(503, {"error": "adapter_failed"})
                return
            self._reply(201, {"clipUrl": state.url(session, clip), "firstSegmentMs": clip.first_segment_ms})
            return
        self._reply(404, {"error": "not_found"})

    def do_DELETE(self):
        if not self._check_origin() or not self._auth():
            return
        api = API_PATH.fullmatch(self.path)
        if not api or api[2]:
            self._reply(404, {"error": "not_found"})
            return
        session = self._session(api[1])
        if session:
            self.server.state.drop(session)
            self._reply(204, b"")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path(__file__).with_name("config.local.json"))
    parser.add_argument("--check-config", action="store_true")
    args = parser.parse_args()
    state = None
    try:
        cfg = load_settings(args.config)
        if args.check_config:
            print("Configuration and FFmpeg validated." if cfg.adapter else "Transport configured; no avatar model enabled.")
            return 0
        state = State(cfg)
        with SecureLANServer(state) as server:
            print(f"Private neural endpoint: {cfg.base_url}", flush=True)
            print(f"Pairing code (do not share): {cfg.pairing}", flush=True)
            print(f"Adapter: {cfg.adapter.name} ({cfg.adapter.device})" if cfg.adapter else
                  "No reviewed avatar adapter supplied. Requests will fall back to Rocketbox.", flush=True)
            server.serve_forever(poll_interval=.25)
    except KeyboardInterrupt:
        return 0
    except (ValueError, OSError, TypeError, KeyError, sp.SubprocessError) as error:
        print(f"Neural startup refused: {error}", file=sys.stderr)
        return 2
    finally:
        if state is not None:
            state.close()


if __name__ == "__main__":
    raise SystemExit(main())
