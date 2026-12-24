import sys,pathlib,numpy as np,cv2 as cv,subprocess as sp,json,hashlib,shutil
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).parent;sys.path.insert(0,str(root/'src'));import render
render.FPS=30;cv.setNumThreads(1);src=root/'src';prior=root/'output';out=root/'cavity-variant';out.mkdir(exist_ok=True)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(p):return json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames,duration:format=duration','-of','json',str(p)]))
def donors(phrase,tr):
 c=cv.VideoCapture(str(src/f'say-{phrase}.mp4'));res=[]
 for k,row in enumerate(tr):
  ok,f=c.read();assert ok;dx,dy=row[4:].astype(int);roi=cv.cvtColor(f[430+dy:486+dy,295+dx:420+dx],cv.COLOR_BGR2RGB);g=cv.cvtColor(roi,cv.COLOR_RGB2GRAY);skin=float(np.percentile(g,85));m=g<skin*.40
  n,labels,st,cent=cv.connectedComponentsWithStats(m.astype(np.uint8)); valid=[i for i in range(1,n) if 5<cent[i,0]<120 and 8<cent[i,1]<48];
  if not valid:res.append(None);continue
  i=max(valid,key=lambda i:st[i,4]);x,y,w,h,area=st[i]
  if area<130 or h<5 or w<24:res.append(None);continue
  # Only genuine near-neutral bright enamel pixels adjacent to dark oral space, no painted teeth.
  dark=(labels==i).astype(np.uint8);near=cv.dilate(dark,np.ones((13,9),np.uint8));rgb=roi.astype(float);spread=np.max(rgb,axis=2)-np.min(rgb,axis=2);teeth=(g>skin*.72)&(spread<45)&(near>0);Y,X=np.indices(g.shape);teeth &= (X>x+2)&(X<x+w-2)&(Y>=y-7)&(Y<=y+h-2)
  support=(dark>0)|teeth;pts=np.column_stack(np.where(support)[::-1]).astype(np.int32)
  hull=cv.convexHull(pts);mask=np.zeros_like(g);cv.fillConvexPoly(mask,hull,255);bx,by,bw,bh=cv.boundingRect(hull)
  if bw<24 or bh<6:res.append(None);continue
  # Preserve only measured cavity pixels; hull closes small teeth/cavity gaps; no lip/skin outside.
  mask=cv.GaussianBlur(mask,(3,3),0)/255.
  res.append(dict(roi=roi,mask=mask.astype(np.float32),box=(bx,by,bw,bh),dark=int(area),teeth=int(teeth.sum()),skin=skin,frame=k))
 c.release();return res
class Driven(render.Person):
 def __init__(self,id,p,track,donors):super().__init__(id,p);self.track=track;self.donors=donors;self.n=0;self.receipt=[]
 def state(self,name,n,N,bs):
  z=super().state(name,n,N,bs)
  if not z:z={'close':0,'gx':0,'gy':0,'brow':0,'inner':0,'smile':0,'jaw':0,'purse':0,'yaw':0,'pitch':0,'roll':0,'shoulder':0,'camera':0}
  jaw,purse,smile=self.track[n];z.update(jaw=float(jaw),purse=float(purse),smile=float(smile));return z
 def mouth(self,out,smile,jaw,purse):
  super().mouth(out,smile,jaw,purse)
  n=self.n;d=self.donors[min(len(self.donors)-1,round(n*25/30))]
  if d is None or jaw<13:return
  a,b,c,e=self.mb;dst=out[b:e,a:c];x,y=self.mxx,self.myy;m,cy,w,slope=self.m
  # Analytic V8 cavity; constrain transfer inside narrow inner lip aperture with a 2 px soft interior margin.
  f=(x-m)/w;arch=render.clamp(1-f*f)**.75;center=self.mcenter
  upper=center-4*arch-jaw*.24*arch;lower=center+5*arch+jaw*.64*arch;lower=np.maximum(lower,upper+.7)
  fy=(y-upper)/np.maximum(lower-upper,1);fx=(x-m)/(w*.82)
  interior=render.sm((y-upper-1.6)/3.2)*render.sm((lower-y-1.6)/3.2)*render.sm((1-np.abs(fx))/.12)
  bx,by,bw,bh=d['box'];mapx=(bx+(fx+1)*.5*(bw-1)).astype(np.float32);mapy=(by+fy*(bh-1)).astype(np.float32)
  donor=cv.remap(d['roi'],mapx,mapy,cv.INTER_LINEAR,borderMode=cv.BORDER_CONSTANT)
  support=cv.remap(d['mask'],mapx,mapy,cv.INTER_LINEAR,borderMode=cv.BORDER_CONSTANT)
  # Match surrounding skin exposure only; retain donor chroma ratios, no fabricated teeth.
  targetSkin=float(np.median(cv.cvtColor(out[cy-110:cy-75,m-65:m+65],cv.COLOR_RGB2GRAY)))
  gain=np.clip(targetSkin/d['skin'],.4,1.15);donor=np.clip(donor.astype(np.float32)*gain,0,255)
  alpha=np.clip(interior*support*render.sm((jaw-13)/8),0,1);mask=alpha>.01
  if not mask.any():return
  original=dst.copy();dst[:]=np.rint(dst*(1-alpha[...,None])+donor*alpha[...,None]).astype(np.uint8)
  changed=np.any(original!=dst,axis=2); assert not np.any(changed & (alpha<=0));
  self.receipt.append(dict(frame=n,donorFrame=d['frame'],jaw=float(jaw),donorDark=d['dark'],donorEnamelCandidate=d['teeth'],changedPixels=int(changed.sum()),blendPixels=int(mask.sum()),gain=float(gain)))
report=[]
for phrase in ['intro-day','intro-night','rich-mira-joy-01']:
 tr=json.loads((prior/f'{phrase}-trajectory.json').read_text());vals=np.array(tr['source25fps']);track=np.array(tr['controls30fps']);N=len(track);ds=donors(phrase,vals);person=Driven('mira-2',src/'mira-2.png',track,ds);person.is_night=phrase=='intro-night';name='night-listen' if person.is_night else 'listen';dst=out/f'say-{phrase}.mp4';proc=sp.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','1080x1920','-framerate','30','-i','-','-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','250','-an','-movflags','+faststart',str(dst)],stdin=sp.PIPE)
 for n in range(N):
  person.n=n;f=person.frame(person.is_night,name,n,N,[]);proc.stdin.write(f.tobytes())
 proc.stdin.close();assert proc.wait()==0;audio=prior/f'say-{phrase}.m4a';aout=out/audio.name;shutil.copyfile(audio,aout);assert sha(audio)==sha(aout)
 vi=probe(dst);ai=probe(aout);assert vi['streams'][0]['r_frame_rate']=='30/1' and abs(float(vi['format']['duration'])-float(ai['format']['duration']))<=.034
 # Decoded native paired crops at top-aperture frames and low-aperture controls.
 top=sorted(person.receipt,key=lambda x:x['changedPixels'],reverse=True)[:4];picks=sorted({0,N-1,*[x['frame'] for x in top]});A=cv.VideoCapture(str(prior/dst.name));B=cv.VideoCapture(str(dst));sheet=Image.new('RGB',(385*len(picks),515),(20,20,20));draw=ImageDraw.Draw(sheet)
 for col,k in enumerate(picks):
  A.set(cv.CAP_PROP_POS_FRAMES,k);B.set(cv.CAP_PROP_POS_FRAMES,k);ok,a=A.read();ok2,b=B.read();assert ok and ok2;
  for y,x in [(25,a),(280,b)]:sheet.paste(Image.fromarray(cv.cvtColor(x[875:1105,365:750],cv.COLOR_BGR2RGB)),(385*col,y))
  draw.text((385*col+4,3),f'{k/30:.3f}s old',fill='white');draw.text((385*col+4,258),'donor cavity',fill='white')
 sheet.save(out/f'{phrase}-decoded-crops.webp',lossless=True)
 row=dict(id=phrase,frames=N,output=vi,audio=ai,outputSha256=sha(dst),outputAudioSha256=sha(aout),priorSha256=sha(prior/dst.name),donorSourceSha256=sha(src/f'say-{phrase}.mp4'),donorFramesUsable=sum(x is not None for x in ds),transferredFrames=len(person.receipt),enamelCandidateFrames=sum(x['donorEnamelCandidate']>0 for x in person.receipt),maxChangedPixels=max(x['changedPixels'] for x in person.receipt),transferReceipts=person.receipt,note='Only actual dark oral cavity and near-neutral bright donor pixels from registered same matched V3 frame, blended inside modeled V8 inner aperture. Heuristic segmentation; independent phoneme validation not available.')
 report.append(row);(out/'proof.json').write_text(json.dumps(report,indent=2));print(phrase,sha(dst),'transferred',len(person.receipt),'enamel',row['enamelCandidateFrames'],flush=True)
