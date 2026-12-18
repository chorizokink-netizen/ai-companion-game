"""Generate and validate the six fictional 9:16 review samples on the Windows RTX host."""
import argparse
from fractions import Fraction
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time

LINES = {
    "mira": "Привіт! Як добре, що ти зателефонував. Я щойно зробила чай і сіла біля вікна. Тут тихо, можна нікуди не поспішати. Розкажи, як минув твій день?",
    "mark": "Привіт! Радий тебе бачити. Я щойно зробив чай. Тут тихо, можна нікуди не поспішати. Як минув твій день?",
}
PACKS = (("mira-1", "marko-1"), ("mira-2", "marko-2"), ("mira-3", "marko-3"))


def run():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--server", required=True, type=Path)
    p.add_argument("--out", type=Path, default=Path(__file__).parent)
    args = p.parse_args()
    server, out = args.server.resolve(), args.out.resolve()
    sys.path.insert(0, str(server))
    os.environ["AMPIXA_TH_WEIGHTS"] = str(server / "models" / "ampixa")
    os.environ["NEURAL_PIPER_MODEL"] = str(server / "models" / "piper" / "uk_UA-ukrainian_tts-medium-q8.onnx")
    os.environ["NEURAL_PIPER_CONFIG"] = str(server / "models" / "piper" / "uk_UA-ukrainian_tts-medium.onnx.json")
    os.environ["NEURAL_VIDEO_HEIGHT"] = "640"
    os.environ.pop("NEURAL_TEST_TONE", None)
    import av
    import cv2
    from PIL import Image
    import mediapipe as mp
    import numpy as np
    from scipy.signal import correlate, correlation_lags
    from media_pipeline import Piper, AUDIO_RATE, FPS
    from ampixa_adapter import Adapter

    pack = out / "portraits"
    (out / "frames").mkdir(parents=True, exist_ok=True)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    piper = Piper()
    piper.warm()
    pcm = {}
    for actor, line in LINES.items():
        speech = piper.synthesize(line, actor)
        size = len(speech) / AUDIO_RATE
        if size > 14.7:
            raise ValueError(f"{actor} speech too long: {size:.3f}s")
        tail = max(.25, 10.1 - size - .16)
        pcm[actor] = np.pad(speech, (round(.16 * AUDIO_RATE), round(tail * AUDIO_RATE)))

    opts = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(server / "models/ampixa/common/face_landmarker.task")),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        output_face_blendshapes=True,
        output_facial_transformation_matrixes=True,
    )
    records = []
    with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as detector:
        for mira, mark in PACKS:
            adapter = Adapter(portrait_pack=pack, portrait_ids={"mira": mira, "mark": mark})
            adapter.warm()
            for actor, ident in (("mira", mira), ("mark", mark)):
                dst = out / "clips" / (ident + ".mp4")
                audio = pcm[actor]
                n_expected = math.ceil(len(audio) * FPS / AUDIO_RATE)
                t0 = time.perf_counter()
                n = 0
                with av.open(str(dst), "w", options={"movflags": "+faststart"}) as mux:
                    v = mux.add_stream("libx264", rate=FPS, options={"preset": "fast", "crf": "17"})
                    v.width, v.height, v.pix_fmt = 360, 640, "yuv420p"
                    a = mux.add_stream("aac", rate=AUDIO_RATE)
                    a.layout, a.bit_rate = "mono", 96000

                    def audio_slice(start, end):
                        frame = av.AudioFrame.from_ndarray(audio[None, start:end].copy(), format="s16", layout="mono")
                        frame.sample_rate = AUDIO_RATE
                        frame.pts = start
                        frame.time_base = Fraction(1, AUDIO_RATE)
                        mux.mux(a.encode(frame))

                    a_start = 0
                    for n, rgb in enumerate(adapter.render(audio, AUDIO_RATE, actor, FPS), 1):
                        assert rgb.shape == (640, 360, 3)
                        vf = av.VideoFrame.from_ndarray(np.ascontiguousarray(rgb), format="rgb24")
                        vf.pts = n - 1
                        vf.time_base = Fraction(1, FPS)
                        mux.mux(v.encode(vf))
                        while a_start < min(len(audio), n * AUDIO_RATE // FPS):
                            end = min(len(audio), a_start + 1024)
                            audio_slice(a_start, end)
                            a_start = end
                    mux.mux(v.encode(None))
                    mux.mux(a.encode(None))
                render_seconds = round(time.perf_counter() - t0, 3)
                assert n == n_expected

                measurements, decoded = [], []
                with av.open(str(dst)) as media:
                    stream = media.streams.video[0]
                    assert (stream.codec_context.name, stream.width, stream.height, stream.average_rate) == ("h264", 360, 640, FPS)
                    for frame in media.decode(video=0):
                        rgb = frame.to_ndarray(format="rgb24")
                        decoded.append(rgb)
                        info = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
                        if not info.face_landmarks:
                            continue
                        blend = {item.category_name: item.score for item in info.face_blendshapes[0]}
                        mat = info.facial_transformation_matrixes[0]
                        yaw = math.degrees(math.atan2(mat[0, 2], mat[2, 2]))
                        landmarks = info.face_landmarks[0]
                        ys = [pt.y for pt in landmarks]
                        # Check frame fill, not just container resolution.
                        border = min(float(rgb[:4].mean()), float(rgb[-4:].mean()), float(rgb[:, :4].mean()), float(rgb[:, -4:].mean()))
                        measurements.append((len(decoded)-1, blend["jawOpen"], min(blend["eyeBlinkLeft"], blend["eyeBlinkRight"]), yaw, max(ys)-min(ys), border))
                assert len(decoded) == n_expected and len(measurements) >= len(decoded)*.95
                with av.open(str(dst)) as media:
                    assert media.streams.audio[0].codec_context.name == "aac"
                    wave = np.concatenate([f.to_ndarray().reshape(-1) for f in media.decode(audio=0)]).astype(np.float64)
                duration = len(decoded)/FPS
                assert 10 <= duration <= 15 and abs(len(wave)/AUDIO_RATE-duration) < .07
                clip = audio.astype(np.float64)
                core = min(len(clip), len(wave))
                wave, clip = wave[:core], clip[:core]
                correlations = correlate(wave, clip, mode="full", method="fft")
                lags = correlation_lags(len(wave), len(clip), mode="full")
                valid = np.abs(lags) <= 4800
                lag = int(lags[valid][np.argmax(correlations[valid])])
                score = float(np.corrcoef(wave, clip)[0,1])
                assert abs(lag) <= 1920 and score > .97
                roar = max(measurements, key=lambda x:x[1])
                blink = max(measurements, key=lambda x:x[2])
                yaw0 = measurements[0][3]
                turn = max(measurements, key=lambda x: abs(x[3]-yaw0))
                for label, obs in (("speech", roar), ("blink", blink), ("turn", turn)):
                    Image.fromarray(decoded[obs[0]]).save(out / "frames" / f"{ident}-{label}.jpg", quality=94)
                data = dst.read_bytes()
                row = {"id":ident, "seconds":round(duration,3), "encodeSeconds":render_seconds,
                       "videoFrames":n, "faceDetectedFrames":len(measurements), "resolution":[360,640], "fps":FPS,
                       "speechFrameSeconds":roar[0]/FPS, "maxJawOpen":round(roar[1],3),
                       "blinkFrameSeconds":blink[0]/FPS,"maxBilateralBlink":round(blink[2],3),
                       "turnFrameSeconds":turn[0]/FPS,"maxYawDeltaDegrees":round(abs(turn[3]-yaw0),2),
                       "faceHeightFractionMedian":round(float(np.median([x[4] for x in measurements])),3),
                       "minBorderMean8Bit":round(min(x[5] for x in measurements),1),
                       "audioCorrelation":round(score,5), "audioLagSamples48kHz":lag,
                       "sha256":hashlib.sha256(data).hexdigest()}
                print(json.dumps(row), flush=True)
                records.append(row)
            del adapter
        (out / "metrics.json").write_text(json.dumps({"scriptedLines":LINES,"clips":records},ensure_ascii=False,indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    run()
