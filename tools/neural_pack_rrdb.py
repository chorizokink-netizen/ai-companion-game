#!/usr/bin/env python3
"""CUDA runner for the 23-block RealESRGAN_x2plus checkpoint.

Architecture interoperates with the public RRDBNet definition from BasicSR
(XPixel Group, Apache-2.0) and the original Real-ESRGAN project (Xintao Wang,
BSD-3-Clause). No checkpoint is embedded; exact provenance is pinned below.
"""
from pathlib import Path
import hashlib
import json
import struct
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

MODEL_REVISION = "e500e0f0d4f4b0ccb900d1b65442568ef382d6cf"
MODEL_URL = f"https://huggingface.co/kornia/real_esrgan/resolve/{MODEL_REVISION}/RealESRGAN_x2plus.safetensors"
MODEL_SHA256 = "89f045faba541d3dda3a6d5370d4ea6f588f8474cada0a1ee5d65397e669c2a9"
LR_H, LR_W = 192, 144


class Dense(nn.Module):
    def __init__(self):
        super().__init__()
        for i in range(1, 6):
            setattr(self, f"conv{i}", nn.Conv2d(64 + (i-1)*32, 32 if i<5 else 64, 3, padding=1))

    def forward(self, x):
        terms = [x]
        for i in range(1, 5):
            terms.append(F.leaky_relu(getattr(self, f"conv{i}")(torch.cat(terms, dim=1)), .2))
        return x + self.conv5(torch.cat(terms, 1)) * .2


class RRDB(nn.Module):
    def __init__(self):
        super().__init__()
        self.rdb1, self.rdb2, self.rdb3 = Dense(), Dense(), Dense()

    def forward(self, x):
        return x + .2 * self.rdb3(self.rdb2(self.rdb1(x)))


class Generator(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv_first = nn.Conv2d(12, 64, 3, padding=1)
        self.body = nn.Sequential(*(RRDB() for _ in range(23)))
        self.conv_body, self.conv_up1, self.conv_up2, self.conv_hr = [
            nn.Conv2d(64, 64, 3, padding=1) for _ in range(4)]
        self.conv_last = nn.Conv2d(64, 3, 3, padding=1)

    def forward(self, x):
        x = self.conv_first(F.pixel_unshuffle(x, 2).contiguous(memory_format=torch.channels_last))
        x = x + self.conv_body(self.body(x))
        for conv in (self.conv_up1, self.conv_up2):
            x = F.leaky_relu(conv(F.interpolate(x, scale_factor=2, mode="nearest")), .2)
        return self.conv_last(F.leaky_relu(self.conv_hr(x), .2))


def load_state(path):
    # The pinned file contains only float32 tensors. No pickle/package execution.
    buf = Path(path).read_bytes()
    if len(buf) != 66_878_780 or hashlib.sha256(buf).hexdigest() != MODEL_SHA256:
        raise ValueError(f"Unverified model; obtain the exact SHA-256 asset: {MODEL_URL}")
    header_bytes = struct.unpack_from("<Q", buf)[0]
    table = json.loads(buf[8:8+header_bytes])
    state = {}
    for key, entry in table.items():
        if key == "__metadata__":
            continue
        if entry["dtype"] != "F32":
            raise ValueError("unexpected dtype in pinned weight")
        a, b = entry["data_offsets"]
        data = np.frombuffer(buf[8+header_bytes+a:8+header_bytes+b], dtype="<f4")
        state[key] = torch.from_numpy(data.reshape(entry["shape"]).copy())
    return state


class Upscaler:
    def __init__(self, path, batch=4):
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA GPU required; never fall back to CPU silently")
        self.device = torch.cuda.get_device_name()
        self.batch = batch
        self.model = Generator().eval()
        self.model.load_state_dict(load_state(path), strict=True)
        self.model.to(device="cuda", dtype=torch.float16, memory_format=torch.channels_last)
        self.x = torch.empty((batch, 3, LR_H, LR_W), device="cuda", dtype=torch.float16,
                             memory_format=torch.channels_last).zero_()
        self.graph = torch.cuda.CUDAGraph()
        with torch.no_grad():
            for _ in range(2):
                self.model(self.x)
            torch.cuda.synchronize()
            with torch.cuda.graph(self.graph):
                self.y = self.model(self.x)
        torch.cuda.synchronize()
        if not torch.isfinite(self.y).all():
            raise RuntimeError("invalid calibration output")

    @torch.no_grad()
    def apply(self, frames):
        if not 0 < len(frames) <= self.batch:
            raise ValueError("wrong batch")
        n = len(frames)
        host = np.stack([*frames, *([frames[-1]]*(self.batch-n))])
        self.x.copy_(torch.from_numpy(host).to(device="cuda", dtype=torch.float16).permute(0, 3, 1, 2) / 255)
        self.graph.replay()
        out = self.y[:n].clamp(0, 1).mul(255).round().to(torch.uint8).permute(0, 2, 3, 1).contiguous()
        return out.cpu().numpy()
