#!/usr/bin/env python3
"""Duration-aware offline inference with the pinned Ukrainian Piper q8 model.

Model is never bundled by this tool. We expose, in memory only, the uniquely
pinned VITS duration tensor consumed by decoder length/CumSum. These text-token
intervals are the synthesizer's conditioning timeline, not a human-verified
acoustic forced alignment. No timing is inferred from text length.
"""
from functools import reduce
from math import gcd
from pathlib import Path
import hashlib
import json
import re
import sys
import unicodedata

import numpy as np
from scipy.signal import correlate, resample_poly

SOURCE_RATE, RATE, HOP = 22050, 48000, 256
WEIGHT_SHA = "1d7666f9c25c6494838edbdf3a98552eaa8cf90978dbb9b042f5bfc5d87606e0"
CONFIG_SHA = "4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55"
# Piper length_scale changes native rhythm; the same-length pitch shift follows,
# before the waveform drives the video. Small offsets limit timbre/formant drift.
PROFILES = {
    "mira-1": {"speaker": "Lada", "sid": 0, "lengthScale": 1.025, "pitchSemitones": -.65, "intent": "warm, grounded"},
    "mira-2": {"speaker": "Lada", "sid": 0, "lengthScale": .94, "pitchSemitones": .85, "intent": "lighter, brisk"},
    "mira-3": {"speaker": "Lada", "sid": 0, "lengthScale": 1.08, "pitchSemitones": .22, "intent": "soft, unhurried"},
    "marko-1": {"speaker": "Mykyta", "sid": 1, "lengthScale": 1.015, "pitchSemitones": -.4, "intent": "conversational"},
    "marko-2": {"speaker": "Mykyta", "sid": 1, "lengthScale": .94, "pitchSemitones": .72, "intent": "clear, brisk"},
    "marko-3": {"speaker": "Mykyta", "sid": 1, "lengthScale": 1.08, "pitchSemitones": -.95, "intent": "low, calm"},
}
# Only the explicit, unambiguous Ukrainian symbols get bounded geometry hints.
TARGETS = {"м":"bilabial-nasal", "п":"bilabial-stop", "б":"bilabial-stop",
           "у":"rounded-vowel", "о":"rounded-vowel"}


def verified(path, want):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != want:
        raise ValueError(f"{path.name}: expected pinned model/config SHA-256")
    return data


def rms_envelope(audio, hop):
    n=len(audio)//hop
    return np.sqrt(np.mean(np.square(audio[:n*hop].reshape(n,hop)),axis=1))


def pitch_preserve_length(audio, semitones):
    import librosa
    # Short STFT window, high-quality bandlimited resampling. This is not a
    # dedicated formant-conversion model and does not change utterance length.
    moved=librosa.effects.pitch_shift(audio, sr=RATE,n_steps=semitones,
        res_type="soxr_hq", n_fft=1536, hop_length=192)
    if len(moved)!=len(audio) or not np.isfinite(moved).all():
        raise ValueError("unexpected pitch-shift sample count")
    hop=RATE//200
    a,b=rms_envelope(audio,hop),rms_envelope(moved,hop)
    if not len(a) or not len(b):
        return moved,0
    c=correlate(b-b.mean(),a-a.mean(),mode="full")
    zero=len(a)-1
    radius=min(8,zero)
    delta=int(np.argmax(c[zero-radius:zero+radius+1]))-radius
    # A model attack remains at its input-conditioned time. When the measured
    # global envelope has moved, undo that offset only inside padded silence.
    shift=delta*hop
    if shift>0:
        moved=np.pad(moved[shift:],(0,shift))
    elif shift<0:
        moved=np.pad(moved[:shift],(-shift,0))
    return moved,delta*5


class AlignedPiper:
    def __init__(self, models, onnx_deps=None):
        if onnx_deps:
            sys.path.insert(0,str(onnx_deps))
        import onnx
        import onnxruntime as ort
        model=verified(models/"uk_UA-ukrainian_tts-medium-q8.onnx",WEIGHT_SHA)
        conf=verified(models/"uk_UA-ukrainian_tts-medium.onnx.json",CONFIG_SHA)
        self.cfg=json.loads(conf)
        if self.cfg["phoneme_type"]!="text" or self.cfg["audio"]["sample_rate"]!=SOURCE_RATE or \
           self.cfg["speaker_id_map"]!={"lada":0,"mykyta":1,"tetiana":2}:
            raise ValueError("unexpected speaker map or text model")
        graph=onnx.load_model_from_string(model)
        candidates=[node for node in graph.graph.node if node.op_type=="Ceil"]
        if len(candidates)!=1 or list(candidates[0].output)!=["/Ceil_output_0"]:
            raise ValueError("unexpected VITS duration tensor")
        inputs=[node.op_type for node in graph.graph.node if "/Ceil_output_0" in node.input]
        if sorted(inputs)!=["CumSum","ReduceSum"]:
            raise ValueError("duration tensor is not decoder lengths/path")
        graph.graph.output.append(onnx.helper.make_tensor_value_info(
            "/Ceil_output_0", onnx.TensorProto.FLOAT, [1,1,"token_count"]))
        opts=ort.SessionOptions()
        opts.intra_op_num_threads=4
        opts.inter_op_num_threads=1
        self.session=ort.InferenceSession(graph.SerializeToString(),opts,providers=["CPUExecutionProvider"])
        self.pmap=self.cfg["phoneme_id_map"]
        self.settings=self.cfg["inference"]

    def utterance(self, text, portrait):
        profile=PROFILES[portrait]
        waves, events=[],[]
        cursor=0
        lead,tail=8*RATE//50,12*RATE//50 # 160 ms, 240 ms
        for part in re.findall(r"[^.!?]+[.!?]*",text.lower()):
            labelled=[(i,"^") for i in self.pmap["^"]]+[(i,"_") for i in self.pmap["_"]]
            letters=0
            for symbol in unicodedata.normalize("NFD",part.strip().replace("’","'").replace("ʼ","'")):
                if symbol not in self.pmap or symbol in "_^$":
                    continue
                labelled.extend((i,symbol) for i in self.pmap[symbol])
                labelled.extend((i,"_") for i in self.pmap["_"])
                letters+=int(symbol.isalpha())
            if not letters:
                continue
            labelled.extend((i,"$") for i in self.pmap["$"])
            ids=np.array([[i for i,_ in labelled]],np.int64)
            wave,dur=self.session.run(["output","/Ceil_output_0"],{
                "input":ids,"input_lengths":np.array([ids.shape[1]],np.int64),
                "scales":np.array([self.settings["noise_scale"],profile["lengthScale"],self.settings["noise_w"]],np.float32),
                "sid":np.array([profile["sid"]],np.int64)})
            wave=np.asarray(wave).reshape(-1)
            dur=np.asarray(dur).reshape(-1)
            if len(dur)!=len(labelled) or (dur<0).any() or not np.all(dur==dur.astype(int)) or \
               int(dur.sum())*HOP!=len(wave) or not np.isfinite(wave).all():
                raise ValueError("VITS text durations do not exactly account for decoder samples")
            if waves:
                pause=np.zeros(round(.18*SOURCE_RATE),np.float32)
                waves.append(pause)
                cursor+=len(pause)
            for (_,symbol),ticks in zip(labelled,dur):
                end=cursor+int(ticks)*HOP
                if symbol in TARGETS and end>cursor:
                    events.append({"symbol":symbol,"kind":TARGETS[symbol],
                        "startSample48k":lead+round(cursor*RATE/SOURCE_RATE),
                        "endSample48k":lead+round(end*RATE/SOURCE_RATE)})
                cursor=end
            waves.append(wave)
        if not waves:
            raise ValueError("no aligned Ukrainian tokens")
        base=resample_poly(np.concatenate(waves),320,147).astype(np.float32)
        # Trim only leading model dead air, using a low sustained energy gate
        # and a protected 35 ms of the original input before the first onset.
        # Unlike rate/pitch, this changes the origin by an integer sample count.
        q=RATE//200
        env=rms_envelope(base,q)
        if len(env)<4:
            raise ValueError("Piper output too short for a safe onset")
        gate=max(.00012,min(.008,float(env.max())*.008))
        hot=(env>gate).astype(np.int16)
        active=np.flatnonzero(np.convolve(hot,np.ones(4,np.int16),mode="valid")>=3)
        if not len(active):
            raise ValueError("Piper output has no sustained onset")
        cut=max(0,int(active[0])*q - round(.035*RATE))
        if cut:
            events=[{**e,"startSample48k":max(lead,e["startSample48k"]-cut),
                       "endSample48k":e["endSample48k"]-cut} for e in events
                    if e["endSample48k"]-cut>lead]
        padded=np.pad(base[cut:],(lead,tail))
        voiced,offset=pitch_preserve_length(padded,profile["pitchSemitones"])
        # Preserve the **entire** Piper tail; never gate or trim a decaying
        # consonant. Pad to video tick after the protected 240 ms final tail.
        voiced=np.pad(voiced,(0, (-len(voiced))%(RATE//25)))
        pcm=np.round(voiced*(26800/max(.01,float(np.abs(voiced).max())))).clip(-32768,32767).astype(np.int16)
        rms=rms_envelope(pcm.astype(np.float32), RATE//200)
        audible=np.flatnonzero(rms>max(20,float(rms.max())*.015))
        if not len(audible):
            raise ValueError("inaudible Piper output")
        onset_ms=float(audible[0]*5)
        tail_ms=(len(pcm)-(audible[-1]+1)*(RATE//200))*1000/RATE
        if tail_ms<150:
            raise ValueError("protected final audio tail was shortened")
        return pcm,events,{"profile":profile,"inputPiperSamples22050":cursor,"audioSamples48k":len(pcm),
          "nominalTailPadMs":240,"lastActiveRmsToEndMs":tail_ms,"pitchEnvelopeCorrectionMs":offset,
          "leadingTrimSamples48k":cut,"leadingPrerollMs":35,"firstActiveRmsMs":onset_ms,
          "pcmSha256":hashlib.sha256(pcm.astype("<i2",copy=False).tobytes()).hexdigest()}
