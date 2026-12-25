#!/usr/bin/env python3
"""Read-only technical screen: never approves candidate activation or lip-sync."""
import argparse,hashlib,json,subprocess,pathlib
from fractions import Fraction
p=argparse.ArgumentParser();p.add_argument('repository',type=pathlib.Path);a=p.parse_args();base=a.repository;root=base/'status/review/heroine-006/video-review'; receipt=json.loads((root/'technical-receipt.json').read_text());
sha=lambda x:hashlib.sha256(x).hexdigest()
def run(*args):return subprocess.check_output(args,stderr=subprocess.PIPE)
def probe(file,*args):return json.loads(run('ffprobe','-v','error',*args,'-of','json',str(file)))
def packets(file):
 return [x['data_hash'] for x in probe(file,'-select_streams','a:0','-show_packets','-show_data_hash','sha256','-show_entries','packet=data_hash')['packets']]
def pcm(file):return run('ffmpeg','-v','error','-xerror','-i',str(file),'-map','0:a:0','-vn','-c:a','pcm_f32le','-f','f32le','-')
reference=base/'assets-src/neural-video/verified-v3-speech/mira-2/say-intro-day.m4a'; ref_data=reference.read_bytes();ref_packets=packets(reference);ref_pcm=pcm(reference);assert sha(ref_data)==receipt['signedAudio']['referenceSha256'];assert sha(ref_pcm)==receipt['signedAudio']['referenceDecodedPcmSha256'];
clips=[]
for row in receipt['clips']:
 name=row['file'];file=root/'clips'/name; data=file.read_bytes();assert sha(data)==row['sha256'] and len(data)==row['bytes'],name
 streams=probe(file,'-show_streams')['streams'];v=[s for s in streams if s['codec_type']=='video'];aud=[s for s in streams if s['codec_type']=='audio'];assert len(v)==1 and (v[0]['width'],v[0]['height'],v[0]['codec_name'],v[0]['pix_fmt'])==(1080,1920,'h264','yuv420p'),name
 frames=probe(file,'-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp,pkt_duration,duration')['frames'];tb=Fraction(v[0]['time_base']);times=[Fraction(int(x['best_effort_timestamp']))*tb for x in frames];assert times==[Fraction(i,24) for i in range(len(frames))],name
 decoded=run('ffmpeg','-v','error','-xerror','-threads','2','-i',str(file),'-map','0:v:0','-an','-fps_mode','passthrough','-threads','1','-f','framemd5','-').decode(); hashes=[x.rsplit(',',1)[1].strip() for x in decoded.splitlines() if x and not x.startswith('#')];assert len(hashes)==121==len(frames) and len(set(hashes))==121,name
 d={'file':name,'sha256':sha(data),'bytes':len(data),'width':1080,'height':1920,'nativeCadence':'24/1','decodedFrames':len(hashes),'uniqueFullResolutionFrames':len(set(hashes)),'exact24fpsPts':True,'native30fps':False,'within2MiB':len(data)<=2*1024*1024,'audioTracks':len(aud),'videoDurationSeconds':float(v[0]['duration'])};
 if name=='speak-review.mp4':
  actual=pcm(file);assert len(aud)==1 and packets(file)==ref_packets and actual==ref_pcm,name
  d.update({'exactSignedAacPacketSequence':True,'exactDecodedPcm':True,'audioDurationSeconds':float(aud[0]['duration']),'audioPacketCount':len(ref_packets),'decodedPcmSamples':len(actual)//4,'silentVideoTailSeconds':round(float(v[0]['duration'])-float(aud[0]['duration']),6),'fullPhonemeSyncVerified':False})
 else:assert not aud,name
 clips.append(d)
expected={'listen-review.mp4','speak-review.mp4','smile-laugh-review.mp4','empathy-review.mp4','surprise-review.mp4','think-glance-review.mp4'};assert {x['file'] for x in clips}==expected and len(clips)==6
print(json.dumps({'scope':'review-only independent decode','sourceRevision':subprocess.check_output(['git','-C',str(base),'rev-parse','HEAD'],text=True).strip(),'referenceAudioSha256':sha(ref_data),'reviewTechnicalPass':True,'releaseIntakePass':False,'activationAllowed':False,'reasons':['all six original video clips 24 FPS not 30','all six exceed 2 MiB limit','speech silent video tail not independently reviewed','no full master, 53 signed clips, selfie set, independent AV and native/WebKit performance evidence'],'clips':clips},indent=2))
