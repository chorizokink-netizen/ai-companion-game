"""Generate disposable 360p *review* derivatives from owner-selected hash-pinned 540p controls.
No frame-rate conversion, master substitution or new speech. Run at repo root.
"""
import argparse, hashlib, json, os, subprocess
from pathlib import Path
p=Path('status/review/inal-se-360')
args=argparse.ArgumentParser()
args.add_argument('--lowref', action='store_true')
args.add_argument('--manifest',default='status/review/heroine-006/30fps/phone-media.json')
args.add_argument('--out-dir')
args.add_argument('--receipt')
opts=args.parse_args(); mode=opts.lowref
outdir=Path(opts.out_dir) if opts.out_dir else p/('review-360-lowref' if mode else 'review-360')
outdir.mkdir(parents=True,exist_ok=True)
manifest=json.loads(Path(opts.manifest).read_text())
rows=[]
for x in manifest['phoneMedia']['clips']:
    src=Path(x['path'])
    assert src.stat().st_size==x['bytes'] and hashlib.sha256(src.read_bytes()).hexdigest()==x['sha256']
    fps=int(x['fps']); assert fps in (24,30)
    expected_frames=int(x['frames'])
    dst=outdir/src.name
    encoding=['-crf','23','-maxrate','850k','-bufsize','700k','-profile:v','baseline','-level:v','3.1','-refs','1','-bf','0'] if mode else ['-crf','25','-maxrate','400k','-bufsize','700k']
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','1','-filter_threads','1','-i',str(src),'-map','0:v:0','-an','-vf','scale=360:640:flags=lanczos','-c:v','libx264','-preset','veryfast',*encoding,'-pix_fmt','yuv420p','-fps_mode','passthrough','-movflags','+faststart',str(dst)],check=True)
    streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(dst)]))['streams']
    v=streams[0]
    assert len(streams)==1 and (v['width'],v['height'],v['codec_name'],v['avg_frame_rate'])==(360,640,'h264',f'{fps}/1')
    assert int(v['nb_frames'])==expected_frames
    pts=[float(k['best_effort_timestamp_time']) for k in json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','json',str(dst)]))['frames']]
    assert len(pts)==expected_frames and max(abs(t-i/fps) for i,t in enumerate(pts))<2e-6
    b=dst.read_bytes()
    row=dict(path=str(dst),bytes=len(b),sha256=hashlib.sha256(b).hexdigest(),duration=x['duration'],width=360,height=640,fps=fps,fpsKind=x.get('fpsKind','native-review-24'),sourceSha256=x['sha256'],frames=int(v['nb_frames']))
    if mode:
        assert v['has_b_frames']==0 and v['refs']==1
        row.update(profile=v['profile'],refs=v['refs'],bFrames=v['has_b_frames'])
    rows.append(row)
dest=Path(opts.receipt) if opts.receipt else p/('phone-360-lowref.json' if mode else 'phone-360.json')
dest.parent.mkdir(parents=True,exist_ok=True)
dest.write_text(json.dumps(dict(sourceManifest=opts.manifest,clips=rows),indent=2)+'\n')
print(f'{len(rows)} hash-checked derivatives; {sum(x["bytes"] for x in rows)} encoded bytes; source FPS and frame count retained')
