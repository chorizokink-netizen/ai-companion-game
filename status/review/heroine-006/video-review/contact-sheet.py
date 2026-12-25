#!/usr/bin/env python3
"""Make a review contact sheet directly from decoded frames, no image generation."""
import argparse
import io
import json
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('clips',nargs='+',type=Path)
p.add_argument('--output',type=Path,required=True)
a=p.parse_args()
cell_w,cell_h=270,480
row_h=cell_h+32
cols=3
rows=len(a.clips)
sheet=Image.new('RGB',(cols*cell_w,rows*row_h),'#171717')
draw=ImageDraw.Draw(sheet)
fonts=['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf']
font=ImageFont.load_default()
for f in fonts:
 if Path(f).is_file():
  font=ImageFont.truetype(f,14);break
for row,path in enumerate(a.clips):
 j=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=duration','-of','json',str(path)]))
 dur=float(j['streams'][0]['duration'])
 for col,t in enumerate((0.2,dur*.5,dur-.2)):
  data=subprocess.check_output(['ffmpeg','-hide_banner','-v','error','-xerror','-ss',f'{t:.3f}','-i',str(path),'-map','0:v:0','-frames:v','1','-vf','scale=270:480','-threads','1','-f','image2pipe','-vcodec','png','-'])
  im=Image.open(io.BytesIO(data)).convert('RGB')
  x,y=col*cell_w,row*row_h
  sheet.paste(im,(x,y))
  draw.text((x+8,y+cell_h+8),f'{path.stem[:22]} · {t:.2f}s',font=font,fill='#eeeeee')
a.output.parent.mkdir(exist_ok=True,parents=True)
sheet.save(a.output,lossless=True)
