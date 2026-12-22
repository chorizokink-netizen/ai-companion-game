"""Resident Ampixa renderer for the WebRTC host, using pinned Ampixa 887c7fc.

The small ONNX networks compute features on overlapping windows of already
synthesized PCM; the TensorRT renderer is shared across both portrait caches.
This is chunked inference, not streaming Piper or a native causal Ampixa model.
"""
from __future__ import annotations

import hashlib
import math
import os
import time
from pathlib import Path

import numpy as np

from portrait_pack import ENV_IDS, ENV_PACK, load_selected_portraits
from roster import CHARACTERS

HERE = Path(__file__).resolve().parent
FPS, SR, HOP = 25, 16000, 640
CHUNK, LEFT, RIGHT = 12, 4, 2
PORTRAITS = {
    "mira": ("mira.jpg", "5da95df121c02cddb92bbe4b34bd7a0328915e83596f56e49bd8a7e759e21647"),
    "mark": ("marko.jpg", "b5903dc2cac8fc75b03894f3f4ace66037b2d146eaa7e6b3ea0b263aef153301"),
}


def windows(frames):
    """Emit 480ms of audio per window, with up to 160/80ms left/right context."""
    for start in range(0, frames, CHUNK):
        end = min(frames, start + CHUNK)
        lo, hi = max(0, start - LEFT), min(frames, end + RIGHT)
        yield start, end, lo, hi


class Adapter:
    def __init__(self, *, portrait_pack=None, portrait_ids=None, installed_piper_root=None):
        if portrait_ids is None:
            portrait_ids = {char: os.environ[var] for char, var in ENV_IDS.items() if char in CHARACTERS and os.environ.get(var)}
        else:
            portrait_ids = {char: value for char, value in portrait_ids.items() if char in CHARACTERS}
        if portrait_pack is None:
            portrait_pack = os.environ.get(ENV_PACK)
        selected = load_selected_portraits(portrait_pack, portrait_ids)
        self.selected_portraits = set(selected)
        # No implicit Hugging Face downloads at runtime.
        os.environ.setdefault("AMPIXA_TH_WEIGHTS", str(HERE / "models" / "ampixa"))
        from ampixa_talkinghead.avatar import Avatar
        from ampixa_talkinghead._compositor import PutBack
        from ampixa_talkinghead import renderers
        import cv2
        import torch
        import tensorrt

        from install_neural import verify_models
        verify_models(Path(os.environ["AMPIXA_TH_WEIGHTS"]), piper_root=installed_piper_root)
        cv2.setNumThreads(1)
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA PyTorch did not find an NVIDIA GPU")
        self.device = torch.cuda.get_device_name()
        height = int(os.environ.get("NEURAL_VIDEO_HEIGHT", "640"))
        if height not in (512, 640):
            raise ValueError("NEURAL_VIDEO_HEIGHT must be 512 or 640")
        self.torch = torch
        self.cv2 = cv2
        self.tensorrt_version = tensorrt.__version__
        self.renderer = renderers.TensorRTRenderer()
        self.faces, self.paste = {}, {}
        from tempfile import TemporaryDirectory
        with TemporaryDirectory(prefix="tykho-face-") as tmp:
            for char in CHARACTERS:
                fname, sha = PORTRAITS[char]
                custom = char in selected
                if custom:
                    image_id, data = selected[char]
                    fname = image_id + ".jpg"
                else:
                    portrait = HERE / "portraits" / fname
                    data = portrait.read_bytes()
                    if hashlib.sha256(data).hexdigest() != sha:
                        raise RuntimeError(f"Bundled {fname} portrait did not match its SHA-256")
                frame = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
                if frame is None:
                    raise RuntimeError(f"Invalid {fname} portrait")
                if not custom:
                    h, w = frame.shape[:2]
                    crop_w = min(w, h * 9 // 16)
                    left = (w - crop_w) // 2
                    frame = frame[:, left:left + crop_w]
                size = (height * 9 // 16, height)
                preview = Path(tmp) / (char + ".png")
                if not cv2.imwrite(str(preview), cv2.resize(frame, size, interpolation=cv2.INTER_AREA)):
                    raise RuntimeError(f"Cannot prepare {fname}")
                face = Avatar(preview, renderer="realtime", network_backend="onnx")
                if not face.info["is_image_flag"]:
                    raise ValueError("Ampixa requires a single portrait")
                self.faces[char] = face
                self.paste[char] = PutBack()
        # The models are identical for both characters. Share sessions but not face state.
        if "mark" in self.faces:
            self.faces["mark"]._networks = self.faces["mira"]._networks
        self.first_diagnostics = {}

    def warm(self):
        for char in self.faces:
            for _ in self.render(np.zeros(24000, np.int16), 48000, char, FPS):
                pass
        self.torch.cuda.synchronize()

    def idle_frame(self, character):
        return self.faces[character].info["img_rgb_lst"][0]

    def render(self, pcm, sample_rate, character, fps, *, motion_profile=None):
        from ampixa_talkinghead.avatar import _emotion
        from ampixa_talkinghead.onnx_runtime import OneStepMotion
        from ampixa_talkinghead.ops.motion_stitch import MotionStitch

        if fps != FPS or sample_rate != 48000 or pcm.ndim != 1 or len(pcm) == 0:
            raise ValueError("Ampixa adapter expects 25 FPS and nonempty 48 kHz mono PCM")
        face = self.faces[character]
        kw, info = face.kw, face.info
        src, features, affine = (info[key][0] for key in ("x_s_info_lst", "f_s_lst", "M_c2o_lst"))
        cv2 = self.cv2
        base = self.idle_frame(character)
        # 48 kHz -> 16 kHz, filtered before decimating.
        from scipy.signal import resample_poly
        audio = resample_poly(pcm.astype(np.float32) / 32768, 1, 3)
        n = math.ceil(len(pcm) * FPS / sample_rate)
        rng = np.random.default_rng(1)
        noise = rng.standard_normal((1, 80, 265), dtype=np.float32)
        if face._motion is None:
            face._motion = OneStepMotion(face._onnx_networks(), lambda: noise)
        ms = MotionStitch(face._onnx_networks().stitch)
        ctrl = dict(kw["overall_ctrl_info"], pose_gain=.68)
        # Offline state/phrase rendering can select a bounded expression and pose.
        # The default WebRTC call path supplies no profile and is unchanged.
        emotion = _emotion(motion_profile["emotion"] if motion_profile else "neutral", kw["emo"])
        # Stabilize blink timing and add a subtle turn only for the opt-in stills.
        selected = character in self.selected_portraits
        blink = kw["delta_eye_arr"]
        if selected and blink is not None:
            blink = blink * 1.85
        ms.setup(N_d=kw["N_d"], use_d_keys=kw["use_d_keys"], relative_d=kw["relative_d"],
                 drive_eye=kw["drive_eye"], delta_eye_arr=blink,
                 delta_eye_open_n=[59, 73, 67] if selected else kw["delta_eye_open_n"], fade_out_keys=tuple(kw["fade_out_keys"]),
                 fade_type=kw["fade_type"], flag_stitching=kw["flag_stitching"],
                 is_image_flag=True, x_s_info=src, d0=None, ch_info=kw["ch_info"],
                 overall_ctrl_info=ctrl)
        ms.set_Nd(n)
        paste = self.paste[character]
        phase0 = time.perf_counter()
        first = True
        diagnostic = self.first_diagnostics = {}
        overlap = []
        for start, end, lo, hi in windows(n):
            t0 = time.perf_counter()
            feats = face._audio_features(audio[lo * HOP:hi * HOP], hi - lo)
            t1 = time.perf_counter()
            motion = face._motion_seq(feats, emotion)
            t2 = time.perf_counter()
            for j, prev in enumerate(overlap):
                if start + j >= end:
                    break
                a = (j + 1) / (len(overlap) + 1)
                k = start + j - lo
                motion[k] = {key: (1 - a) * val + a * motion[k][key] for key, val in prev.items()}
            overlap = motion[end - lo:hi - lo]
            i = start
            while i < end:
                size = min(1 if first and start == 0 else self.renderer.batch, end - i)
                points = []
                for j in range(i, i + size):
                    if motion_profile:
                        phase = j / max(1, n - 1)
                        # All offsets ease in/out; the exporter matches its clip edges.
                        bend = math.sin(math.pi * phase) ** 2
                        nod = bend * math.sin(math.pi * phase * motion_profile["cycles"]) ** 2
                        points.append(ms(src, motion[j - lo],
                            delta_yaw=motion_profile["yaw"] * bend,
                            delta_pitch=motion_profile["pitch"] * nod,
                            delta_roll=motion_profile["roll"] * bend))
                    elif selected:
                        edge = min(1.0, j / 12, (n - 1 - j) / 12)
                        yaw = 3.5 * edge * math.sin(2 * math.pi * j / 105)
                        points.append(ms(src, motion[j - lo], delta_yaw=yaw))
                    else:
                        points.append(ms(src, motion[j - lo]))
                imgs = self.renderer([features] * size,
                    np.concatenate([k[0] for k in points]).astype(np.float32),
                    np.concatenate([k[1] for k in points]).astype(np.float32))
                i += size
                if len(imgs) != size:
                    raise RuntimeError("Ampixa returned a partial renderer batch")
                for img in imgs:
                    rgb = cv2.multiply(np.transpose(img, (1, 2, 0)).copy(), (255., 255., 255., 0.))
                    frame = paste(base, rgb, affine)
                    if first:
                        diagnostic.update(audioFeaturesMs=round((t1 - t0) * 1000, 1),
                                          motionMs=round((t2 - t1) * 1000, 1),
                                          firstAdapterFrameMs=round((time.perf_counter() - phase0) * 1000, 1))
                        first = False
                    yield frame


def create():
    return Adapter()
