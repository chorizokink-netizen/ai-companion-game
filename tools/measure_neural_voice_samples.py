"""Copy one exact packaged greeting per portrait and measure decoded voice profiles."""
from __future__ import annotations

import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import shutil

import av
import numpy as np
from scipy.signal import resample_poly


IDS = tuple(f"{name}-{i}" for name in ("mira", "marko") for i in range(1, 4))
ROOT = Path(__file__).resolve().parents[1]
PHRASE_ID = "intro-day"


def dbfs(value: float) -> float:
    return round(20 * np.log10(max(value, 1e-7)), 1)


def decode(filename: Path):
    with av.open(str(filename)) as source:
        a = source.streams.audio[0]
        if a.codec_context.layout.name != "mono":
            raise ValueError(f"{filename}: expected mono")
        audio = list(source.decode(audio=0))
        rate = a.codec_context.sample_rate
    times = [float(Fraction(frame.pts) * frame.time_base) for frame in audio]
    spans = [frame.samples / rate for frame in audio]
    waves = []
    for frame in audio:
        wave = frame.to_ndarray().reshape(-1)
        if np.issubdtype(wave.dtype, np.integer):
            wave = wave.astype(np.float32) / max(np.iinfo(wave.dtype).max, abs(np.iinfo(wave.dtype).min))
        waves.append(wave.astype(np.float32))
    pcm = np.concatenate(waves)
    with av.open(str(filename)) as source:
        stream = source.streams.video[0]
        frames = list(source.decode(video=0))
        video_times = [float(Fraction(frame.pts) * frame.time_base) for frame in frames]
        dimensions = [stream.codec_context.width, stream.codec_context.height]
        fps = float(stream.average_rate)
    if rate != 48000 or dimensions != [720,1280] or fps != 25 or not times or not video_times:
        raise ValueError(f"{filename}: incorrect media format")
    continuity_ms = max((abs(times[i] - (times[i-1]+spans[i-1]))*1000 for i in range(1,len(times))),default=0)
    return pcm, rate, times[0], times[-1]+spans[-1], video_times[0], video_times[-1]+1/fps, continuity_ms


def estimate_f0(pcm, rate):
    """YIN-style framewise F0, illustrative median, not a speaker or age classifier."""
    if rate != 48000:
        raise ValueError("This estimator expects 48 kHz mono.")
    y=resample_poly(pcm,1,4).astype(np.float64)
    sr=12000
    win, hop = 576, 120
    lag_lo, lag_hi = round(sr / 420), round(sr / 68)
    limit = min(1024, 2 ** int(np.ceil(np.log2(2*win))))
    limit = max(limit, 2*win)
    # Give the highpass/demodulated estimator DC-removed data without reshaping timing.
    estimates=[]
    peak=float(np.max(np.abs(y)))
    for offset in range(0,len(y)-win+1,hop):
        x=y[offset:offset+win]
        x=x-np.mean(x)
        if np.sqrt(np.mean(x*x))<max(.002,peak*.055):
            continue
        ft=np.fft.rfft(x,n=limit)
        r=np.fft.irfft(ft*ft.conj(),n=limit)[:lag_hi+1]
        sq=np.concatenate(([0.],np.cumsum(x*x)))
        lags=np.arange(lag_hi+1)
        diff=np.maximum(0,sq[win-lags]+sq[win]-sq[lags]-2*r)
        cmnd=np.ones_like(diff)
        cmnd[1:]=diff[1:]*np.arange(1,lag_hi+1)/np.maximum(np.cumsum(diff[1:]),1e-10)
        good=np.where((cmnd[lag_lo:lag_hi-1] < .24)
                     & (cmnd[lag_lo:lag_hi-1] <= cmnd[lag_lo-1:lag_hi-2])
                     & (cmnd[lag_lo:lag_hi-1] < cmnd[lag_lo+1:lag_hi]))[0]
        if not len(good):
            continue
        lag=int(good[0]+lag_lo)
        a,b,c=cmnd[lag-1:lag+2]
        correction=.5*(a-c)/max(1e-9,a-2*b+c)
        estimates.append(sr/(lag+np.clip(correction,-.5,.5)))
    if not estimates:
        return None, [None,None], 0
    return round(float(np.median(estimates)),1),np.round(np.percentile(estimates,[25,75]),1).tolist(),len(estimates)


def auditory_bounds(pcm,rate):
    frame=round(rate*.010)
    a=pcm[:(len(pcm)//frame)*frame].reshape(-1,frame)
    power=np.sqrt(np.mean(a*a,axis=1))
    peak=float(np.max(np.abs(pcm)))
    active=np.flatnonzero(power>max(.0016,peak*.014))
    if not len(active):
        raise ValueError("No above-threshold voice samples")
    return int(active[0]*10),int((active[-1]+1)*10),peak


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack",type=Path,default=ROOT/"public/neural-packs/v3")
    parser.add_argument("--out",type=Path,default=ROOT/"status/review/neural-voice")
    args=parser.parse_args()
    clips=args.out/"samples"
    clips.mkdir(parents=True,exist_ok=True)
    records=[]
    for name in IDS:
        directory=args.pack/name
        manifest=json.loads((directory/"manifest.json").read_text(encoding="utf-8"))
        if manifest["version"]!=3 or manifest["portraitId"]!=name:
            raise ValueError(f"{name}: unexpected manifest")
        entry=next(e for e in manifest["phrases"] if e["id"]==PHRASE_ID)
        filename=directory/entry["file"]
        digest=hashlib.sha256(filename.read_bytes()).hexdigest()
        if digest!=entry["sha256"]:
            raise ValueError(f"{name}: clip manifest checksum mismatch")
        sample=clips/f"{name}.mp4"
        shutil.copyfile(filename,sample)
        pcm,rate,a0,a1,v0,v1,continuity=decode(sample)
        f0,quartiles,f0Frames=estimate_f0(pcm,rate)
        start,end,peak=auditory_bounds(pcm,rate)
        records.append(dict(portraitId=name,actor=manifest["actor"],phrase=entry["text"],sourceFile=entry["file"],sha256=digest,
                            f0MedianHz=f0,f0IqrHz=quartiles,voicedAnalysisWindows=f0Frames,
                            activeSpanMs=end-start,tailBelowThresholdMs=round((a1-a0)*1000-end),
                            peakDbfs=dbfs(peak),audioVideoStartMs=round((a0-v0)*1000,3),
                            decodedAudioMinusVideoEndMs=round((a1-v1)*1000,3),audioTimestampGapMs=round(continuity,3)))
    evidence={"scope":"six exact v3 packaged MP4 clips, one intro-day per portrait; F0 and active duration are not identifiers or age estimates",
              "method":"48kHz decoded AAC; 10 ms RMS activity; 48 ms YIN-like F0 windows on resampled 12kHz waveform. Technical audio/video timestamp differences are not perceptual lip-sync.",
              "clips":records}
    (args.out/"voice-samples.json").write_bytes((json.dumps(evidence,ensure_ascii=False,indent=2)+"\n").encode())
    print(json.dumps(records,ensure_ascii=False))

if __name__=="__main__":
    main()
