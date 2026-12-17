#!/usr/bin/env python3
"""CPU HTTPS/HLS integration test; emits color cards, never a face/model demo."""
from __future__ import annotations

import argparse
from dataclasses import replace
import io
import json
import math
from pathlib import Path
import socket
import ssl
import struct
import subprocess as sp
import sys
import tempfile
import threading
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import wave

from neural_server import Adapter, Settings, SecureLANServer, State


def frame_fixture():
    p = argparse.ArgumentParser(description="Test-only geometric color bars (not a portrait adapter)")
    for k in ("portrait", "audio", "device", "mode"):
        p.add_argument("--" + k, required=True)
    for k in ("width", "height", "fps"):
        p.add_argument("--" + k, type=int, required=True)
    opt = p.parse_args(sys.argv[2:])
    with wave.open(opt.audio, "rb") as wav:
        frames = math.ceil(wav.getnframes() / wav.getframerate() * opt.fps)
    for i in range(frames):
        tones = (bytes((52, 4*i % 255, 138)), bytes((16, 105, (250-2*i) % 255)))
        row = tones[0] * (opt.width // 2) + tones[1] * (opt.width // 2)
        sys.stdout.buffer.write(row * opt.height)
    sys.stdout.buffer.flush()


def tone(duration=2.40):
    output = io.BytesIO()
    rate = 24_000
    pcm = (int(8000 * math.sin(2 * math.pi * 440 * t / rate)) for t in range(int(rate * duration)))
    with wave.open(output, "wb") as wav:
        wav.setparams((1,2,rate,0,"NONE","not compressed"))
        wav.writeframes(struct.pack(f"<{int(rate * duration)}h", *pcm))
    return output.getvalue()


def run():
    with tempfile.TemporaryDirectory(prefix="neural-transport-smoke-") as directory:
        root = Path(directory)
        cert = root / "localhost.pem"
        key = root / "localhost-key.pem"
        sp.run(["openssl", "req", "-x509", "-nodes", "-newkey", "rsa:2048", "-days", "1",
                "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                "-keyout", str(key), "-out", str(cert)], check=True,
                stdout=sp.DEVNULL, stderr=sp.DEVNULL)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        origin = "https://chorizokink-netizen.github.io"
        pairing = "local_test_only_neural_pairing_01"
        config = Settings("127.0.0.1", port, cert, key, frozenset((origin,)), pairing,
                          "ffmpeg", None, width=160, height=240, fps=24, test_fixture=True)
        adapter = Adapter([sys.executable, str(Path(__file__).absolute()), "--fixture"],
                          root, {"mira": cert, "marko": cert}, "TEST COLOR CARDS", "cpu")
        context = ssl.create_default_context(cafile=str(cert))

        def req(path, method="GET", data=None, add=None, status=200):
            url = path if path.startswith("https://") else config.base_url + path
            headers = {"Origin": origin}
            headers.update(add or {})
            request = Request(url, method=method, data=data, headers=headers)
            try:
                response = urlopen(request, context=context, timeout=15)
            except HTTPError as error:
                response = error
            with response as res:
                body = res.read()
                assert res.status == status, (res.status, status, path, body)
                return body, res.headers

        auth = {"Authorization": "Bearer " + pairing}
        create = {**auth, "Content-Type": "application/json"}
        state = State(config)
        server = SecureLANServer(state)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        try:
            not_ready, _ = req("/health", status=503)
            assert json.loads(not_ready)["ready"] is False
            req("/sessions", "POST", b'{"avatar":"mira"}', create, 503)
            req("/sessions", "POST", b'{"avatar":"mira"}',
                {"Origin": "https://foreign.example", **create}, 403)
            req("/sessions", "POST", b'{"avatar":"mira"}', {"Content-Type": "application/json"}, 401)
            options, headers = req("/sessions", "OPTIONS",
                                   add={"Access-Control-Request-Private-Network": "true"}, status=204)
            assert not options and headers["Access-Control-Allow-Origin"] == origin
            assert headers["Access-Control-Allow-Private-Network"] == "true"

            # A local test directly injects a fixture. No production config
            # or public CLI switch can select this renderer automatically.
            state.settings = replace(config, adapter=adapter)
            health, _ = req("/health")
            assert json.loads(health) == {"ready": True, "device": "cpu", "transport": "hls", "mode": "fixture"}
            start = time.monotonic()
            for avatar in ("mira", "marko"):
                session = json.loads(req("/sessions", "POST", json.dumps({"avatar": avatar}).encode(), create, 201)[0])
                id_, idle_url = session["id"], session["playlistUrl"]
                prefix = "/sessions/" + id_
                req("/sessions", "POST", b'{"avatar":"marko"}', create, 409)
                for _ in range(120):
                    status = json.loads(req(prefix, add=auth)[0])
                    if status["state"] == "failed":
                        raise AssertionError(status)
                    if status["ready"]:
                        break
                    time.sleep(.025)
                else:
                    raise AssertionError("idle failed to publish")
                manifest, headers = req(idle_url)
                assert headers.get_content_type() == "application/vnd.apple.mpegurl"
                assert b"#EXT-X-INDEPENDENT-SEGMENTS" in manifest and b"#EXT-X-ENDLIST" in manifest
                assert b"#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES" in manifest
                assert manifest.count(b"#EXTINF:") == 2
                req(prefix + "/audio", "POST", b"no wave", {**auth, "Content-Type": "audio/wav"}, 422)
                req(prefix + "/audio", "POST", b"bad", {**auth, "Content-Type": "image/png"}, 415)

                speech = json.loads(req(prefix + "/audio", "POST", tone(),
                                        {**auth, "Content-Type": "audio/wav"}, 201)[0])
                assert isinstance(speech["firstSegmentMs"], int) and speech["firstSegmentMs"] < 3000
                clip = speech["clipUrl"]
                for _ in range(120):
                    reply, _ = req(clip)
                    if b"#EXT-X-ENDLIST" in reply:
                        break
                    time.sleep(.025)
                else:
                    raise AssertionError("finite speech playlist did not end")
                assert reply.count(b"#EXTINF:") == 3 and b"#EXT-X-PLAYLIST-TYPE:EVENT" in reply
                segment_base = clip.rsplit("/", 1)[0] + "/"
                segments = [line.decode() for line in reply.splitlines() if not line.startswith(b"#")]
                local = root / "received.ts"
                local.write_bytes(b"".join(req(segment_base + seg)[0] for seg in segments))
                probe = json.loads(sp.check_output(["ffprobe", "-v", "error", "-show_streams",
                                                   "-show_format", "-of", "json", str(local)]))
                info = {stream["codec_type"]: stream for stream in probe["streams"]}
                assert info["video"]["codec_name"] == "h264" and info["audio"]["codec_name"] == "aac"
                assert (info["video"]["width"], info["video"]["height"]) == (160,240)
                assert 2.35 < float(probe["format"]["duration"]) < 2.50
                output_pcm = sp.check_output(["ffmpeg","-v","error","-i",str(local),"-vn",
                                              "-f","s16le","-ar","24000","-ac","1","pipe:1"])
                samples = struct.unpack(f"<{len(output_pcm)//2}h",output_pcm)[3000:27000]
                # Detect source 440 Hz after exact mux/resample, not just an AAC track.
                rising = sum(a <= 0 < b for a,b in zip(samples,samples[1:]))
                assert 437 <= rising <= 443 and max(samples) > 4000, (rising,max(samples))
                assert float(info["audio"]["start_time"]) - float(info["video"]["start_time"]) < .06
                req(segment_base + "input.wav", status=404)
                req(prefix, "DELETE", add=auth, status=204)
                req(clip, status=404)
                print(f"{avatar}: HTTPS, {len(segments)} native HLS segments, H.264/AAC, exact 440 Hz test input; "
                      f"first segment {speech['firstSegmentMs']} ms (CPU color-card fixture only)")
            check = json.loads(req("/sessions", "POST", b'{"avatar":"mira"}', create, 201)[0])
            reused = json.loads(req("/sessions/" + check["id"], add=auth)[0])
            assert reused == {"ready": True, "state": "live", "firstSegmentMs": 0}
            req("/sessions/" + check["id"], "DELETE", add=auth, status=204)
            print(f"PASS: TLS/certificate, CORS/PNA, unauthorized/disabled refusal, two avatars, "
                  f"idle reuse and media expiry ({time.monotonic()-start:.2f} s).")
        finally:
            server.shutdown()
            server.server_close()
            worker.join()
            state.close()


if __name__ == "__main__":
    if len(sys.argv)>1 and sys.argv[1]=="--fixture":
        frame_fixture()
    else:
        run()
