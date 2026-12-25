#!/usr/bin/env python3
"""Run from repo root. Validate exact published files, PTS, frame content and size. No native-phone playback claim."""
import json,hashlib,subprocess as sp
from pathlib import Path
p=Path('status/review/heroine-006/30fps/phone-media.json');m=json.loads(p.read_text());rows=m['phoneMedia']['clips'];assert len(rows)==9
for x in rows:
 f=Path(x['path']);assert f.stat().st_size==x['bytes'];assert hashlib.sha256(f.read_bytes()).hexdigest()==x['sha256'];j=json.loads(sp.check_output(['ffprobe','-v','error','-count_frames','-show_streams','-of','json',str(f)]));assert len(j['streams'])==1;v=j['streams'][0];assert(v['codec_name'],v['width'],v['height'],v['avg_frame_rate'],v['r_frame_rate'],int(v['nb_read_frames']))==('h264',540,960,'30/1','30/1',151)
 pts=[float(k['best_effort_timestamp_time']) for k in json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','json',str(f)]))['frames']];assert len(pts)==151 and max(abs(t-i/30) for i,t in enumerate(pts))<2e-6
 h=[l.rsplit(',',1)[-1].strip() for l in sp.check_output(['ffmpeg','-v','error','-xerror','-i',str(f),'-map','0:v:0','-f','framemd5','-']).decode().splitlines() if not l.startswith('#')];assert len(h)==151 and len(set(h))==151
for x in m['phoneMedia']['posters']:
 f=Path(x['path']);assert f.stat().st_size==x['bytes'];assert hashlib.sha256(f.read_bytes()).hexdigest()==x['sha256']
assert sum(x['bytes'] for x in rows)==m['reviewVideoBudget']['nineMp4Bytes']<=6000000
print(f'9 clips, 1359 distinct decoded raster frames across per-clip sets, CFR 30, no audio, {sum(x["bytes"] for x in rows)} bytes')
