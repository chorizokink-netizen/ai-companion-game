import sys,pathlib,numpy as np,cv2 as cv,subprocess as sp,json,hashlib,concurrent.futures,math
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).parent;sys.path.insert(0,str(root/'src'));import render
cv.setNumThreads(1); assert render.FPS==25
src=root/'src';out=root/'state30';out.mkdir(exist_ok=True)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(p):return json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames,duration:format=duration','-of','json',str(p)]))
def state(name):
 origN=render.STATES[name];N=round(origN*30/25);person=render.Person('mira-2',src/'mira-2.png');bs=render.blink_plan('mira-2',name,origN);night=name.startswith('night-');dst=out/(name+'.mp4')
 proc=sp.Popen(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','1080x1920','-framerate','30','-i','-','-vf','scale=out_color_matrix=bt709','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-threads','2','-crf','21','-pix_fmt','yuv420p','-bf','0','-g','300','-an','-movflags','+faststart',str(dst)],stdin=sp.PIPE)
 rawHashes=[];picks=sorted({0,N//3,N//2,2*N//3,N-1});images=[]
 for n in range(N):
  # continuous original rig at t seconds; source n need not be integer.
  source_n=n*25/30;frame=person.frame(night,name,source_n,origN,bs);b=frame.tobytes();rawHashes.append(hashlib.sha256(b).hexdigest());proc.stdin.write(b)
  if n in picks:images.append((n,Image.fromarray(frame.copy())))
 proc.stdin.close();assert proc.wait()==0
 meta=probe(dst);v=meta['streams'][0];assert (v['width'],v['height'],v['r_frame_rate'])==(1080,1920,'30/1');actual=float(meta['format']['duration']);assert abs(actual-origN/25)<=.0168
 hashes=[x.split(',')[-1].strip() for x in sp.check_output(['ffmpeg','-v','error','-i',str(dst),'-f','framemd5','-']).decode().splitlines() if not x.startswith('#')];assert len(hashes)==N
 interior=[i for i in range(N) if render.EASE<=i*25/30<origN-render.EASE];guard=[i for i in range(N) if i not in interior];idups=sum(hashes[i]==hashes[i-1] for i in interior if i-1 in interior);rawdups=sum(rawHashes[i]==rawHashes[i-1] for i in interior if i-1 in interior)
 sheet=Image.new('RGB',(240*len(images),456),(24,24,24));draw=ImageDraw.Draw(sheet)
 for i,(n,im) in enumerate(images):im.thumbnail((240,427));sheet.paste(im,(i*240,28));draw.text((i*240+5,5),f'{name} {n/30:.3f}s',fill='white')
 sheet.save(out/(name+'-review.webp'),quality=85)
 row=dict(state=name,sha256=sha(dst),bytes=dst.stat().st_size,frames=N,originalFrames=origN,originalSeconds=origN/25,seconds=actual,durationErrorMs=1000*(actual-origN/25),width=1080,height=1920,fps=30,rawInteriorDuplicateAdjacentPairs=rawdups,decodedInteriorDuplicateAdjacentPairs=idups,interiorFrames=len(interior),guardFrames=len(guard),rawGuardUniqueHashes=len(set(rawHashes[i] for i in guard)),sourceRigHash=sha(src/'render.py'),portraitHash=sha(src/'mira-2.png'),comment='Native intermediate rig evaluations sampled at 30Hz, not duplicated 25fps video frames. Static guards preserved. Original files untouched.')
 print(json.dumps(row),flush=True);return row
names=['listen','night-listen','smile','night-smile','empathy','think','hello','nod','quiet-laugh','surprise','no','side-glance','yawn'];rows=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
 for row in ex.map(state,names):rows.append(row);(out/'proof.json').write_text(json.dumps(rows,indent=2))
