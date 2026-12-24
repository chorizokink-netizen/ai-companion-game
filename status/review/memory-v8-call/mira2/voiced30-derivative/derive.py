import sys, pathlib, numpy as np, cv2 as cv, subprocess as sp, json, hashlib, shutil, math
root=pathlib.Path(__file__).parent; sys.path.insert(0,str(root/'src')); import render
from PIL import Image,ImageDraw
render.FPS=30
cv.setNumThreads(1)
ids=['intro-day','intro-night','rich-mira-joy-01'];src=root/'src';out=root/'output'; out.mkdir(exist_ok=True)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(p):return json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames,duration:format=duration','-of','json',str(p)]))
def trajectory(p):
 c=cv.VideoCapture(str(p)); vals=[];template=None;srcframes=[]
 while True:
  ok,f=c.read()
  if not ok:break
  g=cv.cvtColor(f,cv.COLOR_BGR2GRAY)
  if template is None:template=g[280:430,280:405].copy()
  score=cv.matchTemplate(g[240:470,240:445],template,cv.TM_CCOEFF_NORMED);_,corr,_,(x,y)=cv.minMaxLoc(score);dx=x-40;dy=y-40
  roi=g[430+dy:486+dy,310+dx:400+dx]; skin=np.percentile(roi,85);broad=roi<skin*.68;dark=roi<skin*.50
  counts=broad[:,15:-15].sum(axis=1);yp=int(np.argmax(counts));okrow=counts>max(5,counts[yp]*.33);lo=yp;hi=yp
  while lo>0 and okrow[lo-1]:lo-=1
  while hi+1<len(okrow) and okrow[hi+1]:hi+=1
  # oral-cavity coverage and lip extent; a conservative optical proxy, not phoneme alignment.
  cavity=dark[:,15:-15]; cavityarea=int(cavity.sum()); width=int(np.sum(np.any(broad[lo:hi+1,:],axis=0)))
  vals.append([hi-lo+1,cavityarea,width,float(corr),dx,dy]);srcframes.append(cv.cvtColor(f,cv.COLOR_BGR2RGB))
 c.release();return np.array(vals),srcframes
class Driven(render.Person):
 def __init__(self,id,p,track):super().__init__(id,p);self.track=track
 def state(self,name,n,N,bs):
  z=super().state(name,n,N,bs)
  if not z:z={'close':0,'gx':0,'gy':0,'brow':0,'inner':0,'smile':0,'jaw':0,'purse':0,'yaw':0,'pitch':0,'roll':0,'shoulder':0,'camera':0}
  # preserve donor's frame timing; only 1-frame interpolation between source samples.
  jaw,purse,smile=self.track[n];z.update(jaw=float(jaw),purse=float(purse),smile=float(smile));return z
report=[]
for phrase in ids:
 vid=src/f'say-{phrase}.mp4';audio=src/f'say-{phrase}.m4a';vals,frames=trajectory(vid);info=probe(vid); ai=probe(audio);duration=float(ai['format']['duration']);N=round(duration*30)
 # robust dynamic extent around low-aperture donor frames; blend visual proxies without invented audio.
 def norm(v):lo,hi=np.percentile(v,[10,95]);return np.clip((v-lo)/max(1,hi-lo),0,1)
 ap=.72*norm(vals[:,1])+.28*norm(vals[:,0]);w=norm(vals[:,2]);t=np.arange(N)/30;s=np.arange(len(vals))/25
 j=np.interp(t,s,ap)*31;p=(1-np.interp(t,s,w))*12;sm=np.interp(t,s,w)*6
 # neutralize only at source's existing onset/tail guard (~one frame); no timing shift.
 track=np.stack([j,p,sm],axis=1);person=Driven('mira-2',src/'mira-2.png',track);name='night-listen' if phrase=='intro-night' else 'listen';blinks=[]
 dst=out/f'say-{phrase}.mp4';proc=sp.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','1080x1920','-framerate','30','-i','-','-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','250','-an','-movflags','+faststart',str(dst)],stdin=sp.PIPE)
 pics=[]; picks=sorted(set([0,N//3,2*N//3,int(np.argmax(j)),N-1]))
 for n in range(N):
  f=person.frame(phrase=='intro-night',name,n,N,blinks);proc.stdin.write(f.tobytes());
  if n in picks:pics.append((n,f.copy()))
 proc.stdin.close();assert proc.wait()==0
 audout=out/audio.name;shutil.copyfile(audio,audout);assert sha(audio)==sha(audout)
 vi=probe(dst);actual=float(vi['format']['duration']);assert abs(actual-duration)<=.034
 # review sheet source and output paired at nominal PTS, no frames substituted in output.
 canvas=Image.new('RGB',(480*len(pics),760),(22,22,22));d=ImageDraw.Draw(canvas)
 for i,(n,arr) in enumerate(pics):
  k=min(len(frames)-1,round(n*25/30));a=Image.fromarray(frames[k]);b=Image.fromarray(arr);a.thumbnail((240,640));b.thumbnail((240,640));canvas.paste(a,(i*480,30));canvas.paste(b,(i*480+240,30));d.text((i*480+5,10),f'{n/30:.3f}s: source 720 / V8 1080',fill='white');d.text((i*480+5,680),f'jaw {j[n]:.1f} (optical proxy)',fill='white')
 canvas.save(out/f'{phrase}-review.webp',quality=90)
 row=dict(id=phrase,sourceVideoSha256=sha(vid),sourceAudioSha256=sha(audio),outputSha256=sha(dst),outputAudioSha256=sha(audout),source=info,output=vi,audio=ai,frames=N,sourceFrames=len(vals),registrationCorrMin=float(vals[:,3].min()),jawMin=float(j.min()),jawMax=float(j.max()),jawRange=float(np.ptp(j)),sourceRenderedJawCorrelation=float(np.corrcoef(np.interp(s,t,j),ap)[0,1]),durationErrorMs=1000*(actual-duration),sourcePortraitSha256=sha(src/'mira-2.png'),scriptSha256=sha(src/'render.py'),note='Native 1080 canvas of the accepted V8 static portrait (original still delivery was resized from 941x1672); driven by temporal optical proxies from existing 720 voiced motion, exact AAC file, not native captured phoneme landmarks. No new donor pixels, no new audio. Optical proxy timing only; manual visual review and independent viseme/quality test needed.')
 report.append(row);(out/f'{phrase}-trajectory.json').write_text(json.dumps({'source25fps':vals.tolist(),'controls30fps':track.tolist()},indent=2));(out/'proof.json').write_text(json.dumps(report,indent=2));print(phrase,sha(dst),sha(audout),N,actual,flush=True)
