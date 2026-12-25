import argparse, csv, json, os, pathlib, shutil, subprocess, time, sys, statistics, platform
from peak_gate import full_call_peak, attributed

p=argparse.ArgumentParser()
p.add_argument('--udid',required=True);p.add_argument('--app',required=True);p.add_argument('--footprint',required=True)
p.add_argument('--device',required=True);p.add_argument('--out',required=True);p.add_argument('--seconds',type=int,default=90)
a=p.parse_args();out=pathlib.Path(a.out);out.mkdir(parents=True,exist_ok=True)
bundle='design.lppl.miradiag'
bare=os.environ.get('V8_BARE_MODE','')
if bare not in ('','loop','switch','detach','mse'): raise ValueError('unsupported bare mode')
launch_url='http://127.0.0.1:8765/' if not bare else 'http://127.0.0.1:8765/bare-native.html?mode='+bare+'&seconds='+str(a.seconds)
def run(*cmd,timeout=60): return subprocess.check_output(cmd,text=True,stderr=subprocess.STDOUT,timeout=timeout).strip()
run('xcrun','simctl','install',a.udid,a.app,timeout=180)
container=pathlib.Path(run('xcrun','simctl','get_app_container',a.udid,bundle,'data'))
probe=container/'Documents'/'probe.jsonl'
if bare=='mse':launch_url='http://127.0.0.1:8765/mse-native.html?width='+('270' if 'SE' in a.device else '1080')+'&seconds='+str(a.seconds)
launch_log=(out/'simctl-launch.log').open('w');launch_proc=subprocess.Popen(['xcrun','simctl','launch',a.udid,bundle,launch_url,'night' if 'SE' in a.device else 'day',str(a.seconds),'se-width='+os.environ.get('V8_SE_WIDTH','360'),'flat' if os.environ.get('V8_DIAG_FLAT')=='1' else 'handheld'],stdout=launch_log,stderr=subprocess.STDOUT)
print('SIMULATOR',a.device,a.udid,'LAUNCH_ASYNC',flush=True)
samples=[];rows=[];screens=[];active=None;incoming=None;result=None;ended=None;error=None
deadline=time.monotonic()+a.seconds+300
try:
 while time.monotonic()<deadline:
  now=time.time()*1000; processes=[]
  try:
   for line in run(a.footprint).splitlines():
    pid,physical,rss,path=line.split('\t',3);processes.append(dict(pid=int(pid),physical=int(physical),rss=int(rss),path=path))
  except Exception as e: error='Footprint sampler: '+str(e);break
  samples.append(dict(t=now,physical=sum(x['physical'] for x in processes),rss=sum(x['rss'] for x in processes),processes=processes))
  if probe.exists():
   rows=[]
   for line in probe.read_text().splitlines():
    try: rows.append(json.loads(line))
    except ValueError: pass
   for r in rows:
    if r['kind']=='error' and not error:
     error=r.get('error','Unknown harness error')
     screens.append(subprocess.Popen(['xcrun','simctl','io',a.udid,'screenshot',str(out/'failure.png')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
    if r['kind']=='incoming':incoming=r
    if r['kind']=='active' and active is None:
     active=r
     screens.append(subprocess.Popen(['xcrun','simctl','io',a.udid,'screenshot',str(out/'active.png')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
    if r['kind']=='result' and result is None:
     result=r
     screens.append(subprocess.Popen(['xcrun','simctl','io',a.udid,'screenshot',str(out/'end.png')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
    if r['kind']=='ended':ended=r
  if launch_proc.poll() not in (None,0) and not rows:error='simctl launch exited with code '+str(launch_proc.returncode)
  if error or ended:break
  time.sleep(0.5)
finally:
 if launch_proc.poll() is None:launch_proc.terminate()
 launch_log.close()
 if probe.exists():shutil.copyfile(probe,out/'probe.jsonl')
 for proc in screens:
  try:proc.wait(timeout=10)
  except subprocess.TimeoutExpired:proc.terminate()
 (out/'native-memory.json').write_text(json.dumps(samples,indent=2))
 with (out/'memory.csv').open('w',newline='') as f:
  w=csv.writer(f);w.writerow(['unix_ms','physical_footprint_bytes','RSS_bytes','content_process_count'])
  for s in samples:w.writerow([s['t'],s['physical'],s['rss'],sum('WebKit.WebContent' in x['path'] for x in s['processes'])])
 if not error and not (result and ended and active and incoming): error='Incomplete simulator test'
 # Physical footprint is explicitly distinct from Linux proportional set size (PSS).
 initial_time=active.get('receivedAtMs') if active else None
 result_time=result.get('receivedAtMs') if result else None
 active_samples=[s for s in samples if initial_time is not None and s['t']>=initial_time and (result_time is None or s['t']<=result_time)]
 valid_samples=[s for s in active_samples if attributed(s)]
 valid_memory=bool(active_samples and len(active_samples)==len(valid_samples) and (active_samples[0]['t']-initial_time<2000))
 if not valid_memory and not error:error='Could not attribute continuous app and simulator WebContent physical footprints'
 delta=(max(s['physical'] for s in active_samples)-active_samples[0]['physical']) if valid_memory else None
 enddelta=(active_samples[-1]['physical']-active_samples[0]['physical']) if valid_memory else None
 startup=[s for s in samples if incoming and active and incoming['receivedAtMs']<=s['t']<=active['receivedAtMs']]
 answer=next((x for x in rows if x['kind']=='answer'),None)
 pre=[s for s in startup if answer and s['t']<answer['receivedAtMs']]
 full_window=[s for s in samples if answer and s['t']>=answer['receivedAtMs'] and (result_time is None or s['t']<=result_time)]
 full=full_call_peak(pre,full_window,answer.get('receivedAtMs') if answer else None,result_time)
 initial_pre=full['baselineBytes'];full_delta=full['peakDeltaBytes']
 if not full['valid'] and not error:error='Invalid pre-answer or full-call footprint coverage: '+full['reason']
 media_log=out/'server-media.jsonl'
 server_media=[json.loads(line) for line in media_log.read_text().splitlines()] if media_log.exists() else []
 peak_paths=max((r['activePaths'] for r in server_media),default=0)
 final_paths=server_media[-1]['activePaths'] if server_media else None
 expected_path='/media-v8-'+os.environ.get('V8_SE_WIDTH','360')+'/' if 'SE' in a.device else '/media-v8-1080/'
 wrong_paths=sorted({r['source'] for r in server_media if expected_path not in r['source'] or '/mira-2/' not in r['source']})
 fps=result['frameCallbacks']/result['elapsed'] if result else None
 ui=result['uiCallbacks']/result['elapsed'] if result else None
 native_launch=next((x for x in rows if x['kind']=='native_launch'),None)
 summary=dict(device=a.device,physicalDevice=False,actualIOSSimulator=True,hostArchitecture=platform.machine(),nativeLaunch=native_launch,measurement='summed process physical footprint, not Linux PSS',requestedSeconds=a.seconds,peakDeltaBytes=delta,endDeltaBytes=enddelta,startupAbsolutePeakBytes=max((s['physical'] for s in startup),default=None),preAnswerMedianPhysicalBytes=initial_pre,preAnswerSamples=len(pre),fullPeakDeltaFromPreAnswerBytes=full_delta,fullCallCoverage=full,fps=fps,uiFps=ui,peakActivePaths=peak_paths,finalActivePaths=final_paths,requestedHandheld='off' if os.environ.get('V8_DIAG_FLAT')=='1' else 'on',wrongTierPaths=wrong_paths,result=result,ended=ended,error=error,fullDurationDiagnostic=a.seconds==1200,runIsAcceptance=False,diagnosticOnly=True,bareMode=bare or None)
 (out/'summary.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary),flush=True)
 if error:sys.exit(1)
 if bare=='mse':
  width=270 if 'SE' in a.device else 1080
  if result['elapsed']<a.seconds or result.get('bareMode')!='mse' or (result['width'],result['height'])!=(width,width*16//9):sys.exit(2)
  if result['maxSlots']!=1 or result['maxVideo']!=1 or result['maxBlob']!=0 or peak_paths!=1 or final_paths!=0 or wrong_paths or result.get('peakNet')!=1 or result.get('peakURL')!=1:sys.exit(3)
  if ended['stats']['videoSources']!=0 or ended['stats']['slots']!=0 or ended['stats'].get('objectURLLive')!=0 or ended['stats'].get('bufferSeconds')!=0:sys.exit(4)
  if result['recordedStarts']<2 or result.get('transitions',0)<2:sys.exit(5)
  # A release boundary may not hide missed presented frames; diagnostic only regardless of outcome.
  if full_delta is None or full_delta>30000000 or delta is None or delta>30000000 or enddelta is None or enddelta>30000000:sys.exit(6)
  if result.get('leaseFrameFailures',1)!=0 or result['frameCallbacks']+1<int(result['elapsed']*30) or len(result.get('fpsWindows',[]))<a.seconds//10-1 or any(w['fps']<29.9 for w in result.get('fpsWindows',[])):sys.exit(7)
  sys.exit(0)
 if bare:
  if result['elapsed']<a.seconds or result.get('bareMode')!=bare or result['width']!=1080 or result['height']!=1920:sys.exit(2)
  if result['maxSlots']!=1 or result['maxVideo']!=1 or result['maxBlob']!=0 or peak_paths!=1 or final_paths!=0 or wrong_paths:sys.exit(3)
  if ended['stats']['videoSources']!=0 or ended['stats']['slots']!=0:sys.exit(4)
  if result['recordedStarts']<(2 if bare in ('switch','detach') else 1) or result['turns']<(a.seconds//12-3 if bare in ('switch','detach') else 0):sys.exit(5)
  if fps<29.5 or full_delta is None or full_delta>30000000:sys.exit(6)
  if min((w['fps'] for w in result.get('fpsWindows',[])),default=0)<28.5:sys.exit(7)
  sys.exit(0)
 if result['elapsed']<a.seconds or result['turns']<(100 if a.seconds==1200 else max(2,a.seconds//12-3)):sys.exit(2)
 if result['maxSlots']!=1 or result['maxVideo']!=1 or result['maxBlob']!=0 or peak_paths!=1 or final_paths!=0 or wrong_paths:sys.exit(3)
 if result.get('handheld')!=('off' if os.environ.get('V8_DIAG_FLAT')=='1' else 'on'):sys.exit(8)
 if ended['stats']['videoSources']!=0 or ended['stats']['slots']!=0:sys.exit(4)
 intro='say-intro-night.mp4' if 'SE' in a.device else 'say-intro-day.mp4'
 if result['recordedStarts']<2 or result.get('decodedAudios',-1)!=0:sys.exit(5)
 if result.get('clipProgress',{}).get(intro,0)<3.0 or result.get('clipProgress',{}).get('say-rich-mira-joy-01.mp4',0)<4.05:sys.exit(5)
 for name in (intro,'say-rich-mira-joy-01.mp4'):
  q=result.get('muxProof',{}).get(name,{})
  if not(q.get('unmuted') and (q.get('trackCount',0)>0 or q.get('hasAudio') or q.get('decodedBytes',0)>0)):sys.exit(5)
 # Keep target evidence explicit; a 90-second simulator diagnostic is never acceptance.
 if fps<(24 if 'SE' in a.device else 29.5) or delta>30000000 or enddelta>30000000 or full_delta is None or full_delta>30000000:sys.exit(6)
 if 'SE' not in a.device and (len(result.get('fpsWindows',[]))<a.seconds//10-1 or min(w['fps'] for w in result['fpsWindows'])<28.5):sys.exit(7)
