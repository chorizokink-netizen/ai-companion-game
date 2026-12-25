#!/usr/bin/env python3
"""Two-clip technical preflight only; never authorizes activation or replaces full intake."""
import argparse, hashlib, json, pathlib, subprocess, re
from datetime import datetime
from fractions import Fraction
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('listen',type=pathlib.Path);p.add_argument('greeting',type=pathlib.Path)
p.add_argument('voice_handoff',type=pathlib.Path);p.add_argument('signed_aac',type=pathlib.Path)
p.add_argument('--provenance',type=pathlib.Path,help='Actual independent source review, bound to delivered 30fps bytes; no synthetic receipt')
a=p.parse_args()
def sha(b):return hashlib.sha256(b).hexdigest()
def run(*args):return subprocess.check_output(args,stderr=subprocess.PIPE)
def probe(path,*args):return json.loads(run('ffprobe','-v','error',*args,'-of','json',str(path)))
def audio_packets(path):return probe(path,'-select_streams','a:0','-show_packets','-show_data_hash','sha256','-show_entries','packet=pts_time,data_hash')['packets']
def pcm(path):return run('ffmpeg','-v','error','-xerror','-i',str(path),'-map','0:a:0','-vn','-c:a','pcm_f32le','-f','f32le','-')
checks=[]
def check(name,ok,detail=None):checks.append({'name':name,'pass':bool(ok),'detail':detail})
handoff=json.loads(a.voice_handoff.read_text());catalog=handoff.get('recordings',[]);intro=[r for r in catalog if r['id']=='intro-day']
check('inactive exact signed Lada handoff',handoff.get('candidateId')=='heroine-006' and handoff.get('activationAllowed') is False and handoff.get('voice',{}).get('speaker')=='lada' and handoff.get('voice',{}).get('speakerId')==0 and len(catalog)==53 and len(intro)==1 and handoff.get('speech',{}).get('recordedGoal')==113)
if len(intro)!=1:raise SystemExit('invalid signed handoff')
source=a.signed_aac.read_bytes();check('source signed AAC SHA256/size',sha(source)==intro[0]['audio']['sha256'] and len(source)==intro[0]['audio']['bytes'])
ref_packets=audio_packets(a.signed_aac);ref_pcm=pcm(a.signed_aac);ref_stream=probe(a.signed_aac,'-show_streams')['streams'][0];duration=float(ref_stream['duration']);check('signed greeting length',abs(duration-3.12)<=.001 and duration>0,duration)
results={}
for label,path in [('listen',a.listen),('intro-day',a.greeting)]:
 data=path.read_bytes();meta=probe(path,'-show_streams','-show_format');vs=[s for s in meta['streams'] if s['codec_type']=='video'];audio=[s for s in meta['streams'] if s['codec_type']=='audio'];check(label+' one video',len(vs)==1)
 if len(vs)!=1:continue
 v=vs[0];vd=float(v['duration']);check(label+' square-pixel native H264 1080x1920',v['codec_name']=='h264' and v['pix_fmt']=='yuv420p' and (v['width'],v['height'])==(1080,1920) and v.get('sample_aspect_ratio')=='1:1',v.get('sample_aspect_ratio'))
 frames=probe(path,'-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp')['frames'];tb=Fraction(v['time_base']);pts=[int(x['best_effort_timestamp'])*tb for x in frames];count=len(pts);expected=[Fraction(i,30) for i in range(count)]
 hashed=run('ffmpeg','-v','error','-xerror','-threads','2','-i',str(path),'-map','0:v:0','-an','-fps_mode','passthrough','-threads','1','-f','framemd5','-').decode().splitlines();h=[x.rsplit(',',1)[1].strip() for x in hashed if x and not x.startswith('#')]
 check(label+' exact 30fps timeline and real frame progression',v['avg_frame_rate']=='30/1' and pts==expected and len(h)==count and count>=4 and len(set(h))/count>=.95,{'fps':v['avg_frame_rate'],'frames':count,'uniqueFullResolutionFrames':len(set(h))})
 check(label+' per-file 2MiB cap',len(data)<=2*1024*1024,len(data));check(label+' duration declared on 30fps grid',abs(vd-count/30)<=.0005,vd)
 if label=='listen':check(label+' no audio',not audio,len(audio))
 else:
  has=len(audio)==1 and audio[0]['codec_name']=='aac' and audio[0]['sample_rate']=='48000' and audio[0]['channels']==1;check(label+' one mono48k AAC',has)
  if has:
   act=audio_packets(path);actual=pcm(path);exact=[x['data_hash'] for x in act]==[x['data_hash'] for x in ref_packets] and len(act)==len(ref_packets) and all(abs(float(x['pts_time'])-float(y['pts_time']))<=1/48000 for x,y in zip(act,ref_packets)) and actual==ref_pcm
   check(label+' exact signed packets timestamps and PCM',exact,{'packets':len(act),'samples':len(actual)//4});ad=float(audio[0]['duration']);check(label+' A/V duration difference <=80ms',abs(ad-vd)<=.080 and abs(duration-ad)<=.001,{'audioSeconds':ad,'videoSeconds':vd,'differenceMs':round(abs(ad-vd)*1000,3)})
 results[label]={'sha256':sha(data),'bytes':len(data),'durationSeconds':vd}
# 35 startup MP4 slots: 8 states +4 transitions +23 spoken; AAC sidecars and manifest included.
startup_audio=sum(x['audio']['bytes'] for x in catalog[:23]);check('two clips plus exact startup AAC fit 12MB bound',sum(x['bytes'] for x in results.values())+startup_audio<12_000_000)
remaining=12_000_000-startup_audio-48*1024-sum(x['bytes'] for x in results.values());budget={'startupVideoSlots':35,'startupAudioBytes':startup_audio,'manifestUpperBoundBytes':48*1024,'remainingForOther33VideoSlotsBytes':remaining,'indicativeOtherSlotMeanBytes':remaining//33,'fullStartupBudgetVerified':False}
review=json.loads(a.provenance.read_text()) if a.provenance else {};proof=review.get('clips',{});reviewer=review.get('reviewer');
def valid_sha(value):return isinstance(value,str) and re.fullmatch(r'[a-f0-9]{64}',value) is not None
def reviewed_at(value):
 try:return datetime.fromisoformat(value.replace('Z','+00:00')).tzinfo is not None
 except (TypeError,ValueError,AttributeError):return False

check('independent native 30fps source provenance and AV review (not inferred)',review.get('schema')==1 and isinstance(reviewer,str) and bool(reviewer.strip()) and reviewed_at(review.get('reviewedAt')) and review.get('portraitId')=='heroine-006' and review.get('activationAllowed') is False and all(k in results and proof.get(k,{}).get('masterSha256')==results[k]['sha256'] and valid_sha(proof[k].get('nativeSourceSha256')) and proof[k].get('nativeSourceFps')==30 and proof[k].get('noDuplicatedOrInterpolatedFrames') is True and proof[k].get('identityConsistent') is True and proof[k].get('noJerks') is True and proof[k].get('naturalBlinkGazeSkin') is True and (k=='listen' or proof[k].get('exactPhonemeAndNaturalReturn') is True) for k in ('listen','intro-day')))
passed=all(c['pass'] for c in checks);print(json.dumps({'scope':'two-clip technical preflight only','portraitId':'heroine-006','activationAllowed':False,'releaseIntakePass':False,'pilotTechnicalPass':passed,'budgetPlanningOnly':budget,'checks':checks,'clips':results},indent=2));print('PILOT PASS (not release)' if passed else 'PILOT FAIL');raise SystemExit(0 if passed else 1)
