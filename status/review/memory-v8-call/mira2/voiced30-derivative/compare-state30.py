import cv2 as cv,numpy as np,json,pathlib,subprocess as sp,hashlib
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).parent;cv.setNumThreads(1)
expected=json.loads('{"listen":"994a925773c01168d7b8db5a2b3f71d115c06617c7093424060a584666378697","smile":"92338abb80cd5641a3b05f5c353e62366240495e97f70a870c612aa99c24b8d7","empathy":"8c39f510c65113366cc531ac125d70326731f9a6226017038648b0b10e1b9881","think":"56386f1d43ac4e400dd81317fab5399230d2d0d2a36bcedf70faba783dabe684","hello":"1bc8aeefa1b1574146b1473da534539e351b0d744d3e259ef989bfcdc0c4e2a1","quiet-laugh":"efc112bd33907ac4f7a83f1d5a83ece71f14dbd1b951697a23e7685fec4913e2","surprise":"21653ec71bcda7bb86f1ec08bfd76118a0d96c4f6b94551d770f40659707dbb9","nod":"888318f843e66c32f8bfa92d30b654b42673f1bbaf63e872e6a4d17e8dad3a4f","no":"bfde315e42772a8428a5d071a01d6189b0202389adf4db3189272383a238bf1d","side-glance":"5429c886da9996a386507bb74871f9402f8188aeff5c841796fad0d719558907","yawn":"234867cac065fb87a1f2034f0681ec36d8d8fb1458a2ea3f518038c7392d8c7a","night-listen":"adc5521cdd091c4efdbf7f59656d54e03fd0f77b011138eb15fa613371a88be2","night-smile":"530b2b036b1dcbb7c8504f056cc923247262c7f69b3e0c1e7d19ab5b30dd1cc7"}')
sha=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
report=[]
for name,hash0 in expected.items():
 a=root/'original25'/(name+'.mp4');b=root/'state30'/(name+'.mp4');assert sha(a)==hash0
 def select(p,stride):
  cap=cv.VideoCapture(str(p));frames=[];i=0
  while True:
   ok,f=cap.read()
   if not ok:break
   if i%stride==0:frames.append(cv.resize(f,(270,480),interpolation=cv.INTER_AREA))
   i+=1
  cap.release();return frames
 x=select(a,5);y=select(b,6);N=min(len(x),len(y));mae=[float(np.mean(np.abs(x[i].astype(np.int16)-y[i].astype(np.int16)))) for i in range(N)]
 picks=sorted(set([0,N//2,int(np.argmax(mae)),N-1]));sheet=Image.new('RGB',(540*len(picks),510),(20,20,20));d=ImageDraw.Draw(sheet)
 for n,i in enumerate(picks):
  sheet.paste(Image.fromarray(cv.cvtColor(x[i],cv.COLOR_BGR2RGB)),(n*540,29));sheet.paste(Image.fromarray(cv.cvtColor(y[i],cv.COLOR_BGR2RGB)),(n*540+270,29));d.text((n*540+3,5),f'{i*.2:.2f}s original25 / native derivative30, MAE {mae[i]:.2f}',fill='white')
 sheet.save(root/'state30'/(name+'-original25-matched.webp'),quality=85)
 row=dict(state=name,original25Sha256=sha(a),derivative30Sha256=sha(b),matchedTimestamps=N,intervalSeconds=.2,rgbMAEMean=float(np.mean(mae)),rgbMAEMax=max(mae),note='Both encoded video files decoded and spatially reduced to 270x480 only for evidence metric; source video dimensions unchanged. Matched timestamps exact 200ms multiples. Not a physical/device FPS test.');print(row,flush=True);report.append(row)
 (root/'state30'/'matched-25-vs-30.json').write_text(json.dumps(report,indent=2))
