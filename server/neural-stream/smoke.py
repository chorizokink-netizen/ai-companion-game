"""Loopback integration: real DTLS/SRTP/VP8 or H.264 receive, no WAN or physical device."""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import runpy
import secrets
import socket
import sys
import time
from pathlib import Path

import aiohttp
import aioice.ice
import numpy as np
from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from roster import CHARACTERS

HERE = Path(__file__).resolve().parent
ORIGIN = "https://chorizokink-netizen.github.io"


def only_loopback_ice():
    # Test fixture only: never enumerate real adapters or allocate a non-loopback ICE socket.
    aioice.ice.get_host_addresses = lambda **_options: ["127.0.0.1"]


def loopback_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


async def until(predicate, seconds=6):
    end = time.monotonic() + seconds
    while not predicate():
        if time.monotonic() >= end:
            raise TimeoutError("Expected peer state, frame or event did not arrive")
        await asyncio.sleep(.02)


async def read_ready(stream):
    while line := await stream.readline():
        try:
            event = json.loads(line)
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue  # Native GPU dependencies can print startup diagnostics.
        if isinstance(event, dict) and event.get("type") == "neural:ready":
            return event
    raise RuntimeError("The server exited before announcing readiness")


async def main(actual, ampixa=False):
    only_loopback_ice()
    token = secrets.token_urlsafe(32)
    port = loopback_port()
    root = f"http://127.0.0.1:{port}"
    env = {k: v for k, v in os.environ.items() if not k.startswith("NEURAL_")}
    env["NEURAL_TOKEN"] = token
    if ampixa:
        env["NEURAL_ADAPTER"] = "ampixa_adapter:create"
        env["NEURAL_PIPER_MODEL"] = str(HERE / "models/piper/uk_UA-ukrainian_tts-medium-q8.onnx")
        env["NEURAL_PIPER_CONFIG"] = str(HERE / "models/piper/uk_UA-ukrainian_tts-medium.onnx.json")
        from portrait_pack import ENV_IDS, ENV_PACK
        for key in ("NEURAL_VIDEO_HEIGHT", ENV_PACK, *ENV_IDS.values()):
            if key in os.environ:
                env[key] = os.environ[key]
    if not actual:
        env["NEURAL_TEST_TONE"] = "1"
    server = await asyncio.create_subprocess_exec(
        sys.executable, "-u", str(HERE / "smoke.py"), "--serve-fixture", str(port),
        env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
    )
    peers = []
    collectors = set()
    try:
        mode = "neural" if ampixa else "stub"
        boot = await asyncio.wait_for(read_ready(server.stdout), 900 if ampixa else 25)
        assert boot == {"type": "neural:ready", "mode": mode, "testTone": not actual}
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=7)) as session:
            for _ in range(50):
                try:
                    async with session.get(root + "/health") as reply:
                        assert await reply.json() == {"ok": True}
                        break
                except aiohttp.ClientConnectorError:
                    await asyncio.sleep(.04)
            else:
                raise TimeoutError("Health did not open")
            public = {"Origin": ORIGIN}
            auth = {"Origin": ORIGIN, "Authorization": "Bearer " + token}
            async with session.options(root + "/api/neural/offer", headers=public) as reply:
                assert reply.status == 204 and reply.headers["Access-Control-Allow-Origin"] == ORIGIN
            async with session.post(root + "/api/neural/offer", headers=public, json={}) as reply:
                assert reply.status == 401 and reply.headers["Access-Control-Allow-Origin"] == ORIGIN
            async with session.get(root + "/health", headers={"Origin": "https://invalid.example"}) as reply:
                assert reply.status == 403 and "Access-Control-Allow-Origin" not in reply.headers
            if "mark" not in CHARACTERS:
                disabled = {"type": "offer", "character": "mark",
                            "sdp": "v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=video 9 UDP/TLS/RTP/SAVPF 96"}
                async with session.post(root + "/api/neural/offer", headers=auth, json=disabled) as reply:
                    assert reply.status == 400
            results = []
            expected = {}
            if ampixa:
                from io import BytesIO
                from PIL import Image
                from portrait_pack import load_selected_portraits
                ids = {actor: env[var] for actor, var in ENV_IDS.items() if actor in CHARACTERS and env.get(var)}
                for actor, (name, data) in load_selected_portraits(env.get(ENV_PACK), ids).items():
                    with Image.open(BytesIO(data)) as still:
                        expected[actor] = name, np.asarray(still.resize((90, 160), Image.Resampling.BOX), dtype=np.int16)
            for character in CHARACTERS:
                peer = RTCPeerConnection(configuration=RTCConfiguration(iceServers=[]))
                peers.append(peer)
                peer.addTransceiver("audio", direction="recvonly")
                peer.addTransceiver("video", direction="recvonly")
                channel = peer.createDataChannel("neural-events")
                hits = {}
                idle_frames = []
                messages = []

                @channel.on("message")
                def receive(data):
                    if isinstance(data, str):
                        messages.append(json.loads(data))

                @peer.on("track")
                def track(thing):
                    async def consume():
                        while True:
                            frame = await thing.recv()
                            stamp = time.monotonic()
                            if thing.kind == "video":
                                rgb = frame.to_ndarray(format="rgb24")
                                if ampixa:
                                    y, x = rgb.shape[:2]
                                    if x * 16 == y * 9:
                                        hits["videoSize"] = [x, y]
                                    if character in expected and "portraitError" not in hits:
                                        # Verify the received idle image is the requested portrait,
                                        # not just that somebody's face stream decoded.
                                        sample = np.asarray(Image.fromarray(rgb).resize((90, 160), Image.Resampling.BOX), dtype=np.int16)
                                        hits["portraitError"] = float(np.mean(np.abs(sample - expected[character][1])))
                                    small = rgb[y//5:3*y//5:2, x//4:3*x//4:2].astype(np.int16)
                                    if len(idle_frames) < 6:
                                        idle_frames.append(small)
                                        if len(idle_frames) < 6:
                                            continue
                                    delta = np.abs(small - idle_frames[-1])
                                    speaking = np.mean(np.max(delta, axis=2) > 18) > .018
                                else:
                                    median = np.median(rgb[:18, :18], axis=(0, 1))
                                    speaking = median[1] > 170 and median[2] > 130 and median[0] < 80
                                if speaking and "sent" in hits:
                                    hits.setdefault("visibleSpeech", stamp)
                                else:
                                    hits.setdefault("idleVideo", stamp)
                            else:
                                loudness = np.max(np.abs(frame.to_ndarray().astype(np.int32)))
                                if loudness >= 100:
                                    hits.setdefault("audibleSpeech", stamp)
                                else:
                                    hits.setdefault("idleAudio", stamp)
                    task = asyncio.create_task(consume())
                    collectors.add(task)

                await peer.setLocalDescription(await peer.createOffer())
                async with session.post(root + "/api/neural/offer", headers=auth, json={
                    "type": peer.localDescription.type, "sdp": peer.localDescription.sdp, "character": character,
                }) as reply:
                    payload = await reply.json()
                    assert reply.status == 200 and payload["mode"] == mode, payload
                await peer.setRemoteDescription(RTCSessionDescription(sdp=payload["sdp"], type=payload["type"]))
                await until(lambda: peer.connectionState == "connected" and channel.readyState == "open")
                await until(lambda: "idleVideo" in hits and "idleAudio" in hits)
                if ampixa:
                    assert hits.get("videoSize"), "Ampixa WebRTC frame is not 9:16"
                    if character in expected:
                        assert hits.get("portraitError", 255) < 12, "WebRTC did not show the requested portrait"
                uid = secrets.token_urlsafe(12)
                sent = hits["sent"] = time.monotonic()
                phrase = "Привіт, як ти сьогодні?" if character == "mira" else "Радий чути тебе сьогодні."
                async with session.post(root + "/api/neural/speak", headers=auth, json={
                    "text": phrase, "character": character, "sessionId": payload["sessionId"],
                    "utteranceId": uid, "language": "uk",
                }) as reply:
                    accepted = await reply.json()
                    assert reply.status == 200 and accepted["accepted"] and accepted["id"] == uid, accepted
                    assert accepted["durationMs"] > 0
                await until(lambda: "visibleSpeech" in hits and "audibleSpeech" in hits and
                            any(m.get("type") == "neural:first-frame" for m in messages))
                measured = next(m for m in messages if m["type"] == "neural:first-frame" and m["id"] == uid)
                assert measured["synthesisToFirstFrameMs"] >= accepted["synthesisToFirstFrameMs"]
                hits.pop("idleVideo", None)
                hits.pop("idleAudio", None)
                async with session.post(root + "/api/neural/cancel", headers=auth, json={
                    "sessionId": payload["sessionId"], "utteranceId": uid,
                }) as reply:
                    assert reply.status == 200
                await until(lambda: "idleVideo" in hits and "idleAudio" in hits)
                results.append({
                    "character": character, "durationMs": accepted["durationMs"],
                    **({"videoSize": hits["videoSize"]} if ampixa else {}),
                    **({"portraitId": expected[character][0], "portraitMeanPixelError":
                        round(hits["portraitError"], 2)} if character in expected else {}),
                    "synthesisToPreparedFrameMs": accepted["synthesisToFirstFrameMs"],
                    "synthesisToServerFirstFrameMs": measured["synthesisToFirstFrameMs"],
                    "requestToDecodedFirstFrameMs": round((hits["visibleSpeech"] - sent) * 1000),
                    "requestToDecodedAudioMs": round((hits["audibleSpeech"] - sent) * 1000),
                })
                await peer.close()
            print(json.dumps({"mode": "Ampixa TensorRT + Piper ONNX" if ampixa else
                              ("Piper ONNX on CPU" if actual else "deterministic test tone"),
                              "transport": "loopback WebRTC", "results": results}, ensure_ascii=False))
    finally:
        for task in collectors:
            task.cancel()
        await asyncio.gather(*collectors, return_exceptions=True)
        for peer in peers:
            await peer.close()
        if server.returncode is None:
            server.terminate()
        _, errors = await server.communicate()
        if errors:
            print(errors.decode("utf-8", errors="replace"), file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--actual", action="store_true", help="use repository Piper weights instead of test tone")
    parser.add_argument("--ampixa", action="store_true", help="use real resident Ampixa plus Piper")
    parser.add_argument("--serve-fixture", type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.serve_fixture is not None:
        only_loopback_ice()
        sys.argv = [str(HERE / "app.py"), "--port", str(args.serve_fixture)]
        runpy.run_path(sys.argv[0], run_name="__main__")
    else:
        asyncio.run(main(args.actual or args.ampixa, args.ampixa))
