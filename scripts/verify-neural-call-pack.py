"""Verify full paired H.264 media and exact sound/video durations before review."""
from pathlib import Path
import argparse, hashlib, json, subprocess

ROOT=Path(__file__).resolve().parents[1]
PHRASES=('day','night','hello','aha','understand','bye','farewell')
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('folder',type=Path)
args=parser.parse_args()
manifest={}
def probe(path):
    return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))
for gender, name in [('female','mira'),('male','marko')]:
    for phrase in ('listen','think',*PHRASES):
        p=args.folder/f'{gender}-{phrase}.mp4'
        data=p.read_bytes()
        assert 1000<len(data)<=1_500_000 and 0<data.find(b'moov')<data.find(b'mdat'),p
        meta=probe(p)
        assert len(meta['streams'])==1,p
        stream=meta['streams'][0]
        seconds=float(stream['duration'])
        assert (stream['width'],stream['height'],stream['codec_name'],stream['pix_fmt'])==(390,844,'h264','yuv420p'),p
        assert stream['avg_frame_rate']=='25/1',p
        info={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'seconds':seconds}
        if phrase in PHRASES:
            stem=f'{name}-farewell' if phrase=='farewell' else phrase
            wav=ROOT/f'public/voice/greeting-{gender}-{stem}.wav'
            voice_seconds=float(probe(wav)['format']['duration'])
            assert abs(seconds-voice_seconds)<.052,(p,seconds,voice_seconds)
            info['voiceSeconds']=voice_seconds
            info['voiceSha256']=hashlib.sha256(wav.read_bytes()).hexdigest()
        else:
            assert seconds>=2.4,p
            frames=subprocess.check_output(['ffmpeg','-v','error','-i',str(p),'-vf','scale=48:96,format=gray','-an','-f','rawvideo','-'])
            sz=48*96
            imgs=[frames[i:i+sz] for i in range(0,len(frames),sz)]
            diff=lambda a,b:sum(abs(x-y) for x,y in zip(a,b))/sz
            info['seamMeanLumaDelta']=round(diff(imgs[-1],imgs[0]),4)
            info['maxAdjacentMeanLumaDelta']=round(max(diff(a,b) for a,b in zip(imgs,imgs[1:])),4)
            assert info['seamMeanLumaDelta']<2,(p,info)
        manifest[p.name]=info
(args.folder/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
print(f'Verified {len(manifest)} clips, {sum(x["bytes"] for x in manifest.values()):,} bytes.')
