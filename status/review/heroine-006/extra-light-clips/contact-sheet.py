#!/usr/bin/env python3
from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import subprocess, io
root=Path(__file__).resolve().parent
panels=[('farewell-wave','Прощання',[0.75,2.75,4.0]),('quiet-laugh','Тихий сміх',[0.75,2.5,4.0]),('touched','Зворушення',[0.75,3.25,4.25])]
margin=24; gap=18; width=540; height=960; bar=56
W=margin*2+3*width+2*gap; H=margin*2+3*(height+bar)+2*gap
canvas=Image.new('RGB',(W,H),(18,20,22)); draw=ImageDraw.Draw(canvas)
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',29)
small=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',22)
for row,(name,label,times) in enumerate(panels):
    y=margin+row*(height+bar+gap)
    for i,t in enumerate(times):
        x=margin+i*(width+gap)
        raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(root/'clips'/(name+'.mp4')),'-frames:v','1','-f','image2pipe','-vcodec','png','-'])
        image=Image.open(io.BytesIO(raw)).convert('RGB'); assert image.size==(width,height)
        draw.text((x+3,y+10),label if i==0 else '',font=font,fill=(244,244,244)); draw.text((x+width-100,y+14),f'{t:.2f} с',font=small,fill=(193,200,204));canvas.paste(image,(x,y+bar))
canvas.save(root/'Heroine-6-New-Video-Frames.png',optimize=True)
