"""Pack candidate raw ImageGen photos once, then calculate exact-JPEG release evidence."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import argparse, json, math
import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument("assets",type=Path)
ap.add_argument("refs",type=Path)
ap.add_argument("yunet",type=Path)
ap.add_argument("sface",type=Path)
ap.add_argument("out",type=Path)
ap.add_argument("--raw-map",type=Path,help="Map portrait to location to raw ImageGen output; omitted for validation-only")
ap.add_argument("--record-final",action="store_true",help="write proof for existing JPEGs without changing their bytes")
a=ap.parse_args()
root=a.out
scenes=('cafe','evening-street','office','gym')
sources=json.loads(a.raw_map.read_text()) if a.raw_map else None
h=lambda data:sha256(data).hexdigest()
prior={version:json.loads((a.assets/f"selfies-v{version}/checks.json").read_text()) for version in (2,3)}
refs=prior[2]['referenceFiles']
assert refs==prior[3]['referenceFiles'] and len(refs)==6
assert h(a.yunet.read_bytes())=='8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4','wrong YuNet weights'
assert h(a.sface.read_bytes())=='0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79','wrong SFace weights'
cv.setNumThreads(1)
det=cv.FaceDetectorYN.create(str(a.yunet),'',(320,320),.82,.3,100)
rec=cv.FaceRecognizerSF.create(str(a.sface),'')
def feature(data, dimensions=None):
    im=cv.imdecode(np.frombuffer(data,np.uint8),cv.IMREAD_COLOR)
    assert im is not None,'decode failed'
    hei,wid=im.shape[:2]
    assert dimensions in (None,(wid,hei)),'wrong dimensions'
    det.setInputSize((wid,hei))
    result=det.detect(im)[1]
    assert result is not None and len(result)==1,'need exactly one face'
    face=result[0]
    vector=rec.feature(rec.alignCrop(im,face)).reshape(-1)
    norm=np.linalg.norm(vector)
    assert np.isfinite(norm) and norm>0,'nonfinite feature'
    eyes=face[4:8].reshape((2,2))
    dx,dy=eyes[1]-eyes[0]
    metrics=[float(eyes[:,0].mean()/wid),float(eyes[:,1].mean()/hei),
             math.degrees(math.atan2(float(dy),float(dx))),float(np.hypot(dx,dy)/wid)]
    return vector/norm,metrics
vectors={}
for avatar,pinned in refs.items():
    data=(a.refs/f'{avatar}.webp').read_bytes()
    assert h(data)==pinned,'reference bytes differ'
    vectors[avatar]=feature(data)[0]
seen={item['sha256'] for m in prior.values() for item in m['files'].values()}
checks=dict(version=4,metric='OpenCV SFace cosine',referenceFiles=refs,files={})
framing={}
for avatar in refs:
    framing[avatar]={}
    for scene in scenes:
        rel=f'selfies-v4/{avatar}/{scene}.jpg'
        path=root/rel
        try:
            if sources is not None:
                p=sources.get(avatar,{}).get(scene)
                if not p:
                    print(rel,'awaiting raw source');continue
                with Image.open(p) as original:
                    pic=ImageOps.fit(ImageOps.exif_transpose(original).convert('RGB'),(480,640),Image.Resampling.LANCZOS)
                for q in range(94,35,-1):
                    out=BytesIO()
                    pic.save(out,'JPEG',quality=q,subsampling=2,optimize=True)
                    jpg=out.getvalue()
                    if len(jpg)<=60_000:break
            else:
                jpg=path.read_bytes()
            assert 1024<=len(jpg)<=60_000 and h(jpg) not in seen,'size outside limit or duplicate'
            vec,geometry=feature(jpg,(480,640))
            cosine=float(vec@vectors[avatar])
            other=max(float(vec@v) for key,v in vectors.items() if key!=avatar)
            assert cosine>=.6 and cosine>other,f'gate failed (same {cosine:.5f}; other {other:.5f})'
            seen.add(h(jpg))
            details=dict(bytes=len(jpg),sha256=h(jpg),cosine=round(cosine,8),closestOther=round(other,8))
            checks['files'][rel]=details
            framing[avatar][scene]=geometry
            if sources is not None:
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(jpg)
            print(rel,details)
        except (ValueError,AssertionError,FileNotFoundError) as error:
            print(rel,'REJECT:',error)
if len(checks['files'])!=len(refs)*len(scenes):
    raise SystemExit(f"Only {len(checks['files'])}/24 passed the release gate")
manifest=root/'selfies-v4/checks.json'
if sources is not None or a.record_final:
    manifest.write_text(json.dumps(checks,indent=2)+'\n')
    (root/'v4-framing.json').write_text(json.dumps(framing,indent=2)+'\n')
else:
    expected=json.loads(manifest.read_text())
    assert all(expected[key]==checks[key] for key in ('version','metric','referenceFiles')),'manifest header differs'
    assert expected['files'].keys()==checks['files'].keys(),'manifest coverage differs'
    for name,row in checks['files'].items():
        old=expected['files'][name]
        assert row['sha256']==old['sha256'] and row['bytes']==old['bytes'],'manifest bytes differ'
        assert all(abs(row[key]-old[key])<=.0005 for key in ('cosine','closestOther')),'manifest score differs'
