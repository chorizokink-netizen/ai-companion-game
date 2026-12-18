"""Measure six listening anchors and opening eye state in the original speech MP4s."""
import argparse, json, statistics, hashlib, subprocess, re
from pathlib import Path
import cv2 as cv
import mediapipe as mp
import numpy as np
cv.setNumThreads(1)
P = ["mira-1","mira-2","mira-3","marko-1","marko-2","marko-3"]
ap = argparse.ArgumentParser()
ap.add_argument("--model",type=Path,required=True)
ap.add_argument("--pack",type=Path,required=True)
ap.add_argument("--ffmpeg",type=Path,required=True)
ap.add_argument("--review",type=Path,required=True)
args = ap.parse_args()
asset=args.review.parent
tracker=mp.tasks.vision.FaceLandmarker.create_from_options(mp.tasks.vision.FaceLandmarkerOptions(
  base_options=mp.tasks.BaseOptions(model_asset_path=str(args.model)),
  num_faces=1,min_face_detection_confidence=.45,running_mode=mp.tasks.vision.RunningMode.IMAGE))
def read(path, numbers):
    nums=set(numbers)
    cap=cv.VideoCapture(str(path))
    found={}
    for i in range(max(nums)+1):
        good,bgr=cap.read()
        if not good: break
        if i not in nums: continue
        rgb=cv.cvtColor(cv.resize(bgr,(360,640),interpolation=cv.INTER_AREA),cv.COLOR_BGR2RGB)
        pred=tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(rgb)))
        if not pred.face_landmarks: continue
        found[i]=[(round(p.x,6),round(p.y,6)) for p in pred.face_landmarks[0]]
    cap.release()
    return found
def ear(j):
    features=[(33,133,159,145),(362,263,386,374)]
    return round(min(abs(j[u][1]-j[d][1])*1280/(abs(j[a][0]-j[b][0])*720) for a,b,u,d in features),4)
def coords(shot):
    def med(k):
        return [round(statistics.median(j[k][a] for j in shot.values()),5) for a in range(2)]
    def mid(x,y):
        return [round((a+b)/2,5) for a,b in zip(med(x),med(y))]
    # Face roll centered above the neck, and spatial eye kernels follow measured pupils.
    pivot=mid(4,152)
    width=abs(med(454)[0]-med(234)[0])
    ey=mid(468,473)[1]
    face=[round(max(.16,width*.91),5),round(max(.12,(med(152)[1]-ey)*1.62),5)]
    return {"pivot":pivot,"faceR":face,"left":med(468),"right":med(473),"eyeRX":round(abs(med(33)[0]-med(133)[0])*.42,5),
      "eyeRY":round(abs(med(159)[1]-med(145)[1])*.77,5),"chinY":med(152)[1],"n":len(shot)}
def onset(src):
    # First 10 ms RMS window above -38 dBFS (audio activity, not phonetic segmentation).
    import av
    with av.open(str(src)) as f:
        samples=[]
        hz=None
        for frame in f.decode(audio=0):
            hz=frame.sample_rate
            data=frame.to_ndarray().astype(np.float64)
            if frame.format.name.startswith("s16"): data/=32768
            elif frame.format.name.startswith("s32"): data/=2147483648
            samples.append(data.reshape(frame.layout.nb_channels,-1).mean(axis=0))
            if sum(map(len,samples))>=hz*.4: break
    wave=np.concatenate(samples)
    n=round(hz*.01)
    for i in range(0,len(wave)-n+1,n):
        if float(np.sqrt(np.mean(wave[i:i+n]**2)))>10**(-38/20):
            return round(i*1000/hz,1)
    return None

def tail(path):
    cap=cv.VideoCapture(str(path))
    n=int(cap.get(cv.CAP_PROP_FRAME_COUNT)); cap.release()
    return [ear(j) for j in read(path,range(max(0,n-3),n)).values()]
result={}
for who in P:
    speech = args.pack/who/"say-hello.mp4"
    sourcehash=hashlib.sha256(speech.read_bytes()).hexdigest()
    silent=asset/"neural-v4"/"clips"/f"{who}-smile.mp4"
    profiles={}
    for lighting,suffix in (("day","listen"),("night","night-listen")):
        path=asset/"neural-v6-transitions"/"listening"/f"{who}-{suffix}.mp4"
        shot=read(path,(0,6,12,18,24,30,36,42,48,54,60,66,72))
        assert len(shot)>=11,(path,len(shot))
        profiles[lighting]=coords(shot)
    voice_ms=onset(speech)
    assert voice_ms is not None,who
    protected=[i for i in range(12) if i*40 < voice_ms+200]
    ear_data={str(i):ear(j) for i,j in read(speech,protected).items()}
    assert len(ear_data)==len(protected),(who,ear_data)
    bright_reaction=read(silent,[0,1,2])
    quiet=asset/"neural-v5c"/"clips"/f"{who}-night-smile.mp4"
    quiet_reaction=read(quiet,[0,1,2])
    result[who]={"profiles":profiles,"speech":{"clip":"say-hello.mp4","sha256":sourcehash,"earFramesFromZero":ear_data,
      "minEar":min(ear_data.values()),"visualCoverageMs":40*len(protected),"audioOnsetMs":voice_ms},
      "reactionLastFramesEar":{"day":tail(silent),"night":tail(quiet)},"reactionFirstFramesEar":{"day":[ear(j) for j in bright_reaction.values()],"night":[ear(j) for j in quiet_reaction.values()]}}
    print(who,result[who]["speech"],flush=True)
(args.review/"anchors.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
