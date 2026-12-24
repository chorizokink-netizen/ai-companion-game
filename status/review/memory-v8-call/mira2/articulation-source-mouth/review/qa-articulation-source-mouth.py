#!/usr/bin/env python3
import pathlib,sys,cv2 as cv,numpy as np,subprocess as sp,hashlib,json
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).parent;src=root/'src';out=root/'articulation-source-mouth';prior=root/'output';cavity=root/'articulation-guarded';cv.setNumThreads(1)
ids=['intro-day','intro-night','rich-mira-joy-01'];proof={p['id']:p for p in json.loads((out/'proof.json').read_text())}
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(path):
 c=cv.VideoCapture(str(path));frames=[]
 while True:
  ok,f=c.read()
  if not ok:break
  frames.append(f)
 c.release();return frames

def area_height(frames,source):
 # Independent optical proxy: use local nose template to stabilize, then threshold local dark region.
 vals=[];templ=None
 for f in frames:
  g=cv.cvtColor(f,cv.COLOR_BGR2GRAY)
  if source:
   if templ is None:templ=g[285:415,282:406].copy()
   score=cv.matchTemplate(g[255:445,252:436],templ,cv.TM_CCOEFF_NORMED);_,_,_,(a,b)=cv.minMaxLoc(score);dx=a-30;dy=b-30
   region=g[428+dy:486+dy,311+dx:411+dx];skin=np.median(g[417+dy:430+dy,320+dx:402+dx]);m=region<skin*.48
  else:
   if templ is None:templ=g[755:875,500:650].copy()
   score=cv.matchTemplate(g[735:895,480:670],templ,cv.TM_CCOEFF_NORMED);_,_,_,(a,b)=cv.minMaxLoc(score);dx=a-20;dy=b-20
   region=g[958+dy:1045+dy,475+dx:682+dx];skin=np.median(g[915+dy:943+dy,485+dx:665+dx]);m=region<skin*.52
  x=m.sum(axis=1);vals.append([int(m.sum()),int((x>x.max()*.33).sum()) if x.max() else 0])
 return np.asarray(vals)

def lagcol(a,b):
 ls=[]
 for lag in range(-5,6):
  x=a[:len(a)+lag] if lag<0 else a[lag:];y=b[-lag:] if lag<0 else b[:len(b)-lag];ls.append([lag,float(np.corrcoef(x,y)[0,1])])
 return dict(zero=ls[5][1],bestLagFrames=max(ls,key=lambda r:r[1])[0],bestLagMs=1000*max(ls,key=lambda r:r[1])[0]/30,lagCurve=ls)
rows=[]
for phrase in ids:
 p=proof[phrase];frames=read(out/f'say-{phrase}.mp4');original=read(src/f'say-{phrase}.mp4');old=read(prior/f'say-{phrase}.mp4');cav=read(cavity/f'say-{phrase}.mp4');N=len(frames);assert N==p['frames']==len(old)==len(cav)
 pv=area_height(frames,False);orig=area_height(original,True);ref=np.stack([np.interp(np.arange(N)/30,np.arange(len(original))/25,orig[:,i]) for i in [0,1]],axis=1)
 # guard continuity, exact PTS, no freeze in active interior. Compare native listen decoder endpoints.
 roi=np.array([f[900:1090,410:735] for f in frames]);diff=np.mean(np.abs(np.diff(roi.astype(np.int16),axis=0)),axis=(1,2,3));start=p['guards']['firstActiveFrame'];end=p['guards']['lastActiveFrame'];hashes=[hashlib.sha256(f.tobytes()).hexdigest() for f in frames]
 s=read(root/'state30'/('night-listen.mp4' if phrase=='intro-night' else 'listen.mp4'))[0];endpoint=np.abs(frames[0].astype(np.int16)-frames[-1].astype(np.int16));s0=np.abs(s.astype(np.int16)-frames[0].astype(np.int16));s1=np.abs(s.astype(np.int16)-frames[-1].astype(np.int16));pts=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','json',str(out/f'say-{phrase}.mp4')]))['frames'];ts=np.array([float(x['best_effort_timestamp_time']) for x in pts]);
 # Compare visible decoded frames from exact matched source, old cavity variant and newly registered variant.
 picks=sorted(set([0,start,round(N*.22),int(pv[:,0].argmax()),round(N*.45),round(N*.58),round(N*.73),end,N-1]));W,H=390,230;sheet=Image.new('RGB',(W*len(picks),(H+25)*4),(22,22,22));d=ImageDraw.Draw(sheet)
 for j,k in enumerate(picks):
  srcframe=original[min(len(original)-1,round(k*25/30))];ims=[Image.fromarray(cv.cvtColor(srcframe[410:505,285:445],cv.COLOR_BGR2RGB)).resize((W,H),Image.Resampling.LANCZOS),*[Image.fromarray(cv.cvtColor(f[k][880:1110,380:770],cv.COLOR_BGR2RGB)) for f in [old,cav,frames]]]
  for i,im in enumerate(ims):
   sheet.paste(im,(j*W,i*(H+25)+25));d.text((j*W+3,i*(H+25)+4),f'{k/30:.3f}s | {['motion reference V3 (NOT identity)','prior optical diagnostic','rejected old-donor pixels','V8-derived oral edit only'][i]}',fill='white')
 sheet.save(out/f'{phrase}-decoded-comparison.webp',lossless=True)
 # full frames at same PTS of 3 peak/closed/start positions, review-only scaled thumbnails
 fullp=sorted({0,int(pv[:,0].argmax()),round(N*.58),N-1});full=Image.new('RGB',(270*len(fullp),510),(22,22,22));d=ImageDraw.Draw(full)
 for i,k in enumerate(fullp):
  im=Image.fromarray(cv.cvtColor(frames[k],cv.COLOR_BGR2RGB));im.thumbnail((270,480));full.paste(im,(270*i,25));d.text((270*i+3,4),f'{k/30:.3f}s native 1080 decoded',fill='white')
 full.save(out/f'{phrase}-full-review.webp',quality=92)
 a=src/f'say-{phrase}.m4a';b=out/a.name;assert sha(a)==sha(b)
 outside=[]
 for k in sorted({0,start,N//4,N//2,3*N//4,end,N-1}):
  v=np.abs(frames[k].astype(np.int16)-cav[k].astype(np.int16));v[865:1125,365:785]=0
  outside.append(dict(frame=k,decodedOutsideVsPreviousSameRigMAE=float(v.sum()/(v.size-(1125-865)*(785-365)*3)),decodedOutsideMax=int(v.max())))
 row=dict(id=phrase,frames=N,outsideRawChecks=p['outsideRawChecks'],outsideDecodedSampleChecks=outside,referenceImageSha256=p['referenceImageSha256'],ptsStart=float(ts[0]),ptsMax30fpsError=float(np.max(np.abs(ts-np.arange(N)/30))),decodedUniqueFrames=len(set(hashes)),activeDuplicatePairs=sum(a==b for a,b in zip(hashes[start:end],hashes[start+1:end+1])),rawGuardEndpointsIdentical=p['rawEndpointIdentical'],decodedEndpointMAE=float(endpoint.mean()),decodedEndpointMax=int(endpoint.max()),firstVsListenMAE=float(s0.mean()),lastVsListenMAE=float(s1.mean()),activeFrameMAEmean=float(diff[start:end].mean()),activeFrameMAEp95=float(np.percentile(diff[start:end],95)),peakMouthFrameMAE=float(diff.max()),peakMouthFrameMAEFrame=int(diff.argmax()+1),guardOnsetAdjacentMAE=diff[:start].tolist(),guardTailAdjacentMAE=diff[end:].tolist(),opticalDarkAreaCorrelation=lagcol(ref[:,0],pv[:,0]),opticalDarkHeightCorrelation=lagcol(ref[:,1],pv[:,1]),sourceAudioSha256=sha(a),outputAudioSha256=sha(b),imageSha256=sha(out/f'{phrase}-decoded-comparison.webp'),note='Motion-only optical temporal proxy, not independent utterance phoneme alignment; exact original AAC unchanged. Localized synthetic source edit only, no older donor pixels. Not production approval.')
 rows.append(row);(out/'decoded-qa.json').write_text(json.dumps(rows,indent=2));print(phrase,dict((k,v) for k,v in row.items() if k not in ['opticalDarkAreaCorrelation','opticalDarkHeightCorrelation','guardOnsetAdjacentMAE','guardTailAdjacentMAE']),float(row['opticalDarkAreaCorrelation']['zero']),float(row['opticalDarkHeightCorrelation']['zero']),flush=True)
