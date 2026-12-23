#!/usr/bin/env python3
"""Verify duration, channel layout, observed loop seams, and source timing."""
import concurrent.futures, json,subprocess,sys
from pathlib import Path
import numpy as np
from finish import EYES,OLD,W,H
r=Path(sys.argv[1])
full=json.loads((r/'frame-audit.json').read_text())
assert len(full)==12 and sum(x['frames'] for x in full.values())==18000
def check(pair):
 name,info=pair; path=r/name
 s=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration','-of','json',str(path)]))['streams']
 assert len(s)==1
 m=s[0]
 assert (m['codec_name'],m['codec_type'],m['width'],m['height'],m['avg_frame_rate'],m['nb_frames'],float(m['duration']))==('h264','video',720,1280,'25/1','1500',60.)
 raw=subprocess.check_output(['ffmpeg','-v','error','-threads','2','-i',str(path),'-vf',r'select=eq(n\,0)+eq(n\,1499),format=gray','-fps_mode','passthrough','-threads','1','-f','rawvideo','-'])
 a,b=np.frombuffer(raw,np.uint8).reshape((2,H,W))
 mean=float(np.abs(a.astype(np.int16)-b).mean())
 assert mean<2.5,(name,mean)
 assert max(info['max_xy_warp'])<2.2,(name,info)
 return name,{'loop_luma_mae_8bit':round(mean,3),'source_blink_count':info['blink_timing_reference'],'decoded_frames':1500,'duration':60.0}
with concurrent.futures.ThreadPoolExecutor(4) as w:
 out=dict(w.map(check,full.items()))
assert {s['source_blink_count'] for s in out.values()}=={15,18}
assert all((r/f'{id}-before-after.webp').is_file() for id in EYES)
(r/'decoded-checks.json').write_text(json.dumps(out,indent=2)+'\n')
print(f"{len(out)} verified loops, 18,000 decoded frames, max seam luma MAE {max(s['loop_luma_mae_8bit'] for s in out.values()):.3f}/255")
