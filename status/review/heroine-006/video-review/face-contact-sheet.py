#!/usr/bin/env python3
"""Chosen actual frame numbers, cropped/scaled for face comparison only."""
import argparse, io, subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('clips_dir',type=Path)
parser.add_argument('output',type=Path)
a=parser.parse_args()
# At source 24fps. Frame indices are chosen from visual samples, and the
# speech row is entirely within the signed 3.120s audio interval.
rows=[
 ('Слухає','listen',(5,58,115)),
 ('Говорить','speak',(39,49,56)),
 ('Усмішка / сміх','smile-laugh',(5,60,115)),
 ('Співчуття','empathy',(5,60,115)),
 ('Здивування','surprise',(5,60,115)),
 ('Думка / погляд убік','think-glance',(5,60,115)),
]
tile=500; gap=12; label_h=46; header=58
sheet=Image.new('RGB',(3*tile+4*gap,header+len(rows)*(tile+label_h+gap)+gap),(22,22,22))
draw=ImageDraw.Draw(sheet)
large=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',26)
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',21)
draw.text((gap,14),'Героїня №6 · кадри з відео 1080×1920',font=large,fill='#ffffff')
for row,(label,stem,frames) in enumerate(rows):
 path=a.clips_dir/f'{stem}-review.mp4'
 for col,n in enumerate(frames):
  # Decode selected frame from original stream. Crop native image, then
  # downsample to the review tile (no skin/face processing or sharpening).
  cmd=['ffmpeg','-hide_banner','-v','error','-xerror','-threads','2','-i',str(path),'-map','0:v:0','-vf',f'select=eq(n\\,{n}),crop=720:720:180:350','-fps_mode','passthrough','-frames:v','1','-threads','1','-f','image2pipe','-vcodec','png','-']
  data=subprocess.check_output(cmd)
  im=Image.open(io.BytesIO(data)).convert('RGB').resize((tile,tile),Image.Resampling.LANCZOS)
  x=gap+col*(tile+gap); y=header+row*(tile+label_h+gap)
  sheet.paste(im,(x,y))
  draw.text((x+4,y+tile+6),f'{label} · {n/24:.2f} с',font=font,fill='#f0f0f0')
a.output.parent.mkdir(exist_ok=True,parents=True)
sheet.save(a.output,optimize=True)
