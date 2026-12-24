from pathlib import Path
import subprocess as sp, json, math, sys
import numpy as np
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
vid=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root.parent/'mira2-voice-derivative/articulation-source-mouth'
output=Path(sys.argv[2]).resolve() if len(sys.argv)>2 else root/'qa'
output.mkdir(parents=True,exist_ok=True)
try:
 from praatio import textgrid
except ImportError:
 raise SystemExit('Run with isolated MFA Python')
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14)
big=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',17)
rows=[]
for file in sorted((root/'aligned').glob('*.TextGrid')):
 key=file.stem
 x=textgrid.openTextgrid(str(file),includeEmptyIntervals=True)
 words=x.getTier('words').entries
 phones=x.getTier('phones').entries
 p=vid/f'say-{key}.mp4'
 # Decode actual candidate pixels only, no synthesis, crop at full resolution.
 width,height=320,210
 raw=sp.check_output(['ffmpeg','-v','error','-i',str(p),'-vf',f'crop={width}:{height}:410:895','-an','-f','rawvideo','-pix_fmt','rgb24','-'])
 frames=np.frombuffer(raw,dtype=np.uint8).reshape((-1,height,width,3))
 # Oral cavity trace is a proxy only; the phoneme interval is independent audio alignment.
 tracepath=vid/f'{key}-trace.csv'
 trace=np.genfromtxt(tracepath,delimiter=',',names=True) if tracepath.exists() else None
 events=[]
 for a,b,phone in phones:
  if phone not in ('p','b','m','pʲ','bʲ','mʲ','ɔ','o','u','ʊ'):continue
  word=next((s for wa,wb,s in words if wa-.001<=a<wb-.001),'')
  center=(a+b)/2
  indices=list(range(max(0,math.floor(a*30)-2),min(len(frames),math.ceil(b*30)+3)))
  if len(indices)>10:indices=sorted(set([indices[0],indices[1],math.floor(a*30),round(center*30),math.ceil(b*30)-1,indices[-2],indices[-1]]))
  if len(indices)<5:continue
  expected='closure' if phone[0] in 'pbm' else 'rounding'
  vals=[float(trace['decoded_dark_area_px_registered'][i]) for i in indices] if trace is not None else None
  events.append(dict(id=key,word=word,phone=phone,start=a,end=b,expected=expected,frames=indices,centerFrame=round(center*30),darkAreas=vals))
 W,H=180,122; label=185; nx=max(len(e['frames']) for e in events)
 sheet=Image.new('RGB',(label+nx*W,len(events)*(H+28)),(27,27,30));d=ImageDraw.Draw(sheet)
 for r,e in enumerate(events):
  y=r*(H+28)
  d.text((4,y+11),f"{e['word']} /{e['phone']}/",font=big,fill='white')
  d.text((4,y+38),f"{e['start']:.2f}–{e['end']:.2f} s",font=font,fill='white')
  d.text((4,y+63),e['expected'],font=font,fill='white')
  for c,i in enumerate(e['frames']):
   t=i/30; xx=label+c*W; im=Image.fromarray(frames[i]).resize((W,H),Image.Resampling.LANCZOS)
   sheet.paste(im,(xx,y+24))
   inside=e['start']<=t<e['end']
   d.text((xx+3,y+3),f"{i} / {t:.3f}s",font=font,fill='#90ee90' if inside else 'white')
   if inside:d.rectangle((xx,y+24,xx+W-1,y+H+23),outline='#90ee90',width=2)
 sheet.save(output/f'{key}-phoneme-crops.webp',quality=93)
 rows.extend(events)
(output/'phoneme-events.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2))
