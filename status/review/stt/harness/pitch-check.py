#!/usr/bin/env python3
"""Check diversity of voiced pitch, not identity or inferred demographics."""
import json, pathlib, sys, wave
import numpy as np
source=pathlib.Path(sys.argv[1])
rows=json.loads((source/"corpus.json").read_text())["entries"]
for row in rows:
    with wave.open(str(source/row["wav"]),"rb") as wav:
        if wav.getframerate()!=16000 or wav.getnchannels()!=1 or wav.getsampwidth()!=2:
            raise ValueError("Pitch check expects source FLEURS mono PCM16 16 kHz")
        y=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype(np.float64)
    values=[]
    voiced_gate=max(0.2,0.1*max(np.sqrt(np.mean(y[i:i+800]**2)) for i in range(0,len(y)-800,480)))
    for s in range(0,len(y)-800,480):
        f=y[s:s+800].copy()
        f-=f.mean()
        if np.sqrt(np.mean(f*f))<voiced_gate:continue
        d=np.zeros(231)
        for t in range(1,231):
            d[t]=np.mean((f[:-t]-f[t:])**2)
        cd=d[1:]/np.maximum(np.cumsum(d[1:]),1e-8)*np.arange(1,231)
        low=[i for i in range(44,229) if cd[i]<0.16 and cd[i]<=cd[i-1] and cd[i]<cd[i+1]]
        if low:values.append(16000/(low[0]+1))
    print(json.dumps({"id":row["id"],"voicedFrames":len(values),"medianPitchHz":round(float(np.median(values)),1) if values else None}))
