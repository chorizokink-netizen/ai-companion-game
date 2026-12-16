"""Generate a private, deterministic test WAV with classic Flite (no model/API)."""
import json, math, sys, wave, array, subprocess
from pathlib import Path
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
sr=22050
words=['Ah','No','Mom','Hello','there']
starts=[];dur=[];pcm=array.array('h',[0]*int(.34*sr))
for word in words:
    clip=array.array('h')
    clip.frombytes(subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi',
      '-i',f'flite=text={word}:voice=slt','-ar',str(sr),'-ac','1','-f','s16le','-']))
    # Detect the actual word; preserve 15 ms attack/release below the
    # amplitude criterion so timings correspond to audible test segments.
    audible=[i for i,n in enumerate(clip) if abs(n)>210]
    a=max(0,audible[0]-int(.015*sr));b=min(len(clip),audible[-1]+int(.015*sr))
    clip=clip[a:b]
    starts.append(round(len(pcm)/sr*1000));dur.append(round(len(clip)/sr*1000))
    pcm.extend(clip);pcm.extend([0]*int(.38*sr))
with wave.open(str(out/'english-test.wav'),'wb') as wav:
    wav.setparams((1,2,sr,0,'NONE','not compressed'));wav.writeframes(pcm.tobytes())
(out/'english-test.json').write_text(json.dumps({'words':words,'wtimes':starts,'wdurations':dur},indent=2)+'\n')
