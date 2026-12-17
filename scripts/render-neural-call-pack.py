"""Generate versioned local call clips from owner-approved fictional portraits."""
import argparse, concurrent.futures, hashlib, json, os, re, subprocess, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODEL = '3e4820d531cbbdef210793e4f1e3102372f3299c0bb6633cccad02ff6f6a5219'
PORTRAIT = {
    'female':'5da95df121c02cddb92bbe4b34bd7a0328915e83596f56e49bd8a7e759e21647',
    'male':'b5903dc2cac8fc75b03894f3f4ace66037b2d146eaa7e6b3ea0b263aef153301',
}
CLIPS = ('listen','think','hello','aha','understand','bye','farewell','day','night')
FF = ['ffmpeg','-hide_banner','-nostdin','-loglevel','error','-y']
def sha(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()
def render(task):
    gender, kind, a = task
    out = a.out / f'{gender}-{kind}.mp4'
    if out.exists() and out.stat().st_size > 1000:
        return
    print(f'{gender}-{kind}: begin',flush=True)
    idle = kind in ('listen','think')
    with tempfile.TemporaryDirectory(prefix=f'{gender}-{kind}-', dir=a.work) as path:
        p = Path(path)
        audio, face, rgb = p/'input.wav', p/'reference.jpg', p/'rgb'
        idle_seconds = 5.32 if kind=='listen' else 1.28
        rgb.mkdir()
        subprocess.run(FF+['-threads','1','-i',str(a.work/f'{gender}.jpg'),'-vf','scale=512:512',
            '-frames:v','1','-threads','1','-q:v','2',str(face)],check=True)
        phrase = ('marko-farewell' if gender=='male' else 'mira-farewell') if kind=='farewell' else kind
        source = ['-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t',str(idle_seconds)] if idle else [
            '-i',str(ROOT/f'public/voice/greeting-{gender}-{phrase}.wav')]
        subprocess.run(FF+source+['-ar','16000','-ac','1','-c:a','pcm_s16le',str(audio)],check=True)
        gesture = ('[{"t":0.65,"type":"nod","dur":0.55,"amp":3}]' if kind=='listen'
                   else '[{"t":0.6,"type":"look_right","dur":0.56,"amp":4}]')
        opts = [f'reference_image_file={face}','emotion=neutral','drive_eyes=true','paste_back=true',
                'head_motion='+('0.42' if idle else '0.55'),'fade_in_duration_sec=0.16','fade_out_duration_sec=0.18']
        if idle: opts.append(f'gestures={gesture}')
        # At 25 FPS, the pinned engine seed 475 schedules its first blink at
        # frame 61 (the generator first draws the end-open interval). Use >122
        # frames to place that blink inside both minimum open margins.
        seed=['--seed','475'] if kind=='listen' else []
        log = a.work/f'{gender}-{kind}.log'
        with log.open('wb') as f:
            subprocess.run([str(a.cli),'--family','talkinghead','--task','gen','--backend','cpu',
                '--threads',str(a.threads),'--model',str(a.model),'--audio',str(audio),'--out-dir',str(rgb),
                '--log',*seed,*[s for pair in (('--request-option',x) for x in opts) for s in pair]],
                cwd=p, check=True, stdout=f, stderr=subprocess.STDOUT, timeout=1000)
        dims = re.findall(r'RGB output:\s*([0-9]+x[0-9]+),\s*25 fps',log.read_text())[-1]
        args = FF+['-filter_threads','1','-filter_complex_threads','1','-f','image2','-c:v','rawvideo',
            '-pixel_format','rgb24','-video_size',dims,'-framerate','25','-i',str(rgb/'talkinghead_video_%06d.rgb')]
        crop='scale=480:480,crop=390:480,setsar=1'
        if idle:
            # At the loop seam, the second frame leads to frame zero as a
            # continuous 25 fps step. Exclude both duplicate endpoints.
            total=len(list(rgb.glob('talkinghead_video_*.rgb')))
            args += ['-filter_complex',f'[0:v]{crop},split[a][b];[b]trim=start_frame=1:end_frame={total-1},reverse,setpts=PTS-STARTPTS[r];[a][r]concat=n=2:v=1:a=0[v]','-map','[v]','-an']
        else:
            args += ['-vf',crop,'-an']
        ready = p/'ready.mp4'
        subprocess.run(args+['-c:v','libx264','-threads','2','-preset','fast','-crf','20','-pix_fmt','yuv420p',
            '-movflags','+faststart',str(ready)],check=True)
        os.replace(ready,out)
    print(f'{gender}-{kind}: {out.stat().st_size} B',flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('cli','model','work','out'):
        p.add_argument('--'+key,type=lambda x:Path(x).resolve(),required=True)
    p.add_argument('--jobs',type=int,default=2)
    p.add_argument('--threads',type=int,default=4)
    p.add_argument('--only',nargs='+',choices=CLIPS,default=CLIPS)
    a=p.parse_args()
    if sha(a.model)!=MODEL or any(sha(a.work/f'{g}.jpg')!=h for g,h in PORTRAIT.items()):
        raise SystemExit('Model or fictional portrait SHA-256 mismatch')
    a.out.mkdir(parents=True,exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=a.jobs) as pool:
        list(pool.map(render,[(g,k,a) for k in a.only for g in PORTRAIT]))
    manifest={f.name:{'bytes':f.stat().st_size,'sha256':sha(f)} for f in sorted(a.out.glob('*.mp4'))}
    (a.out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
