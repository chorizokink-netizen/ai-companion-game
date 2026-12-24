from pathlib import Path
from PIL import Image,ImageDraw
import subprocess as sp,io,json,hashlib,statistics
O=Path('review')
def frame(f,n):return Image.open(io.BytesIO(sp.check_output(['ffmpeg','-v','error','-i',str(f),'-vf',f'select=eq(n\\,{n})','-frames:v','1','-f','image2pipe','-c:v','png','-']))).convert('RGB')
def packets(f,s):return sp.check_output(['ffprobe','-v','error','-select_streams',s,'-show_packets','-show_entries','packet=pts_time,data_hash','-show_data_hash','sha256','-of','csv=p=0',str(f)]).decode().splitlines()
def probe(f):return json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type,width,height,r_frame_rate,duration,nb_frames','-of','json',str(f)]))['streams']
def digest(f):return hashlib.sha256(Path(f).read_bytes()).hexdigest()
def compare(name,source,after,positions,labels,box,filename,top):
 w,h=box[2]-box[0],box[3]-box[1]; cell=w+80; rowheight=h+55
 out=Image.new('RGB',(cell*2,35+rowheight*len(positions)),'#f4f2ee');d=ImageDraw.Draw(out);d.text((10,8),top,fill='black')
 for i,(n,desc) in enumerate(zip(positions,labels)):
  y=35+rowheight*i
  d.text((10,y),f'{desc} | frame {n}, {n/25:.2f}s',fill='black')
  for j,(f,t) in enumerate([(source,'BEFORE original source'),(after,'AFTER candidate')]):
   d.text((cell*j+8,y+18),t,fill='black');out.paste(frame(f,n).crop(box),(cell*j+40,y+35))
 out.save(O/filename,quality=95)
def clipcheck(source,after,audio=None):
 p=probe(source);q=probe(after);vok=sorted(x.split(',')[0] for x in packets(source,'v'))==sorted(x.split(',')[0] for x in packets(after,'v'))
 r={'source_sha256':digest(source),'candidate_sha256':digest(after),'video_pts_equal':vok,'source':p,'candidate':q}
 if audio:r.update({'sidecar_sha256':digest(audio),'original_audio_packets_equal':packets(audio,'a')==packets(after,'a')})
 assert vok and (not audio or r['original_audio_packets_equal'])
 return r
manifest={'scope':'Mira 2 only; review candidates; not shipped','main_baseline':'d1bbcc213dabc66c3a6b9e4af607d64346cb8909','sources':{'portrait':'avatars-neural:status/review/neural-v2/portraits/mira-2.jpg','teeth_donor':'main:status/review/neural-v5/clips/mira-2-late-yawn.mp4 frame 27','listening':'main:assets-src/neural-video/neural-packs/v4/mira-2/state-listen.mp4','speech':'main:assets-src/neural-video/verified-v3-speech/mira-2/say-*.mp4 with matching AAC sidecars'},'portrait_sha256':digest('portrait-2.jpg'),'donor_frame_sha256':digest('mira2-enamel.png'),'face_landmarker_model_sha256':digest('face_landmarker.task'),'listen':clipcheck('source-listen.mp4','r4-listen.mp4'),'speech':[]}
compare('listen','source-listen.mp4','r4-listen.mp4',[8,45,91],['Listening: open gaze','Listening: natural texture','End of source loop; ghosting still present'],(195,155,525,600),'listen-skin-eyes-100pct.webp','MIRA 2 ONLY | R4 | V4 pre-grade source | same time, 100% pixels')
out=Image.new('RGB',(880,1430),'#f4f2ee');d=ImageDraw.Draw(out);d.text((10,8),'MIRA 2 ONLY | R4 | paired V3 source vs restored | same exact frames, 100% pixels',fill='black')
i=0
for name in ['aha','of-course','sorry']:
 b=f'source-{name}.mp4';a=f'r4-{name}.mp4';audio=f'source-{name}.m4a';rows=json.load(open(f'r4-{name}.json'))['frames'];nmax=max(range(len(rows)),key=lambda i:rows[i]['mouth_gap_normalized'] or 0)
 for n in [nmax,min(len(rows)-1,nmax+3)]:
  y=40+i*230;d.text((10,y),f'{name} | frame {n}, {n/25:.2f}s | preserve original mouth aperture',fill='black')
  for k,f in enumerate([b,a]):
   d.text((440*k+10,y+20),['BEFORE paired V3 source','AFTER R4 candidate'][k],fill='black')
   out.paste(frame(f,n).crop((200,355,520,530)),(440*k+55,y+39))
  i+=1
 r=clipcheck(b,a,audio);r.update({'phrase':name,'restored_tooth_bands':sum(x['tooth_bands_restored'] for x in rows),'level':json.load(open(f'r4-{name}.level.json'))});manifest['speech'].append(r)
out.save(O/'speech-mouth-teeth-100pct.webp',quality=95)
if Path('r4-v6-12s.mp4').is_file():
 rows=json.load(open('r4-v6-12s.json'))['frames'];closed=[i for i,x in enumerate(rows) if min(x['eye_transfer_gates'])<.01];assert closed, 'no blink gate'
 k=closed[len(closed)//2];p=[max(0,k-8),k,min(len(rows)-1,k+8)]
 compare('v6','source-v6-12s.mp4','r4-v6-12s.mp4',p,['Before blink','Blink protection gate active','Return to gaze'],(195,155,525,600),'v6-real-blink-100pct.webp','MIRA 2 ONLY | R4 | V6 20–32s excerpt | 100% pixels; not live')
 r=clipcheck('source-v6-12s.mp4','r4-v6-12s.mp4');r.update({'full_original_sha256':digest('v6-listen.mp4'),'source_interval_seconds':[20,32],'zero_eye_gate_frames':len(closed),'minimum_gate_frame':k,'level':json.load(open('r4-v6-12s.level.json'))});manifest['v6_review']=r
(O/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps([(x['phrase'],x['video_pts_equal'],x['original_audio_packets_equal'],x['restored_tooth_bands']) for x in manifest['speech']]))
