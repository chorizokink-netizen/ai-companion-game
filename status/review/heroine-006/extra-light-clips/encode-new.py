#!/usr/bin/env python3
import json, hashlib, subprocess, sys, tempfile
from pathlib import Path
NAMES=('farewell-wave','quiet-laugh','touched')
ROOT=Path(__file__).resolve().parent
SRC=Path(sys.argv[1]).resolve()
DEST=ROOT/'clips'; DEST.mkdir(exist_ok=True)
def run(*args, **kw): return subprocess.run(list(map(str,args)),check=True,**kw)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(p):
    info=json.loads(run('ffprobe','-v','error','-count_frames','-show_streams','-show_format','-of','json',p,stdout=subprocess.PIPE).stdout)
    v=next(s for s in info['streams'] if s['codec_type']=='video')
    return {'sha256':sha(p),'bytes':p.stat().st_size,'codec':v['codec_name'],'width':v['width'],'height':v['height'],'pixelFormat':v['pix_fmt'],'fps':v['avg_frame_rate'],'frames':int(v['nb_read_frames']),'duration':float(v['duration']),'videoBitrate':int(v.get('bit_rate',0)),'audioTracks':sum(s['codec_type']=='audio' for s in info['streams'])}
receipts=[]
for name in NAMES:
    source=SRC/(name+'-source.mp4'); dest=DEST/(name+'.mp4')
    orig=probe(source); assert orig['fps']=='24/1' and orig['width']==1080 and orig['height']==1920 and orig['audioTracks']==0, orig
    with tempfile.TemporaryDirectory() as work:
        common=['ffmpeg','-hide_banner','-loglevel','error','-y','-i',source,'-map','0:v:0','-an','-sn','-dn','-vf','scale=540:960:flags=lanczos,format=yuv420p,addroi=x=137:y=116:w=304:h=480:qoffset=-0.10','-fps_mode','passthrough','-c:v','libx264','-preset','slow','-tune','grain','-b:v','800k','-maxrate','900k','-bufsize','1800k','-g','48','-threads','3','-passlogfile',str(Path(work)/'pass')]
        run(*common,'-pass','1','-f','null','/dev/null')
        run(*common,'-pass','2','-movflags','+faststart',dest)
    new=probe(dest); assert new['width']==540 and new['height']==960 and new['fps']=='24/1' and new['frames']==orig['frames'] and new['audioTracks']==0 and new['bytes']<=1000000 and 3<=new['duration']<=6, new
    run('ffmpeg','-v','error','-xerror','-i',dest,'-map','0:v:0','-f','null','/dev/null')
    run('ffmpeg','-v','error','-y','-ss','2','-i',dest,'-frames:v','1','-q:v','2',DEST/(name+'.jpg'))
    receipts.append({'id':name,'source':orig,'phone':new,'poster':{'bytes':(DEST/(name+'.jpg')).stat().st_size,'sha256':sha(DEST/(name+'.jpg'))}})
(ROOT/'new-clips-receipt.json').write_text(json.dumps({'profile':'H.264 libx264 slow grain 2-pass target 800 kbps, max 900k, buffer 1800k, GOP48, face ROI qoffset -0.10 (bit allocation only), Lanczos to 540x960, passthrough native 24fps, no audio, faststart; no image edit','clips':receipts},indent=2)+'\n')
