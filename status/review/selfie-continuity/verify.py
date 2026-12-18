"""Pack/rescore exact game JPEG stills against the six frozen released WebP refs."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import argparse, csv, json, math
import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

SCENES = ('cafe','office','gym','street','park','library','kitchen','window')
TIMES = ('day','dusk')
MODELS = {
    'yunet': '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    'sface': '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
}
def digest(body):
    return sha256(body).hexdigest()

def compress(pic):
    pic = ImageOps.fit(pic.convert('RGB'), (480,640), Image.Resampling.LANCZOS)
    for quality in range(94,35,-1):
        output = BytesIO()
        pic.save(output, 'JPEG', quality=quality, subsampling=2, optimize=True)
        if output.tell() <= 45_000:
            return output.getvalue()
    raise ValueError('JPEG could not fit')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path)
    parser.add_argument('refs', type=Path)
    parser.add_argument('models', type=Path)
    parser.add_argument('--sources', type=Path, help='Pack crops from recorded original ImageGen outputs.')
    parser.add_argument('--report', type=Path)
    parser.add_argument('--model-provenance', type=Path, help='Approved per-portrait wardrobe and hair descriptions.')
    parser.add_argument('--allow-partial', action='store_true', help='Check intake only; never records the production manifest.')
    args = parser.parse_args()
    prior = [json.loads((args.assets/f'selfies-v{n}/checks.json').read_text()) for n in (2,3,4)]
    refs = prior[0]['referenceFiles']
    assert all(m['referenceFiles']==refs for m in prior)
    for name,pin in MODELS.items():
        assert digest((args.models/f'{name}.onnx').read_bytes())==pin, f'Wrong {name} weights'
    cv.setNumThreads(1)
    detector=cv.FaceDetectorYN.create(str(args.models/'yunet.onnx'),'',(320,320),.82,.3,100)
    recognizer=cv.FaceRecognizerSF.create(str(args.models/'sface.onnx'),'')
    def feature(blob, shape=None):
        image=cv.imdecode(np.frombuffer(blob,np.uint8),cv.IMREAD_COLOR)
        assert image is not None, 'decode failed'
        height,width=image.shape[:2]
        assert shape in (None,(width,height)), 'dimensions differ'
        detector.setInputSize((width,height))
        hits=detector.detect(image)[1]
        assert hits is not None and len(hits)==1, 'need exactly one face'
        face=hits[0]
        vector=recognizer.feature(recognizer.alignCrop(image,face)).reshape(-1)
        norm=np.linalg.norm(vector)
        assert np.isfinite(norm) and norm>0,'nonfinite feature'
        eyes=face[4:8].reshape((2,2))
        dx,dy=eyes[1]-eyes[0]
        framing={
            'eyesX':float(eyes[:,0].mean()/width),
            'eyesY':float(eyes[:,1].mean()/height),
            'roll':math.degrees(math.atan2(float(dy),float(dx))),
            'width':float(face[2]/width),
        }
        return vector/norm,framing
    vectors={}
    for portrait,pinned in refs.items():
        data=(args.refs/f'{portrait}.webp').read_bytes()
        assert digest(data)==pinned, f'Frozen ref differs: {portrait}'
        vectors[portrait]=feature(data)[0]
    target=args.assets/'selfies-v5'
    existing=json.loads((target/'checks.json').read_text()) if not args.sources else None
    if existing:
        assert existing['version']==5 and existing['metric']=='OpenCV SFace cosine'
        assert existing['referenceFiles']==refs
    raw=json.loads(args.sources.read_text()) if args.sources else None
    looks=json.loads(args.model_provenance.read_text()) if args.model_provenance else existing.get('looks',{}) if existing else {}
    seen={proof['sha256'] for m in prior for proof in m['files'].values()}
    approved={}
    sources={}
    problems=[]
    for portrait in refs:
        for time in TIMES:
            for scene in SCENES:
                rel=f'selfies-v5/{portrait}/{time}-{scene}.jpg'
                path=args.assets/rel
                try:
                    row=raw.get(rel) if raw is not None else existing['files'].get(rel)
                    if row is None:
                        raise ValueError('missing approved presentation')
                    approved_visual=row.get('visualContinuity') is True
                    source_sha=row.get('sourceSha256')
                    crop=row.get('crop')
                    if raw is not None:
                        original=Path(row['path'])
                        content=original.read_bytes()
                        if row.get('keepJpeg'):
                            jpg=content
                            assert digest(jpg)==row['sha256'],'recovered file SHA differs'
                            source_sha=row['sourceSha256']
                        else:
                            source_sha=digest(content)
                            if row.get('sourceSha256'):
                                assert source_sha==row['sourceSha256'],'review source differs'
                            with Image.open(BytesIO(content)) as atlas:
                                assert atlas.size==(1536,1024), 'atlas axes differ'
                                cell=row['atlasCell']
                                x,y=(cell%4)*384,(cell//4)*512
                                crop=[x+3,y+3,x+381,y+509]
                                jpg=compress(atlas.crop(crop))
                        sources.setdefault(portrait+'/'+time, set()).add(source_sha)
                    else:
                        jpg=path.read_bytes()
                    with Image.open(BytesIO(jpg)) as encoded:
                        assert encoded.format=='JPEG' and encoded.size==(480,640) and not encoded.getexif(),'unexpected file encoding'
                    sha=digest(jpg)
                    assert 1024<=len(jpg)<=60_000 and sha not in seen,'size outside limit or duplicate'
                    vector,framing=feature(jpg,(480,640))
                    same=float(vector@vectors[portrait])
                    other=max(float(vector@v) for key,v in vectors.items() if key!=portrait)
                    assert .6<=same<=1.00001 and same>other, f'same {same:.5f}; other {other:.5f}'
                    metadata=dict(bytes=len(jpg),sha256=sha,cosine=round(same,8),closestOther=round(other,8),
                        look=portrait,time=time,scene=scene,sourceSha256=source_sha,
                        visualContinuity=approved_visual,framing=framing,crop=crop,atlasCell=row.get('atlasCell'))
                    if not args.allow_partial:
                        assert approved_visual, 'no independent visual review'
                    if existing:
                        for k in ('bytes','sha256','look','time','scene'):
                            assert row[k]==metadata[k],f'{k} differs in recorded manifest'
                        for k in ('cosine','closestOther'):
                            assert abs(row[k]-metadata[k])<=.0005,f'{k} differs in recorded manifest'
                    elif not args.allow_partial:
                        path.parent.mkdir(parents=True,exist_ok=True)
                        path.write_bytes(jpg)
                    seen.add(sha)
                    approved[rel]=metadata
                    print(f'{rel}: {same:.5f}, {len(jpg)} bytes')
                except (AssertionError,ValueError,FileNotFoundError) as error:
                    problems.append((rel,str(error)))
                    print(f'{rel}: REJECT: {error}')
    print(f'{len(approved)}/96 validated; {len(problems)} rejected')
    if args.allow_partial:return
    assert len(approved)==96 and all(looks.get(ref,{}).get(k) for ref in refs for k in ('outfit','hair')), 'Incomplete album; do not activate'
    if raw is not None:
        checks=dict(version=5,metric='OpenCV SFace cosine',referenceFiles=refs,looks=looks,
            sources={k:sorted(v) for k,v in sources.items()},files=approved)
        (target/'checks.json').write_text(json.dumps(checks,indent=2,ensure_ascii=False)+'\n')
    if args.report:
        args.report.parent.mkdir(parents=True,exist_ok=True)
        with args.report.open('w',newline='') as handle:
            table=csv.writer(handle,lineterminator="\n")
            table.writerow(['portrait','photos','minCosine','meanCosine','maxBytes'])
            for portrait in refs:
                rows=[proof for proof in approved.values() if proof['look']==portrait]
                table.writerow([portrait,len(rows),f"{min(row['cosine'] for row in rows):.5f}",
                    f"{sum(row['cosine'] for row in rows)/len(rows):.5f}",max(row['bytes'] for row in rows)])

if __name__=='__main__':main()
