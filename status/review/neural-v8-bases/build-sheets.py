#!/usr/bin/env python3
"""Format six untouched generated bases and build matched visual review sheets."""
import hashlib, json, sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
OUT=Path(__file__).parent
ORIG=Path(sys.argv[1])
OLD=Path(sys.argv[2])
ORDER=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']
AGE=dict(zip(ORDER,[30,42,26,32,43,27]))
NEW=dict(zip(ORDER,[(.415,.710,.358),(.377,.666,.354),(.405,.654,.353),(.353,.662,.367),(.301,.634,.365),(.387,.658,.432)]))
PREV=dict(zip(ORDER,[(319/720,430/720,337/1280),(312/720,422/720,329/1280),(305/720,416/720,325/1280),(320/720,433/720,361/1280),(311/720,421/720,376/1280),(304/720,418/720,362/1280)]))
F='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONT=lambda n:ImageFont.truetype(F,n)
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
raws={};olds={};mf={}
for id in ORDER:
 p=ORIG/(id+'.png'); src=Image.open(p).convert('RGB');w,h=src.size
 # Largest exact 9:16 rectangle at native scale; remove only excess edge pixels.
 n=min(w//9,h//16); ww,hh=9*n,16*n; x,y=(w-ww)//2,(h-hh)//2
 crop=(x,y,x+ww,y+hh)
 export=src.crop(crop).resize((1080,1920),Image.Resampling.LANCZOS)
 dest=OUT/'portraits'/f'{id}.png'
 export.save(dest,compress_level=4)
 with Image.open(dest) as q:
  q.verify()
 with Image.open(dest) as q:
  assert q.size==(1080,1920) and q.mode=='RGB'
 a,b,c=NEW[id]
 NEW[id]=((a*w-x)/ww,(b*w-x)/ww,(c*h-y)/hh)
 raws[id]=export
 olds[id]=Image.open(OLD/(id+'.jpg')).convert('RGB')
 mf[id]={'fictional_candidate_target_age':AGE[id],'source_px':[w,h],'crop_xyxy':list(crop),'delivery_px':[1080,1920],'resampling':'Lanczos; only crop and resize, no retouch','source_sha256':digest(p),'output_sha256':digest(dest),'file':f'portraits/{id}.png'}
(OUT/'manifest.json').write_text(json.dumps({'base':'OpenAI ChatGPT image generation','reference_input':'none; each candidate generated independently from a text brief','portraits':mf},indent=2)+'\n')

def title(d,x,y,txt,n=28,color='#eef1f6'):d.text((x,y),txt,fill=color,font=FONT(n))
def canvas(w,h,headline,left,right,sub):
 im=Image.new('RGB',(w,h),'#10141a');d=ImageDraw.Draw(im); m=w//2
 title(d,39,20,headline,34)
 title(d,39,64,sub,18,'#abb8c7')
 d.line((m,103,m,h-25),fill='#485362',width=2)
 title(d,39,105,left,26,'#d0d5df');title(d,m+35,105,right,26,'#92d7c6')
 return im,d
p,d=canvas(1880,1255,'NEURAL V8  /  BASE PORTRAITS','ПОПЕРЕДНІ 6','НОВІ 6 · ВИГАДАНІ ЛЮДИ','Однакова вертикальна рамка  /  зліва чинні оригінали, справа нові кандидати')
for i,id in enumerate(ORDER):
 col,row=i%3,i//3
 for j,bank in enumerate((olds,raws)):
  x=39+j*940+col*295;y=153+row*544
  preview=bank[id].resize((266,473),Image.Resampling.LANCZOS)
  p.paste(preview,(x,y+34))
  title(d,x,y,id.upper()+('  /  '+str(AGE[id])+' років' if j else ''),21)
p.save(OUT/'portraits-before-after.webp',quality=92,method=6)

def region(im,anchors,l,r,t,b):
    # All crop dimensions here use distance between the iris centers, not pixel count.
    a,c,ey=anchors; a*=im.width;c*=im.width; ey*=im.height
    center=(a+c)*.5; i=c-a
    box=tuple(round(q) for q in (center+l*i,ey+t*i,center+r*i,ey+b*i))
    assert 0<=box[0]<box[2]<=im.width and 0<=box[1]<box[3]<=im.height,(box,im.size)
    return im.crop(box)
p,d=canvas(1880,2430,'NEURAL V8  /  EYES & SKIN','ПОПЕРЕДНІ 6','НОВІ 6 · ВИГАДАНІ ЛЮДИ','Ліворуч старе, праворуч нове  /  масштаб кропу прив’язаний до відстані між очима')
for i,id in enumerate(ORDER):
 y=160+i*371
 for j,(bank,marks) in enumerate(((olds,PREV),(raws,NEW))):
  x=39+j*940
  d.rounded_rectangle((x,y,x+875,y+346),radius=10,fill='#191e26')
  title(d,x+15,y+9,id.upper(),20,'#b4c0ca')
  im=bank[id]; k=marks[id]
  face=region(im,k,-1.03,1.03,-.70,1.50).resize((275,294),Image.Resampling.LANCZOS)
  eye=region(im,k,-.95,.95,-.31,.27).resize((534,163),Image.Resampling.LANCZOS)
  skin=region(im,k,-.82,.82,.22,.52).resize((534,98),Image.Resampling.LANCZOS)
  p.paste(face,(x+15,y+40));p.paste(eye,(x+319,y+40));p.paste(skin,(x+319,y+229))
  title(d,x+320,y+206,'ОЧІ',14,'#b4c0ca')
  title(d,x+320,y+329,'ШКІРА',14,'#b4c0ca')
p.save(OUT/'eyes-and-skin-before-after.webp',quality=93,method=6)
