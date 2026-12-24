#!/usr/bin/env python3
"""Mira 2 diagnostic driven by independent MFA phone intervals and exact V8 source portrait. No old identity pixels, no new audio, not a production approval."""
import sys,pathlib,numpy as np,cv2 as cv,subprocess as sp,json,hashlib,shutil, math
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).parent;sys.path.insert(0,str(root/'src'));import render
cv.setNumThreads(1);render.FPS=30;src=root/'src';prior=root/'output';out=root/'articulation-phoneme-eased';out.mkdir(exist_ok=True)
ids=['intro-day','intro-night','rich-mira-joy-01']
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(p):return json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames,duration:format=duration','-of','json',str(p)]))
# Target and donor neutral landmarks manually measured from existing crops, not redrawn.
cx,cy=577.,989.;sx,sy=2.64,2.4
x0,y0,x1,y1=380,880,770,1110;Y,X=np.mgrid[y0:y1,x0:x1].astype(np.float32)
f=(X-cx)/119;arch=np.clip(1-f*f,0,1)**.70;center=989+.025*(X-cx)-3*arch
upper0=center-2.7*arch;lower0=center+3.3*arch
DYY,DXX=np.mgrid[:60,:125].astype(np.float32)
# One source-derived edit of exact V8 photo; only the measured aperture is ever sampled.
reference=root.parent/'generated_images/exec-ff9230a0-65dd-48c8-9f26-82a3c34cd4e3.png'
ref=np.asarray(Image.open(reference).convert('RGB').resize((1080,1920),Image.Resampling.LANCZOS))
gx=np.array([485,495,510,525,540,555,570,585,600,615,630,645,660,674,688],np.float32)
gt=np.array([993,986,982,978,976,974,974,974,975,976,977,980,984,990,995],np.float32)
gb=np.array([993,1000,1007,1012,1018,1020,1023,1024,1022,1019,1015,1009,1004,1000,995],np.float32)
# Measured registration: original aperture center ~577,990; derived center ~577,999.
# Fixed X alignment prevents teeth sliding laterally with each phoneme.
refDaySkin=np.median(ref[915:942,488:655].astype(np.float32),axis=(0,1))


def mouthmask(roi):
 g=cv.cvtColor(roi,cv.COLOR_RGB2GRAY);skin=float(np.percentile(g,85));Yd,Xd=np.indices(g.shape);zone=(Xd>=12)&(Xd<=115)&(Yd>=14)&(Yd<=43)
 dark=(g<skin*.45)&zone
 n,l,st,cent=cv.connectedComponentsWithStats(dark.astype(np.uint8));valid=[i for i in range(1,n) if 15<cent[i,0]<115 and 14<cent[i,1]<43 and st[i,4]>=5]
 if not valid:return np.zeros(g.shape,np.float32),skin,0,0,np.array([66,29,25,5.],np.float32),np.array([28,12,10.],np.float32)
 m=np.isin(l,valid);ys,xs=np.where(m);near=cv.dilate(m.astype(np.uint8),np.ones((13,23),np.uint8))
 rgb=roi.astype(np.float32);spread=np.max(rgb,axis=2)-np.min(rgb,axis=2)
 teeth=(spread<58)&(g>skin*.72)&zone&(near>0)&(Xd>max(12,xs.min()-12))&(Xd<min(115,xs.max()+12))&(Yd>=ys.min()-10)&(Yd<=ys.max()+4)
 supp=m|teeth;pts=np.column_stack(np.where(supp)[::-1]).astype(np.int32)
 if len(pts)<11:return np.zeros(g.shape,np.float32),skin,int(m.sum()),int(teeth.sum()),np.array([66,29,25,5.],np.float32),np.median(roi[m],axis=0)
 hull=cv.convexHull(pts);outmask=np.zeros(g.shape,np.uint8);cv.fillConvexPoly(outmask,hull,255);mask=cv.GaussianBlur(outmask,(3,3),0).astype(np.float32)/255
 ys,xs=np.where(mask>.55);left,right=np.percentile(xs,[3,97]);top,bottom=np.percentile(ys,[2,98]);geom=np.array([(left+right)*.5,(top+bottom)*.5,np.clip((right-left+3)*sx*.5,12,108),np.clip((bottom-top+2)*sy,5,45)],np.float32)
 return mask,skin,int(m.sum()),int(teeth.sum()),geom,np.median(roi[m],axis=0)

def registered_rois(phrase):
 cap=cv.VideoCapture(str(src/f'say-{phrase}.mp4'));vals=np.array(json.loads((prior/f'{phrase}-trajectory.json').read_text())['source25fps']);frames=[]
 for row in vals:
  ok,fr=cap.read();assert ok;dx,dy=row[4:].astype(int);frames.append(cv.cvtColor(fr[425+dy:485+dy,305+dx:430+dx],cv.COLOR_BGR2RGB))
 cap.release();return frames,vals

def disflow(a,b):
 dis=cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM);dis.setUseSpatialPropagation(True)
 return dis.calc(cv.cvtColor(a,cv.COLOR_RGB2GRAY),cv.cvtColor(b,cv.COLOR_RGB2GRAY),None)

def interpolate_rois(frames,N):
 # Local bidirectional source optical interpolation. Actual native 30 Hz PTS, no whole frame upscale.
 flows=[(disflow(a,b),disflow(b,a)) for a,b in zip(frames,frames[1:])]; result=[]
 for n in range(N):
  k=min((len(frames)-1),n*25/30);i=int(k);w=k-i
  if w<1e-5 or i==len(frames)-1:result.append(frames[i].copy()); continue
  fa,fb=flows[i];a=cv.remap(frames[i],DXX-w*fa[:,:,0],DYY-w*fa[:,:,1],cv.INTER_CUBIC,borderMode=cv.BORDER_REFLECT_101)
  b=cv.remap(frames[i+1],DXX-(1-w)*fb[:,:,0],DYY-(1-w)*fb[:,:,1],cv.INTER_CUBIC,borderMode=cv.BORDER_REFLECT_101)
  result.append(cv.addWeighted(a,1-w,b,w,0))
 return result

def smooth_arr(v):
 v=np.asarray(v,np.float32);return .15*np.vstack([v[:1],v[:-1]])+.70*v+.15*np.vstack([v[1:],v[-1:]])

def phoneme_geometry(phrase,motion,N):
 # Alignment was produced from exact AAC, independently of any motion.
 path=root.parent/'mira2-alignment'/'qa'/'phone-intervals.json'
 intervals=json.loads(path.read_text())[phrase]
 # [aperture half-width, opening height, lip width scale]. Target controls jaw and lip geometry,
 # not independent teeth. These are approximate viseme classes, not certified anatomy.
 def target(phone,old):
  if not phone or phone[:1] in ('p','b','m'):return np.array([old[2],4.,1.],np.float32)
  if phone in ('u','ʊ'):return np.array([62.,22.,.70],np.float32)
  if phone in ('ɔ','o'):return np.array([72.,29.,.76],np.float32)
  if phone in ('ɑ','a','ɐ'):return np.array([91.,37.,.96],np.float32)
  if phone in ('i','ɪ','j'):return np.array([97.,16.,1.08],np.float32)
  if phone in ('e','ɛ'):return np.array([94.,25.,1.03],np.float32)
  if phone.startswith(('ʃ','tʃ','ʒ','t̪s̪','tsʲ')):return np.array([76.,16.,.84],np.float32)
  if phone.startswith(('ʋ','f')):return np.array([88.,10.,.98],np.float32)
  return np.array([np.clip(old[2],72,99),np.clip(old[3],12,26),np.clip(old[4],.9,1.05)],np.float32)
 vals=[];labels=[]
 for n in range(N):
  t=n/30
  idx=next((i for i,(a,b,phone) in enumerate(intervals) if a<=t<b),len(intervals)-1)
  a,b,phone=intervals[idx];old=motion[n].copy();v=target(phone,old)
  closed=(not phone or phone[:1] in ('p','b','m'))
  # Keep true closures through at least one sampled frame of each stop/nasal; allow
  # coarticulation outside that interval. Soft 33ms neighboring approach for other calls.
  if not closed:
   if idx>0:
    prev=intervals[idx-1][2]
    # Explicit closure remains closed. For an utterance onset or post-stop
    # release, ease the opening over 2–3 native samples rather than one frame.
    prevClosed=not prev or prev[:1] in ('p','b','m')
    win=min(.067,max(.034,(b-a)*.75)) if prevClosed else .0333
    if t-a<win:
     q=target(prev,old);k=float(render.sm((t-a)/win if prevClosed else (t-a+.0167)/.05));v=q*(1-k)+v*k
   if idx+1<len(intervals):
    nxt=intervals[idx+1][2]
    nextClosed=not nxt or nxt[:1] in ('p','b','m')
    win=min(.067,max(.034,(b-a)*.75)) if nextClosed else .0333
    if b-t<win:
     q=target(nxt,old);k=float(render.sm((b-t)/win if nextClosed else (b-t+.0167)/.05));v=q*(1-k)+v*k
  old[2:]=v
  vals.append(old);labels.append(dict(frame=n,t=t,phone=phone,closed=closed,hw=float(v[0]),height=float(v[1]),widthscale=float(v[2])))
 return np.array(vals,np.float32),labels

def audio_envelope(path,N):
 samples=np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',str(path),'-f','f32le','-ac','1','-ar','16000','-']),dtype=np.float32)
 rms=[]
 for n in range(N):
  i=round(n*16000/30);j=round((n+1)*16000/30);q=samples[i:min(j,len(samples))];rms.append(float(np.sqrt(np.mean(q*q))) if len(q) else 0.)
 activity=np.flatnonzero(np.array(rms)>.015)
 # Ease during actual silence only; no audio/viseme timing offset, no speech alteration.
 start=max(2,min(5,int(activity[0])-1));end=max(3,min(7,N-4-int(activity[-1])-1));w=np.array([render.sm(min(n/start,(N-4-n)/end)) for n in range(N)],np.float32)
 return rms,w,dict(firstActiveFrame=int(activity[0]),lastActiveFrame=int(activity[-1]),fadeInFrames=start,fadeOutFrames=end,neutralTailFrames=4,tailKeyframe=N-4)

class Driven(render.Person):
 def __init__(self,id,p,rois,raw,motion,envelope):
  super().__init__(id,p);self.rois=rois;self.raw=raw;self.motion=motion;self.envelope=envelope;self.n=0;self.receipt=[]
 def state(self,name,n,N,bs):
  z=super().state(name,n,N,bs)
  if not z:z={'close':0,'gx':0,'gy':0,'brow':0,'inner':0,'smile':0,'jaw':0,'purse':0,'yaw':0,'pitch':0,'roll':0,'shoulder':0,'camera':0}
  # Body motion remains the existing V8 rig; mouth is driven only while the synced donor articulates.
  z.update(jaw=float(self.envelope[n]));return z
 def mouth(self,outframe,smile,jaw,purse):
  n=self.n;roi=self.rois[n];mask,skin,dark,teeth,_,darkRGB=self.raw[n];mx,my,hw,height,widthscale=self.motion[n];w=float(self.envelope[n]);inp=outframe[y0:y1,x0:x1].copy()
  opening=max(0.,float(height)-5.);strength=w*float(render.sm(opening/7))
  if strength<.001:return
  # Shape is a smooth envelope driven by measured donor aperture, not independent stretched teeth.
  xx=(X-cx)/max(1,float(hw));shape=np.clip(1-xx*xx,0,1)**.70
  t=upper0-height*.30*shape*w;bot=lower0+height*.55*shape*w
  yy=render.piece(Y,center,upper0,lower0,t,bot,85);yy=Y+(yy-Y)*render.sm(arch/.43)
  xmap=X+(X-cx)*(1/np.clip(widthscale,.70,1.08)-1)*render.ga(X,Y,cx,cy,105,47)*w
  mapped=cv.remap(inp,(xmap-x0).astype(np.float32),(yy-y0).astype(np.float32),cv.INTER_CUBIC,borderMode=cv.BORDER_REFLECT_101).astype(np.float32)
  # Source-derived oral interior only. The existing older V3 face supplies no pixels.
  # Register upper enamel to the upper lip and lower enamel to the lower lip.
  # Maintain local 1:1 vertical scale near teeth; compress/stretch dark middle cavity only.
  gX=(X-cx)/max(.75,float(widthscale))+577.
  rtop=np.interp(gX,gx,gt).astype(np.float32);rbot=np.interp(gX,gx,gb).astype(np.float32)
  span=np.maximum(bot-t,.05);pos=np.clip(Y-t,0,span)
  u=np.minimum(15.,span*.70);l=np.minimum(8.,span*.27)*render.sm((span-10)/13.)
  rspan=np.maximum(rbot-rtop,.05)
  # If the mouth is nearly closed, hide the lower row rather than flattening enamel.
  lowerVisible=render.sm((span-10)/13.)
  rtopInner=rtop+np.minimum(u,rspan*.38)
  rbotInner=rbot-8.-(1-lowerVisible)*4.
  rbotInner=np.maximum(rbotInner,rtopInner+.1)
  mid=np.clip((pos-u)/np.maximum(span-u-l,.2),0,1)
  upperY=rtop+np.minimum(pos,rspan*.40)
  lowerY=rbot-(span-pos)
  gY=np.where(pos<u,upperY,np.where((pos>span-l)&(l>.1),lowerY,rtopInner+(rbotInner-rtopInner)*mid)).astype(np.float32)
  oralMask=(gX>gx.min()+1)&(gX<gx.max()-1)&(gY>rtop+.6)&(gY<rbot-.5)
  # Clamp to the documented source aperture. Fallback is median dark pixels of this SAME source edit.
  gY=np.clip(gY,rtop+1,np.maximum(rtop+1,rbot-1)).astype(np.float32)
  oral=cv.remap(ref,gX.astype(np.float32),gY,cv.INTER_CUBIC,borderMode=cv.BORDER_REFLECT_101).astype(np.float32)
  darkRef=np.median(ref[994:1008,553:610].astype(np.float32),axis=(0,1))
  oral=np.where(oralMask[...,None],oral,darkRef)
  targetSkin=np.median(inp[35:62,108:275].astype(np.float32),axis=(0,1))
  gain=np.clip(targetSkin/np.maximum(refDaySkin,1),.35,1.20)
  oral=np.clip(oral*gain[None,None,:],0,255)
  A=np.clip(render.sm((Y-t-.8)/2.6)*render.sm((bot-Y-.8)/2.6)*render.sm((1-np.abs(xx))/.1)*strength,0,1)
  changed=np.rint(mapped*(1-A[...,None])+oral*A[...,None]).clip(0,255).astype(np.uint8)
  outframe[y0:y1,x0:x1]=cv.addWeighted(inp,1-w,changed,w,0)
  self.receipt.append(dict(frame=n,sourceTime=n/30,darkPixels=dark,enamelCandidatePixels=teeth,hw=float(hw),height=float(height),widthscale=float(widthscale),opacity=w,oralBlendPixels=int((A>.05).sum()),generatedApertureSupportedPixels=int(((A>.05)&oralMask).sum()),gain=[float(x) for x in gain],oldDonorPixelCount=0))

report=[]
for phrase in ids:
 source=src/f'say-{phrase}.mp4';audio=src/f'say-{phrase}.m4a';duration=float(probe(audio)['format']['duration']);N=round(duration*30);frames,vals=registered_rois(phrase);rois=interpolate_rois(frames,N);raw=[mouthmask(r) for r in rois]
 width=[]
 for roi in rois:
  flow=disflow(frames[0],roi);l=float(np.median(flow[23:34,16:30,0]));r=float(np.median(flow[23:34,104:119,0]));width.append(np.clip(1+(r-l)/90,.86,1.08))
 motion=smooth_arr([list(r[4])+[w] for r,w in zip(raw,width)]);motion,phone_labels=phoneme_geometry(phrase,motion,N);rms,env,guards=audio_envelope(audio,N)
 person=Driven('mira-2',src/'mira-2.png',rois,raw,motion,env);night=phrase=='intro-night';name='night-listen' if night else 'listen';dst=out/f'say-{phrase}.mp4';enc=sp.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','1080x1920','-framerate','30','-i','-','-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','250','-force_key_frames',f'expr:eq(n,0)+eq(n,{N-4})','-an','-movflags','+faststart',str(dst)],stdin=sp.PIPE)
 rawHashes=[];outsideMAE=[]
 for n in range(N):
  person.n=n;frame=person.frame(night,name,n,N,render.blink_plan('mira-2',name,N))
  if n in [0, N//4, N//2, 3*N//4,N-1]:
   # Same source rig with mouth disabled, no generated pixels outside expanded mouth (global 1px head motion).
   fn=person.mouth;person.mouth=lambda *args:None
   base=person.frame(night,name,n,N,render.blink_plan('mira-2',name,N));person.mouth=fn
   diff=np.abs(frame.astype(np.int16)-base.astype(np.int16));diff[865:1125,365:785]=0
   outsideMAE.append(dict(frame=n,outsideExpandedMouthMax=int(diff.max()),outsideExpandedMouthNonzero=int(np.count_nonzero(diff))))
  rawHashes.append(hashlib.sha256(frame.tobytes()).hexdigest());enc.stdin.write(frame.tobytes())
 enc.stdin.close();assert enc.wait()==0;audout=out/audio.name;shutil.copyfile(audio,audout);assert sha(audio)==sha(audout)
 vi=probe(dst);ai=probe(audout);assert vi['streams'][0]['r_frame_rate']=='30/1' and abs(float(vi['format']['duration'])-duration)<=.034
 row=dict(id=phrase,frames=N,output=vi,audio=ai,outputSha256=sha(dst),outputAudioSha256=sha(audout),sourceVideoSha256=sha(source),sourceAudioSha256=sha(audio),sourcePortraitSha256=sha(src/'mira-2.png'),scriptSha256=sha(pathlib.Path(__file__)),referenceImageSha256=sha(reference),outsideRawChecks=outsideMAE,durationErrorMs=1000*(float(vi['format']['duration'])-duration),rawUniqueFrames=len(set(rawHashes)),rawConsecutiveDuplicatePairs=sum(a==b for a,b in zip(rawHashes,rawHashes[1:])),rawEndpointIdentical=rawHashes[0]==rawHashes[-1],guards=guards,rms=rms,geometry=motion.tolist(),phonemeLabels=phone_labels,receipt=person.receipt,note='MFA forced alignment drives closure/rounded/spread/open cues, with 34–67 ms coarticulation easing at closure/silence edges; only exact source-derived oral pixels, no older donor pixels, original AAC unchanged, approximation not production approval.')
 report.append(row);(out/'proof.json').write_text(json.dumps(report,indent=2));print(phrase,sha(dst),'frames',N,'unique',row['rawUniqueFrames'],'guards',guards,flush=True)
