"""Authenticated, bounded WebRTC bridge. The HTTP listener is loopback-only."""
from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import math
import os
import re
import secrets
import time
from fractions import Fraction
from urllib.parse import urlsplit

import av
import numpy as np
from aiohttp import web
from aiortc import MediaStreamTrack, RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription

from media_pipeline import AUDIO_RATE, FPS, Piper, SpeechJob, VOWELS, load_adapter, validate_frame
from roster import CHARACTERS

PAGES_ORIGIN = "https://chorizokink-netizen.github.io"
DEV_ORIGINS = {"http://127.0.0.1:5173", "http://localhost:5173"}
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{36,128}\Z")
ID_RE = re.compile(r"[A-Za-z0-9_-]{12,64}\Z")
MAX_PEERS = 2
SAMPLE_BLOCK = 960  # exactly 20 ms at 48 kHz
STATE = web.AppKey("state")


def event(entry):
    print(json.dumps(entry, ensure_ascii=False, separators=(",", ":")), flush=True)


class FixturePiper:
    """Explicit test-only source; no microphone/file/audio service dependency."""

    def warm(self):
        pass

    def synthesize(self, text, character):
        t = np.arange(round(.80 * AUDIO_RATE)) / AUDIO_RATE
        gain = (.14 + .14 * np.sin(2 * np.pi * 4 * t) ** 2) * np.minimum(1, t / .035)
        tone = np.sin(2 * np.pi * (390 if character == "mira" else 270) * t)
        return np.round(gain * tone * 32767).astype(np.int16)


class Clock:
    def __init__(self, ticks_per_second):
        self.rate = ticks_per_second
        self.origin = None
        self.next_index = 0

    async def tick(self):
        now = time.monotonic()
        if self.origin is None:
            self.origin = now
        index = max(self.next_index, math.floor((now - self.origin) * self.rate))
        due = self.origin + index / self.rate
        if due > now:
            await asyncio.sleep(due - now)
        self.next_index = index + 1
        return index, due


class Video(MediaStreamTrack):
    kind = "video"

    def __init__(self, peer):
        super().__init__()
        self.peer = peer
        self.clock = Clock(FPS)

    async def recv(self):
        index, due = await self.clock.tick()
        rgb = self.peer.idle
        job = self.peer.job
        if job is not None and job.play_at is not None and not job.cancel.is_set():
            position = due - job.play_at
            if job.failed and not self.peer.error_reported:
                self.peer.error_reported = True
                self.peer.notify({"type": "neural:error", "id": job.uid, "code": "render"})
                job.stop()
            elif 0 <= position < job.duration:
                picture = job.frame(math.floor(position * FPS))
                if picture is not None:
                    rgb = picture
                    if job.emitted_ms is None:
                        job.emitted_ms = round((time.monotonic() - job.started) * 1000)
                        data = {
                            "type": "neural:first-frame",
                            "id": job.uid,
                            "synthesisToFirstFrameMs": job.emitted_ms,
                            "mode": self.peer.mode,
                        }
                        self.peer.notify(data)
                        event(data)
            elif position >= job.duration:
                job.stop()
        frame = av.VideoFrame.from_ndarray(rgb, format="rgb24")
        frame.pts = index * (90000 // FPS)
        frame.time_base = Fraction(1, 90000)
        return frame


class Audio(MediaStreamTrack):
    kind = "audio"

    def __init__(self, peer):
        super().__init__()
        self.peer = peer
        self.clock = Clock(AUDIO_RATE // SAMPLE_BLOCK)

    async def recv(self):
        index, due = await self.clock.tick()
        samples = np.zeros(SAMPLE_BLOCK, dtype=np.int16)
        job = self.peer.job
        if job is not None and job.play_at is not None and not job.cancel.is_set() and not job.failed:
            start = round((due - job.play_at) * AUDIO_RATE)
            low = max(0, start)
            high = min(len(job.audio), start + SAMPLE_BLOCK)
            if high > low:
                samples[low - start : high - start] = job.audio[low:high]
        frame = av.AudioFrame.from_ndarray(samples[None, :], format="s16", layout="mono")
        frame.sample_rate = AUDIO_RATE
        frame.pts = index * SAMPLE_BLOCK
        frame.time_base = Fraction(1, AUDIO_RATE)
        return frame


class Peer:
    def __init__(self, connection, character, state):
        self.id = secrets.token_urlsafe(18)
        self.connection = connection
        self.character = character
        self.state = state
        self.mode = state.mode
        self.idle = state.idles[character]
        self.channel = None
        self.job = None
        self.error_reported = False
        self.created = time.monotonic()
        self.closed = False

        @connection.on("datachannel")
        def receive(channel):
            if channel.label == "neural-events" and self.channel is None:
                self.channel = channel
            else:
                channel.close()

        @connection.on("connectionstatechange")
        async def changed():
            if connection.connectionState in {"failed", "closed"}:
                await self.close()

    def notify(self, message):
        if self.channel is not None and self.channel.readyState == "open":
            try:
                self.channel.send(json.dumps(message, separators=(",", ":")))
            except (ValueError, RuntimeError):
                pass

    def cancel(self):
        if self.job is not None:
            self.job.stop()
            if not self.job.ready.done():
                self.job.ready.set_result(False)

    async def close(self):
        if self.closed:
            return
        self.closed = True
        self.state.peers.pop(self.id, None)
        self.cancel()
        await self.connection.close()


class Server:
    def __init__(self, token, test_tone):
        self.token = token
        self.test_tone = test_tone
        self.origins = {PAGES_ORIGIN, *DEV_ORIGINS}
        extra = os.environ.get("NEURAL_EXTRA_ORIGIN")
        if extra:
            parsed = urlsplit(extra)
            if not (
                parsed.scheme in {"http", "https"} and parsed.hostname and not parsed.username
                and not parsed.password and not (parsed.path or parsed.query or parsed.fragment)
                and "*" not in extra
            ):
                raise ValueError("NEURAL_EXTRA_ORIGIN must be one exact origin, without paths or wildcards")
            self.origins.add(extra)
        self.peers = {}
        self.current_job = None
        self.last_offer = 0.0
        self.piper = None
        self.adapter = None
        self.mode = None
        self.idles = {}
        self.sweeper = None

    def initialize(self):
        self.piper = FixturePiper() if self.test_tone else Piper()
        self.adapter, self.mode = load_adapter()
        if self.test_tone and self.mode != "stub":
            raise ValueError("Test tone is only supported by the stub")
        self.idles = {c: validate_frame(self.adapter.idle_frame(c)) for c in CHARACTERS}
        self.piper.warm()

    def ice(self):
        candidates = []
        stun = os.environ.get("NEURAL_STUN_URL", "")
        if stun:
            if not stun.startswith("stun:"):
                raise ValueError("NEURAL_STUN_URL must start with stun:")
            candidates.append(RTCIceServer(stun))
        turn = os.environ.get("NEURAL_TURN_URL", "")
        if turn:
            username = os.environ.get("NEURAL_TURN_USERNAME")
            credential = os.environ.get("NEURAL_TURN_PASSWORD")
            if not turn.startswith(("turn:", "turns:")) or not username or not credential:
                raise ValueError("NEURAL_TURN_URL requires a TURN URL, username and password")
            candidates.append(RTCIceServer(turn, username=username, credential=credential))
        return RTCConfiguration(iceServers=candidates)

    async def reap(self):
        while True:
            await asyncio.sleep(10)
            now = time.monotonic()
            for peer in list(self.peers.values()):
                state = peer.connection.connectionState
                if state in {"closed", "failed"} or (state != "connected" and now - peer.created > 20):
                    await peer.close()


def error(status, code):
    return web.json_response({"error": code}, status=status)


@web.middleware
async def shield(request, handler):
    state = request.app[STATE]
    origin = request.headers.get("Origin")
    if origin is not None and origin not in state.origins:
        return error(403, "origin")
    if request.method == "OPTIONS":
        if request.path not in {"/health", "/api/neural/offer", "/api/neural/speak", "/api/neural/cancel"}:
            return error(404, "route")
        response = web.Response(status=204)
    else:
        supplied = request.headers.get("Authorization", "")
        rejected = request.path.startswith("/api/neural/") and (
            not supplied.startswith("Bearer ") or not hmac.compare_digest(
                state.token.encode("ascii"), supplied[7:].encode("utf-8")
            )
        )
        if rejected:
            response = error(401, "pairing")
        else:
            try:
                response = await handler(request)
            except web.HTTPException as exc:
                response = error(exc.status, "request")
            except Exception as exc:
                event({"type": "neural:error", "code": type(exc).__name__})
                response = error(503, "internal")
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    if origin:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin, Access-Control-Request-Private-Network"
        response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        if request.headers.get("Access-Control-Request-Private-Network") == "true":
            response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


async def parse(request):
    if request.content_type != "application/json":
        raise web.HTTPUnsupportedMediaType()
    try:
        payload = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise web.HTTPBadRequest() from exc
    if not isinstance(payload, dict):
        raise web.HTTPBadRequest()
    return payload


async def offer(request):
    state = request.app[STATE]
    data = await parse(request)
    sdp, character = data.get("sdp"), data.get("character")
    if (
        data.get("type") != "offer" or not isinstance(character, str) or character not in CHARACTERS
        or not isinstance(sdp, str) or not 1 <= len(sdp) <= 46000
        or sdp.count("\nm=") > 3 or "\nm=audio " not in sdp or "\nm=video " not in sdp
    ):
        return error(400, "offer")
    # Keep manual reconnects responsive but prevent unbounded peer creation.
    now = time.monotonic()
    if now - state.last_offer < .25 or len(state.peers) >= MAX_PEERS:
        return error(429, "peers")
    state.last_offer = now
    rtc = RTCPeerConnection(configuration=state.ice())
    peer = Peer(rtc, character, state)
    state.peers[peer.id] = peer
    phase = "remote_description"
    try:
        # Remote transceivers already exist by kind; addTrack attaches our senders to them.
        await rtc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type="offer"))
        phase = "tracks"
        rtc.addTrack(Audio(peer))
        rtc.addTrack(Video(peer))
        phase = "answer"
        answer = await rtc.createAnswer()
        phase = "ice_gathering"
        await asyncio.wait_for(rtc.setLocalDescription(answer), 12)
    except Exception as exc:
        event({"type": "neural:offer-error", "phase": phase, "code": type(exc).__name__})
        await peer.close()
        return error(422, "rtc")
    local = rtc.localDescription
    return web.json_response({"type": local.type, "sdp": local.sdp, "sessionId": peer.id, "mode": peer.mode})


def locate(state, data):
    pid = data.get("sessionId")
    if isinstance(pid, str):
        return state.peers.get(pid)
    if pid is None and len(state.peers) == 1:
        return next(iter(state.peers.values()))
    return None


async def speak(request):
    state = request.app[STATE]
    data = await parse(request)
    peer = locate(state, data)
    if peer is None or peer.connection.connectionState != "connected":
        return error(409, "peer")
    text, character, language = data.get("text"), data.get("character"), data.get("language")
    if (
        character != peer.character or not isinstance(text, str) or not 1 <= len(text.strip()) <= 420
        or not VOWELS.search(text)
        or (language is not None and (not isinstance(language, str) or language.lower() not in {"uk", "uk-ua"}))
    ):
        return error(422, "speech")
    uid = data.get("utteranceId")
    if uid is not None and (not isinstance(uid, str) or not ID_RE.fullmatch(uid)):
        return error(422, "utterance")
    active = state.current_job
    now = time.monotonic()
    if active is not None and (
        not active.done.is_set() or (not active.cancel.is_set() and active.play_at and now < active.play_at + active.duration)
    ):
        return error(409, "busy")
    job = SpeechJob(
        uid or secrets.token_urlsafe(12), asyncio.get_running_loop(), state.piper, state.adapter,
        character, state.mode, text.strip(), peer.idle.shape,
    )
    state.current_job = peer.job = job
    peer.error_reported = False
    job.start()
    try:
        ready = await asyncio.wait_for(asyncio.shield(job.ready), 5)
    except asyncio.TimeoutError:
        job.stop()
        return error(504, "renderer_timeout")
    except asyncio.CancelledError:
        job.stop()
        raise
    if not ready or job.cancel.is_set() or peer.closed:
        job.stop()
        return error(503, "renderer")
    job.play_at = time.monotonic() + .06
    return web.json_response({
        "accepted": True, "id": job.uid, "durationMs": round(job.duration * 1000),
        "synthesisToFirstFrameMs": job.first_frame_ms, "mode": state.mode,
    })


async def cancel(request):
    state = request.app[STATE]
    data = await parse(request)
    peer = locate(state, data)
    if peer is None:
        return error(404, "peer")
    uid = data.get("utteranceId")
    if uid is None or (peer.job is not None and uid == peer.job.uid):
        peer.cancel()
    return web.json_response({"accepted": True})


async def health(_request):
    return web.json_response({"ok": True})


async def startup(app):
    state = app[STATE]
    await asyncio.to_thread(state.initialize)
    state.ice()  # Reject bad operator configuration before advertising readiness.
    state.sweeper = asyncio.create_task(state.reap())
    event({"type": "neural:ready", "mode": state.mode, "testTone": state.test_tone})


async def shutdown(app):
    state = app[STATE]
    if state.sweeper is not None:
        state.sweeper.cancel()
        await asyncio.gather(state.sweeper, return_exceptions=True)
    await asyncio.gather(*(peer.close() for peer in tuple(state.peers.values())), return_exceptions=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("NEURAL_PORT", "8765")))
    options = parser.parse_args()
    token = os.environ.get("NEURAL_TOKEN", "")
    if not TOKEN_RE.fullmatch(token):
        parser.error("Use start-neural-stream.bat or provide a secure random NEURAL_TOKEN of 36–128 URL-safe characters")
    state = Server(token, os.environ.get("NEURAL_TEST_TONE") == "1")
    app = web.Application(client_max_size=50 * 1024, middlewares=[shield])
    app[STATE] = state
    app.router.add_get("/health", health)
    app.router.add_post("/api/neural/offer", offer)
    app.router.add_post("/api/neural/speak", speak)
    app.router.add_post("/api/neural/cancel", cancel)
    app.on_startup.append(startup)
    app.on_shutdown.append(shutdown)
    web.run_app(app, host="127.0.0.1", port=options.port, access_log=None, print=None)


if __name__ == "__main__":
    main()
