"""Audit two embedded 540p builds; optional QA dependencies are not shipped."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import statistics
import threading

import av
import cv2
import mediapipe as mp
import numpy as np
from PIL import Image, ImageDraw, ImageFont

PORTRAITS = ('mira-1', 'mira-2', 'mira-3', 'marko-1', 'marko-2', 'marko-3')
PUBLISHED = (6551818, 6152987, 5059864, 6819434, 8038407, 6531479)
MODEL = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
SPEECH = 'media-r6-v3-a1573579fe68e51b'
local = threading.local()
cv2.setNumThreads(1)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compact(root):
    path, = (root / 'video-mode').glob('media-mobile-540-*')
    return path / 'neural-packs' / 'v4'


def pair_metrics(old, new, model):
    if not hasattr(local, 'tracker'):
        local.tracker = mp.tasks.vision.FaceLandmarker.create_from_options(
            mp.tasks.vision.FaceLandmarkerOptions(
                base_options=mp.tasks.BaseOptions(model_asset_path=str(model)),
                running_mode=mp.tasks.vision.RunningMode.IMAGE,
                min_face_detection_confidence=.45,
            )
        )
    frame_count=0; mouth_samples=[]; metrics = []; images = None
    h0 = h1 = None
    def skin_prev(a,b):
        return float(np.mean(np.abs(a-b)))
    gx, gy = np.meshgrid(np.linspace(-.9, .9, 146), np.linspace(-.58, 1.35, 155))
    # Eye/eyebrow and nose region, below the forehead but above the mouth.
    detail = (gy < .5) & (gy > -.43) & (np.abs(gx) < .75)
    skin = (np.abs(gx) > .49) & (np.abs(gx) < .79) & (gy > .45) & (gy < .91)

    def mesh(rgb):
        mini = cv2.resize(rgb, (360, 640), interpolation=cv2.INTER_AREA)
        result = local.tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=mini))
        if not result.face_landmarks:
            raise ValueError(f'No face in {old}')
        return np.asarray([(p.x*540, p.y*960) for p in result.face_landmarks[0]], np.float32)

    def norm(rgb, points):
        x = points[263]-points[33]
        span = float(np.linalg.norm(x))
        y = np.asarray((-x[1], x[0]), np.float32)
        center = (points[263]+points[33])*.5
        a = np.asarray(center[0]+gx*x[0]+gy*y[0], np.float32)
        b = np.asarray(center[1]+gx*x[1]+gy*y[1], np.float32)
        roi = cv2.remap(rgb, a, b, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        gray = cv2.cvtColor(roi, cv2.COLOR_RGB2GRAY).astype(np.float32)
        grad = np.hypot(cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1))
        hp = gray-cv2.GaussianBlur(gray,(0,0),1.0)
        return float(np.mean(grad[detail])), hp[skin], roi, span

    with av.open(str(old)) as a, av.open(str(new)) as b:
        va, vb = a.streams.video[0], b.streams.video[0]
        assert (va.width,va.height,va.codec_context.name)==(vb.width,vb.height,vb.codec_context.name)==(540,960,'h264')
        assert len(a.streams.audio)==len(b.streams.audio)==0
        assert Fraction(va.duration)*va.time_base==Fraction(vb.duration)*vb.time_base
        for i,(before,after) in enumerate(zip(a.decode(video=0),b.decode(video=0),strict=True)):
            assert before.pts is not None and after.pts is not None
            assert before.pts*before.time_base==after.pts*after.time_base, (old,i)
            frame_count+=1
            if i % 3:
                continue
            left, right = (v.to_ndarray(format='rgb24') for v in (before,after))
            assert 18 < float(right.mean()) < 238, (new,i,'blank frame')
            q, r = mesh(left), mesh(right)
            u, hp, ca, eye = norm(left,q)
            v, hq, cb, _ = norm(right,q)  # same coordinates, no crop shift
            aperture = lambda p: float(np.linalg.norm(p[13]-p[14])/max(1,np.linalg.norm(p[61]-p[291])))
            mouth_samples.append((aperture(q),aperture(r)))
            metrics.append((u,v,skin_prev(hp,h0) if h0 is not None else 0.,skin_prev(hq,h1) if h1 is not None else 0.))
            h0, h1 = hp, hq
            if i == 30 or images is None:
                images = (f'{float(before.pts*before.time_base):.2f}',left,right,ca,cb)
    x = np.asarray(metrics)
    mouth = np.asarray(mouth_samples)
    err = np.abs(mouth[:,0]-mouth[:,1])
    lag = None
    if np.std(mouth[:,0])>.012 and len(mouth)>8:
        corr = [np.corrcoef(np.roll(mouth[:,1],i)[2:-2],mouth[:,0][2:-2])[0,1] for i in (-2,-1,0,1,2)]
        if np.all(np.isfinite(corr)):
            lag = int(np.argmax(corr))-2
    return dict(frames=frame_count,faceSamples=len(x),detailRatio=float(np.mean(x[:,1])/np.mean(x[:,0])),
                skinTemporalRatio=float(np.percentile(x[:,3],95)/max(.001,np.percentile(x[:,2],95))),
                mouthApertureP95=float(np.percentile(err,95)),motionLagSamples=lag), images


def sheet(rows, out):
    small, large = (270, 480), (292, 310)
    canvas = Image.new('RGB',(1260,3250),'#162330')
    draw = ImageDraw.Draw(canvas)
    font = lambda size: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',size)
    draw.text((40,27),'«Тихо вдома» · відеообличчя на 540×960',fill='#f8f6f1',font=font(31))
    draw.text((40,74),'Той самий вихідний кадр і час · спочатку повний кадр, потім збільшене обличчя',fill='#d4e2eb',font=font(20))
    for j,(portrait,images,ratio) in enumerate(rows):
        timestamp,a,b,ca,cb=images
        y=124+515*j
        draw.text((40,y),f'{portrait} · «Вітання» · {timestamp} с · контури обличчя +{100*(ratio-1):.1f}%',fill='#f8f6f1',font=font(20))
        for x,text,pic,shape in zip((40,320,614,916),('До','Після','До · збільшено','Після · збільшено'),(a,b,ca,cb),(small,small,large,large)):
            canvas.paste(Image.fromarray(pic).resize(shape,Image.Resampling.LANCZOS),(x,y+30))
            draw.rectangle((x,y+30,x+shape[0]-1,y+60),fill='#162330')
            draw.text((x+8,y+33),text,fill='#fff',font=font(17))
    canvas.save(out,quality=89,method=6)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('before','after','model','out'):
        p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--proof',type=Path,default=Path('assets-src/neural-video/mobile-face-detail-v2/proof.json'))
    opt=p.parse_args()
    assert sha(opt.model)==MODEL, 'Unexpected model bytes'
    a,b=compact(opt.before),compact(opt.after)
    selections=json.loads(opt.proof.read_text())['portraits']
    assert tuple(sorted(selections))==tuple(sorted(PORTRAITS))
    jobs=[]; totals={}; untouched=0; aac=0
    for ident,pub in zip(PORTRAITS,PUBLISHED):
        roots=[a/ident,b/ident]
        m0,m1=[json.loads((d/'manifest.json').read_text()) for d in roots]
        assert m0.keys()==m1.keys()
        def entries(m):
            return {x['file']:x for x in [*m['assets'].values(),*m['phrases']]}
        x0,x1=entries(m0),entries(m1)
        assert len(x0)==len(x1)==59 and x0.keys()==x1.keys()
        cl=selections[ident]
        assert {'state-listen.mp4','say-intro-day.mp4'}<=cl.keys()<=x0.keys()
        for f in x0:
            checks=[sha(d/f) for d in roots]
            assert x0[f]['sha256']==checks[0] and x1[f]['sha256']==checks[1]
            assert all(x0[f][k]==x1[f][k] for k in x0[f].keys()-{'bytes','sha256'})
            if f not in cl:
                assert checks[0]==checks[1],(ident,f)
                untouched+=1
                continue
            assert checks[0]!=checks[1] and checks[1]==cl[f]['sha256'], (ident,f)
            assert (roots[1]/f).stat().st_size <= (roots[0]/f).stat().st_size, (ident,f)
            jobs.append((ident,f,roots[0]/f,roots[1]/f))
        aa0={x.name:sha(x) for x in roots[0].glob('*.m4a')}
        aa1={x.name:sha(x) for x in roots[1].glob('*.m4a')}
        desktop=opt.after/'video-mode'/SPEECH/ident
        assert len(aa0)==53 and aa0==aa1=={x.name:sha(x) for x in desktop.glob('*.m4a')}
        aac+=len(aa1)
        assert {x.name:sha(x) for x in (opt.before/'video-mode'/SPEECH/ident).iterdir()}=={x.name:sha(x) for x in desktop.iterdir()}
        sizes=[sum(f.stat().st_size for f in d.iterdir()) for d in roots]
        assert sizes[1]<=min(sizes[0],pub),(ident,sizes,pub)
        totals[ident]=dict(published=pub,comparisonBuild=sizes[0],candidate=sizes[1])
    assert len(jobs)==sum(map(len,selections.values())) and len(jobs)+untouched==354 and aac==318
    evidence={}; samples=[]
    def measure(job):
        ident,f,old,new=job
        return ident,f,pair_metrics(old,new,opt.model)
    with ThreadPoolExecutor(4) as pool:
        for ident,f,(stats,images) in pool.map(measure,jobs):
            evidence[ident+'/'+f]=stats
            print(ident,f,stats,flush=True)
            if f=='say-intro-day.mp4':
                samples.append((ident,images,stats['detailRatio']))
    opt.out.mkdir(exist_ok=True,parents=True)
    sheet(samples,opt.out/'before-after.webp')
    thresholds=dict(minFaceDetailRatio=1.006,maxSkinTemporalRatio=1.12,maxMouthApertureP95=.025,
                    maxMotionLagSamples=0)
    failures=[k for k,x in evidence.items() if x['detailRatio']<thresholds['minFaceDetailRatio'] or
              x['skinTemporalRatio']>thresholds['maxSkinTemporalRatio'] or
              x['mouthApertureP95']>thresholds['maxMouthApertureP95'] or
              x['motionLagSamples'] not in (0,None)]
    receipt=dict(modelSha256=MODEL,release=SPEECH,changedVideo=len(jobs),unchangedVideo=untouched,unchangedAac=aac,
                 mobileBytes=totals,thresholds=thresholds,stats=evidence,failed=failures)
    (opt.out/'media-audit.json').write_text(json.dumps(receipt,indent=2)+'\n')
    assert not failures,failures
    print('QA PASSED',len(evidence),sum(x['faceSamples'] for x in evidence.values()),'samples')


if __name__=='__main__':
    main()
