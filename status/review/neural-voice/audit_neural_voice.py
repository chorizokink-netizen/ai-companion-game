#!/usr/bin/env python3
"""Independent audit of published HD packs: container, decoded tail and mouth/CTC proxies.

No network calls. Optional int8 Ukrainian ONNX model and MediaPipe landmarker are supplied
as local paths; no third-party weights are redistributed. See README for scope and limits.
"""
import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import re
import statistics
import time
import unicodedata

import av
import cv2
import numpy as np
from scipy.special import log_softmax
from scipy.signal import resample_poly

PORTRAITS=[f'{p}-{n}' for p in ('mira','marko') for n in (1,2,3)]
RATE,FPS=48000,25
HASH='94c71130ff7d81f0752b6abe8fb0955d4b1a6f30fb569f39d48b563c3f484f54'
REVISION='f8c74e379faedf97caf62c2d5240aa2c1f2a1c5c'
MODEL='XDcobra/wav2vec2-large-xlsr-53-ukrainian-ONNX'
LANDMARK_HASH='64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
TOKENS=set('мпбуо')

def r(v):
    return round(float(v),3)

def sha(p):
    with p.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

def audio(path):
    with av.open(str(path)) as mux:
        if not mux.streams.audio:
            return None,{}
        a=mux.streams.audio[0]
        if len(mux.streams.audio)!=1 or a.codec_context.name!='aac' or a.codec_context.sample_rate!=RATE or a.codec_context.channels!=1:
            raise ValueError(f'{path} must have one mono 48 kHz audio stream')
        hashes=hashlib.sha256()
        for packet in mux.demux(a):
            if packet.pts is not None and packet.size:
                hashes.update(bytes(packet))
    pieces=[]; stamps=[]; ends=[]; discontinuity=[]
    with av.open(str(path)) as mux:
        for f in mux.decode(audio=0):
            if f.pts is None or f.sample_rate!=RATE:
                raise ValueError(f'{path} invalid audio PTS/rate')
            pcm=f.to_ndarray().reshape(-1)
            x=pcm.astype(np.float32)
            if np.issubdtype(pcm.dtype,np.integer):
                x/=float(1 << (8*pcm.dtype.itemsize-1))
            s=Fraction(f.pts)*f.time_base
            if ends: discontinuity.append(abs((s-ends[-1])*RATE))
            pieces.append(x); stamps.append(s); ends.append(s+Fraction(len(x),RATE))
    if not pieces:
        raise ValueError(f'{path} contains empty audio stream')
    x=np.concatenate(pieces)
    # 10ms RMS, 3% peak RMS (-30.46 dB relative); absolute floor -54 dBFS.
    hop=RATE//100
    n=len(x)//hop
    e=np.sqrt(np.mean(np.square(x[:n*hop].reshape(n,hop)),axis=1))
    threshold=max(.001995,min(.02,float(e.max())*.03))
    active=np.flatnonzero(e>=threshold)
    speech_start=stamps[0]+Fraction(int(active[0])*hop,RATE) if len(active) else None
    speech_end=stamps[0]+Fraction(int(active[-1]+1)*hop,RATE) if len(active) else None
    return x, dict(audioStartMs=r(stamps[0]*1000),audioEndMs=r(ends[-1]*1000),
      maxDecodedAudioDiscontinuitySamples=r(max(discontinuity,default=0)),audioPacketPayloadSha256=hashes.hexdigest(),
      audioSamples=int(len(x)),speechStartMs=r(speech_start*1000) if speech_start is not None else None,
      speechEndMs=r(speech_end*1000) if speech_end is not None else None,
      energyGateDbFS=r(20*np.log10(threshold)),last10msRmsDbFS=r(20*np.log10(max(1e-10,e[-1]))))

def video(path,face=None):
    first=last=None; frames=[]; points=[]; min_luma=255.; roi=None
    with av.open(str(path)) as mux:
        stream=mux.streams.video[0]
        if (stream.codec_context.width,stream.codec_context.height,stream.average_rate)!=(720,1280,FPS):
            raise ValueError(f'{path} has unexpected size or fps')
        stream.codec_context.thread_count=2
        for f in mux.decode(video=0):
            if f.pts is None: raise ValueError(f'{path} invalid video PTS')
            frames.append(Fraction(f.pts)*f.time_base)
            if face is not None:
                rgb=f.reformat(width=360,height=640,format='rgb24').to_ndarray()
                gray=rgb
                if roi is not None:
                    left,top,right,bottom=roi
                    gray=np.ascontiguousarray(rgb[top:bottom,left:right])
                det=face[0].detect(face[1].Image(image_format=face[1].ImageFormat.SRGB,data=gray))
                if not det.face_landmarks and roi is not None:
                    roi=None
                    gray=rgb
                    det=face[0].detect(face[1].Image(image_format=face[1].ImageFormat.SRGB,data=np.ascontiguousarray(gray)))
                if det.face_landmarks:
                    p=det.face_landmarks[0]
                    fh,fw=gray.shape[:2]
                    def pos(i):
                        return np.asarray([p[i].x*fw,p[i].y*fh])
                    def d(a,b):
                        return np.linalg.norm(pos(a)-pos(b))
                    ew=max(1.,d(33,263))
                    mw=max(1.,d(61,291))
                    # Project the inner upper/lower gap perpendicular to the mouth corner line.
                    # This avoids interpreting head roll or lateral landmark jitter as opening.
                    axis=(pos(291)-pos(61))/mw
                    normal=np.array([-axis[1],axis[0]])
                    gaps=[abs(float(np.dot(pos(j)-pos(i),normal))) for i,j in [(13,14),(82,87),(312,317)]]
                    gap=(2*gaps[0]+gaps[1]+gaps[2])/4
                    points.append([r(gap/mw),r(mw/ew),r(gap/ew)])
                    if roi is None:
                        xx=np.array([v.x*360 for v in p]); yy=np.array([v.y*640 for v in p])
                        xmid=(min(xx)+max(xx))/2; ymid=(min(yy)+max(yy))/2
                        size=max(160.,max(max(xx)-min(xx),max(yy)-min(yy))*1.28)
                        roi=(max(0,int(xmid-size/2)),max(0,int(ymid-size/2)),min(360,int(xmid+size/2+1)),min(640,int(ymid+size/2+1)))
                else:
                    points.append(None)
                tiny=cv2.resize(rgb,(90,160),interpolation=cv2.INTER_AREA).astype(np.int16)
            else:
                tiny=f.reformat(width=90,height=160,format='rgb24').to_ndarray().astype(np.int16)
            min_luma=min(min_luma,float(tiny.mean()))
            if first is None: first=tiny
            last=tiny
    if not frames:
        raise ValueError(f'{path}: zero decoded frames')
    first_ms=frames[0]*1000
    return dict(videoStartMs=r(first_ms),videoEndMs=r((frames[-1]+Fraction(1,FPS))*1000),
                frames=len(frames),maxVideoGridErrorMs=r(max(abs(t*1000-i*40) for i,t in enumerate(frames))),
                minFrameRgbMean=r(min_luma),endpointFrameRgbMae=r(np.abs(first-last).mean()),
                landmarksFound=sum(x is not None for x in points),mouthSeries=points)

def normalized(t,vocab):
    t=unicodedata.normalize('NFC',t.lower()).replace('’',"'").replace('ʼ',"'")
    t=''.join(c if c in vocab else (' ' if c.isspace() or c in '-—' else '') for c in t)
    return '|'.join(t.split())

def edit_distance(a,b):
    v=list(range(len(b)+1))
    for i,c in enumerate(a,1):
        nv=[i]
        for j,q in enumerate(b,1):
            nv.append(min(v[j]+1,nv[-1]+1,v[j-1]+int(c!=q)))
        v=nv
    return v[-1]

def force_ctc(logit,txt,vocab):
    blank=vocab['[PAD]']
    target=[vocab[x] for x in txt]
    logp=log_softmax(logit,axis=-1)
    seq=np.full(2*len(target)+1,blank,dtype=np.int32)
    seq[1::2]=target
    steps, states=len(logit),len(seq)
    if not target or steps<states//2: return None
    back=np.empty((steps,states),dtype=np.int8); back[0]=0
    dp=np.full(states,-np.inf)
    dp[0],dp[1]=logp[0,blank],logp[0,seq[1]]
    skip=np.zeros(states,dtype=bool);skip[2:]=(seq[2:]!=seq[:-2])&(seq[2:]!=blank)
    advance=np.full(states,-np.inf);jump=np.full(states,-np.inf)
    for t in range(1,steps):
        advance[1:]=dp[:-1]
        jump[2:]=np.where(skip[2:],dp[:-2],-np.inf)
        choices=np.stack([dp,advance,jump])
        move=np.argmax(choices,axis=0)
        back[t]=move
        dp=choices[move,np.arange(states)]+logp[t,seq]
    j=states-1 if dp[-1]>dp[-2] else states-2
    if not np.isfinite(dp[j]): return None
    path=np.empty(steps,dtype=np.int32)
    for t in range(steps-1,-1,-1):
        path[t]=j
        if t: j-=int(back[t,j])
    inv={n:k for k,n in vocab.items()}
    greed=''.join(inv.get(int(k),'?') for i,k in enumerate(logit.argmax(axis=-1)) if k!=blank and (i==0 or k!=logit[i-1].argmax()))
    expected=txt.replace('|',''); predicted=greed.replace('|','').replace('[UNK]','?')
    cer=edit_distance(expected,predicted)/max(1,len(expected))
    letters=[]
    for i,c in enumerate(txt):
        if c=='|': continue
        ii=np.flatnonzero(path==2*i+1)
        if not len(ii): continue
        probs=np.exp(logp[ii,vocab[c]])
        peak_idx=int(ii[probs.argmax()])
        # Wave2Vec2 seven conv layers, stride 320 and field 400 at 16 kHz.
        # The CTC spike is a grapheme evidence center, not a phone onset.
        letters.append(dict(letter=c,textIndex=i,peakMs=r(peak_idx*20+12.5),
                            spanStartMs=r(ii[0]*20+2.5),spanEndMs=r(ii[-1]*20+22.5),
                            peakPosterior=r(probs.max())))
    return dict(greedy=greed,greedyCer=r(cer),letters=letters)

def phonetic(row,align):
    # At 25 fps the visual sample alone carries ±20 ms quantization. Within ±40 ms
    # search one approximate aligned grapheme center. Thresholds signal geometry,
    # never native articulation correctness; narrow width is not uniquely rounding.
    points=row.get('mouthSeries',[])
    if not points or not align: return []
    out=[]
    def frame_ms(i): return i*40+row['videoStartMs']
    neutral=[p for i,p in enumerate(points) if p is not None and
        (frame_ms(i)<(row['speechStartMs'] or 0)-35 or frame_ms(i)>(row['speechEndMs'] or 0)+35)]
    baseline=statistics.median(p[1] for p in neutral) if neutral else None
    for hit in align['letters']:
        ch=hit['letter']
        if ch not in TOKENS: continue
        t=hit['peakMs']+row['audioStartMs']
        indices=[i for i,p in enumerate(points) if p is not None and abs(frame_ms(i)-t)<=40.01]
        valid=bool(indices and align['greedyCer']<=.30 and hit['peakPosterior']>=.15)
        local=[points[i] for i in indices]
        best=min(indices,key=lambda i:points[i][0 if ch in 'мпб' else 1]) if indices else None
        rounded=bool(local and baseline and min(p[1] for p in local)<=.94*baseline)
        closed=bool(local and min(p[0] for p in local)<=.095)
        out.append({**hit,'confidenceGate':valid,'proxyPass':(closed if ch in 'мпб' else rounded) if valid else None,
                    'minGapToMouthWidth':r(min(p[0] for p in local)) if local else None,
                    'minWidthToInterocular':r(min(p[1] for p in local)) if local else None,
                    'quietWidthReference':r(baseline) if baseline else None,
                    'geometryMinimumRelativeToCTCPeakMs':r(frame_ms(best)-t) if best is not None else None})
    return out

def summary(rows):
    v=[x for x in rows if x['voiced']]
    def span(a):
        return [r(min(a)),r(max(a))] if a else None
    gates={}
    for c in 'мпбуо':
        allc=[x for row in rows for x in row.get('targetGraphemeGeometry',[]) if x['letter']==c]
        trusted=[x for x in allc if x['confidenceGate']]
        gates[c]=dict(aligned=len(allc),confidenceGated=len(trusted),proxyPass=sum(x['proxyPass'] is True for x in trusted),
                     medianGeometryMinimumRelativeToCTCPeakMs=r(statistics.median(x['geometryMinimumRelativeToCTCPeakMs'] for x in trusted)) if trusted else None)
    a=dict(files=len(rows),voiced=len(v),silent=len(rows)-len(v),frames=sum(x['frames'] for x in rows),
      maxStartSkewMs=max((abs(x['transportStartSkewMs']) for x in v),default=None),
      audioEndMinusVideoEndRangeMs=span([x['audioEndMinusVideoEndMs'] for x in v]),
      decodedVideoCadenceErrorMaxMs=max((x['maxVideoGridErrorMs'] for x in rows),default=None),
      audioDiscontinuityMaxSamples=max((x['maxDecodedAudioDiscontinuitySamples'] for x in v),default=None),
      endSkewOutside40Ms=sum(abs(x['audioEndMinusVideoEndMs'])>40 for x in v),
      maxAudioOverrunBeyondVideo40Ms=sum(x['audioEndMinusVideoEndMs']>40 for x in v),
      voicedSpeechStartRangesMs=span([x['speechStartMs']-x['videoStartMs'] for x in v if x['speechStartMs'] is not None]),
      voicedQuietTailRangesMs=span([x['quietBeforeVideoEndMs'] for x in v if x['quietBeforeVideoEndMs'] is not None]),
      tailFlagsBelow40ms=sum(x['energyTailFlag'] for x in v),flagsByClip=[f"{x['portraitId']}/{x['file']}" for x in v if x['energyTailFlag']],
      silentStateEndpointRgbMaeRange=span([x['endpointFrameRgbMae'] for x in rows if not x['voiced']]),
      listenLoopEndpointRgbMaeRange=span([x['endpointFrameRgbMae'] for x in rows if x['file']=='state-listen.mp4']),
      minFrameRgbMean=min((x['minFrameRgbMean'] for x in rows),default=None),
      minFrameRgbMeanBelow16=sum(x['minFrameRgbMean']<16 for x in rows),
      geometryFrames=sum(x['landmarksFound'] for x in v), voicedVideoFrames=sum(x['frames'] for x in v),
      ctcAlignedClips=sum('ctc' in x for x in v),ctcClipsCerAbove30=sum(x.get('ctc',{}).get('greedyCer',0)>.30 for x in v),
      targetGraphemeGeometry=gates)
    return a

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--packs',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--landmarker',type=Path)
    parser.add_argument('--aligner',type=Path)
    parser.add_argument('--portrait',action='append')
    parser.add_argument('--reuse',type=Path,action='append',default=[],help='Reuse byte-identical clip analysis from same model and landmarker')
    parser.add_argument('--skip-geometry',action='store_true')
    parser.add_argument('--threads',type=int,default=3)
    args=parser.parse_args()
    cv2.setNumThreads(1)
    tracker=None
    if args.landmarker and not args.skip_geometry:
        if sha(args.landmarker)!=LANDMARK_HASH: raise ValueError('Unverified MediaPipe artifact')
        import mediapipe as mp
        opts=mp.tasks.vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(args.landmarker.resolve())),
          running_mode=mp.tasks.vision.RunningMode.IMAGE,num_faces=1,min_face_detection_confidence=.45)
        tracker=(mp.tasks.vision.FaceLandmarker.create_from_options(opts),mp)
    session=None; vocab=None
    if args.aligner:
        import onnxruntime as ort
        model=args.aligner/'model_int8.onnx'
        if sha(model)!=HASH: raise ValueError('Unverified XLSR ONNX int8 artifact')
        vocab=json.loads((args.aligner/'vocab.json').read_text(encoding='utf-8'))
        opt=ort.SessionOptions();opt.intra_op_num_threads=args.threads;opt.inter_op_num_threads=1
        session=ort.InferenceSession(str(model),sess_options=opt,providers=['CPUExecutionProvider'])
    rows=[]; started=time.monotonic()
    reused={}
    for path in args.reuse:
        cached=json.loads(path.read_text(encoding='utf-8'))
        compatible=bool(not session or (cached.get('aligner') or {}).get('sha256')==HASH)
        visual_check=bool(not tracker or cached.get('landmarkerSha256')==LANDMARK_HASH)
        for row in cached.get('clips',[]):
            if visual_check and (compatible or not row['voiced']):
                reused[row['portraitId'],row['file'],row['sha256']]=row
    report={'sourcePacks':args.packs.name,'manifestSnapshots':{},
            'definitions':{'transportStartSkewMs':'first decoded AAC PTS minus first video PTS; not phonetic lip-sync',
             'quietBeforeVideoEndMs':'10 ms decoded waveform RMS gate; signal margin, not proof no words are cut',
             'ctc':'optional Ukrainian XLSR CTC constrained by official manifest transcript; grapheme timing with 20 ms stride and known uncertainty (not labeled phone boundaries)',
             'geometry':'3 inner-lip gap projections normalized by mouth width; rounded proxy uses 6% narrowing vs quiet width normalized by interocular span. Match ±40 ms to a CTC emission center. Not a criterion for perceptual lip sync.',
             'targetConfidenceGate':'greedy CER <=0.30 and target letter posterior >=0.15; proxy counts intentionally exclude low-confidence rows'},
             'landmarkerSha256':LANDMARK_HASH if tracker else None,
             'aligner':{'id':MODEL,'revision':REVISION,'sha256':HASH,'license':'Apache-2.0',
                'upstream':'https://huggingface.co/anton-l/wav2vec2-large-xlsr-53-ukrainian',
                'source':f'https://huggingface.co/{MODEL}/tree/{REVISION}'} if session else None}
    def save():
        report.update(summary=summary(rows),elapsedSeconds=r(time.monotonic()-started),clips=rows)
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_bytes((json.dumps(report,indent=2,ensure_ascii=False)+'\n').encode('utf-8'))
    for pid in args.portrait or PORTRAITS:
        root=args.packs/pid
        mp=root/'manifest.json'
        manifest=json.loads(mp.read_text(encoding='utf-8'))
        if (manifest['portraitId'],manifest['width'],manifest['height'])!=(pid,720,1280): raise ValueError(f'Bad manifest {pid}')
        entries=list(manifest['assets'].values())+manifest['phrases']
        if (len(manifest['assets']),len(manifest['phrases']),len({e['file'] for e in entries}))!=(6,23,29):
            raise ValueError(f'Failed 6+23 invariant: {pid}')
        media_size=sum(e['bytes'] for e in entries)
        manifest_size=mp.stat().st_size
        report['manifestSnapshots'][pid]=dict(sha256=sha(mp),manifestBytes=manifest_size,
                        mediaBytes=media_size,totalBytes=manifest_size+media_size,
                        within8MB=manifest_size+media_size<=8_000_000)
        for entry in entries:
            name=entry['file']
            if not re.fullmatch(r'[-a-z0-9]+\.mp4',name): raise ValueError(name)
            clip=root/name
            if clip.stat().st_size!=entry['bytes'] or sha(clip)!=entry['sha256']: raise ValueError(f'{clip}: manifest mismatch')
            old=reused.get((pid,name,entry['sha256']))
            if old and bool(old['voiced'])==bool(entry.get('voiced')) and old['text']==entry.get('text',''):
                rows.append({**old,'bytes':entry['bytes']})
                continue
            x,aa=audio(clip)
            voiced=bool(entry.get('voiced'))
            if voiced!=(x is not None): raise ValueError(f'{clip}: unexpected audio track')
            vv=video(clip,tracker if voiced else None)
            row={**aa,**vv,'portraitId':pid,'file':name,'sha256':entry['sha256'],'bytes':entry['bytes'],'voiced':voiced,'text':entry.get('text','')}
            if voiced:
                m=row['speechEndMs']
                row.update(transportStartSkewMs=r(row['audioStartMs']-row['videoStartMs']),
                    audioEndMinusVideoEndMs=r(row['audioEndMs']-row['videoEndMs']),
                    quietBeforeVideoEndMs=r(row['videoEndMs']-m) if m is not None else None,
                    energyTailFlag=bool(m is None or row['videoEndMs']-m<40 or row['audioEndMs']-m<40))
                if session is not None:
                    y=resample_poly(x,1,3)
                    y=(y-y.mean())/np.sqrt(y.var()+1e-7)
                    values={'input_values':y[None].astype(np.float32),'attention_mask':np.ones((1,len(y)),np.int64)}
                    logit=session.run(None,{i.name:values[i.name] for i in session.get_inputs()})[0][0]
                    result=force_ctc(logit,normalized(entry['text'],vocab),vocab)
                    if result:
                        row['ctc']=result
                        row['targetGraphemeGeometry']=phonetic(row,result)
            rows.append(row)
        save()
        print(pid,json.dumps(report['summary'],ensure_ascii=False),flush=True)
    if tracker: tracker[0].close()
    print('FINAL',json.dumps(report['summary'],ensure_ascii=False),flush=True)

if __name__=='__main__': main()
