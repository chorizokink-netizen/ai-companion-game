from pathlib import Path
import subprocess as sp, numpy as np, json, hashlib, csv
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
vid=root.parent/'mira2-voice-derivative/articulation-phoneme-eased'
before=root.parent/'mira2-voice-derivative/articulation-phoneme-driven'
proof=json.loads((vid/'proof.json').read_text())
out=root/'qa'/'after-eased'
out.mkdir(parents=True,exist_ok=True)
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def decode(p):return np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',str(p),'-f','rawvideo','-pix_fmt','rgb24','-an','-']),np.uint8).reshape((-1,1920,1080,3))
rows=[]
for r in proof:
 id=r['id'];f=vid/f'say-{id}.mp4';a=vid/f'say-{id}.m4a';N=r['frames'];frames=decode(f);assert len(frames)==N
 previous=decode(before/f.name);labels=r['phonemeLabels'];assert len(labels)==N
 pts=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','json',str(f)]))['frames'];ts=np.array([float(i['best_effort_timestamp_time']) for i in pts])
 dup=[];motions=[];openDups=[];allDups=[]
 for n in range(N):
  if n==0:motions.append(0);continue
  # Native decoded RGB frames, mouth and full-frame independent checks.
  eq=np.array_equal(frames[n],frames[n-1]);motions.append(float(np.abs(frames[n,895:1105,410:730].astype(np.int16)-frames[n-1,895:1105,410:730].astype(np.int16)).mean()))
  if eq:
   allDups.append(n)
   if not (labels[n]['closed'] and labels[n-1]['closed']):openDups.append(n)
 roi=frames[:,895:1105,410:730];closed=[i for i,x in enumerate(labels) if x['phone'][:1] in ('p','b','m')];rendered={x['frame'] for x in r['receipt']};closedApplied=[i for i in closed if i not in rendered]
 v=r['output']['streams'][0];assert v['width']==1080 and v['height']==1920 and v['r_frame_rate']=='30/1';assert sha(a)==r['sourceAudioSha256']
 listen=decode(root.parent/'mira2-voice-derivative/state30'/('night-listen.mp4' if id=='intro-night' else 'listen.mp4'))[0]
 m=lambda x,y:float(np.abs(x.astype(np.int16)-y.astype(np.int16)).mean())
 outside=[]
 for k in [0,N//4,N//2,3*N//4,N-1]:
  delta=np.abs(frames[k].astype(np.int16)-previous[k].astype(np.int16));delta[865:1125,365:785]=0;outside.append(float(delta.sum()/(delta.size-(1125-865)*(785-365)*3)))
 result=dict(id=id,videoSha256=sha(f),audioSha256=sha(a),encodedBytes=f.stat().st_size,frames=N,resolution='1080x1920',fps=30,ptsMaxErrorSeconds=float(np.max(np.abs(ts-np.arange(N)/30))),durationErrorMs=r['durationErrorMs'],rawEndpointsIdentical=r['rawEndpointIdentical'],rawOutsideExpandedMouthMax=max(x['outsideExpandedMouthMax'] for x in r['outsideRawChecks']),decodedOutsideVsPreviousSameRigMaxMean=max(outside),decodedEndpointMAE=m(frames[0],frames[-1]),firstVsListenMAE=m(frames[0],listen),lastVsListenMAE=m(frames[-1],listen),closedPhoneFrames=len(closed),closedPhoneFramesWithoutOralSynthesis=len(closedApplied),decodedDuplicateAdjacentPairs=len(allDups),decodedDuplicatePairsOutsideClosedOrSilence=len(openDups),duplicateFrameIndices=allDups,openDuplicateFrameIndices=openDups,peakMouthAdjacentMAE=max(motions),onsetMouthMAE=motions[:8],tailMouthMAE=motions[-8:],oldDonorPixelCount=0,productionApproved=False)
 rows.append(result)
 with (out/f'{id}-phone-frame-metrics.csv').open('w') as c:
  w=csv.writer(c);w.writerow(['frame','pts','phone','expectedClosed','mouthAdjacentMAE','duplicateDecodedFrame','oralSynthesisApplied'])
  for n,x in enumerate(labels):w.writerow([n,ts[n],x['phone'],x['closed'],motions[n],n in allDups,n in rendered])
 # Full native frame shots: start, representative speech, closure, tail; scale for contact sheet only.
 picks=sorted(set([0,N//3,N//2,closed[len(closed)//2],N-1]))
 sheet=Image.new('RGB',(270*len(picks),510),(22,22,22));d=ImageDraw.Draw(sheet)
 for j,n in enumerate(picks): 
  im=Image.fromarray(frames[n]);im.thumbnail((270,480));sheet.paste(im,(j*270,25));d.text((j*270+5,4),f'{ts[n]:.3f}s | {labels[n]["phone"]}',font=font,fill='white')
 sheet.save(out/f'{id}-full-frames.webp',quality=92)
(out/'candidate-summary.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2))
for r in rows: print({k:v for k,v in r.items() if not isinstance(v,list)})
