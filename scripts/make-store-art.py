"""Render the Play artwork from brand colours and geometric shapes (Pillow)."""
from math import hypot, sin
from pathlib import Path
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

root = Path(__file__).resolve().parents[1]
output = root / 'store' / 'assets'
output.mkdir(exist_ok=True, parents=True)
source_icon = Image.open(root / 'public' / 'icon-512.png').convert('RGBA')
square = Image.new('RGBA', source_icon.size, '#1f281e')
square.alpha_composite(source_icon)
square.save(output / 'icon-512.png', optimize=True)

s = 2
w, h = 1024 * s, 500 * s
palette = [(26, 34, 27), (42, 51, 40)]
scene = Image.new('RGB', (w, h))
px = scene.load()
for y in range(h):
    for x in range(w):
        halo = max(0, 1 - hypot((x-1490)/1160, (y-480)/870))
        px[x, y] = tuple(round(v + (palette[1][k]-v)*halo) for k,v in enumerate(palette[0]))
glow = Image.new('RGBA', (w, h))
gd = ImageDraw.Draw(glow)
gd.ellipse((1115, 96, 1814, 867), fill=(219, 148, 105, 78))
glow = glow.filter(ImageFilter.GaussianBlur(110))
scene = Image.alpha_composite(scene.convert('RGBA'), glow)
draw = ImageDraw.Draw(scene)
def poly(points, fill):
    draw.polygon([(round(x*s),round(y*s)) for x,y in points], fill)
def ellipse(box, fill):
    draw.ellipse(tuple(round(x*s) for x in box), fill)
def rect(box, fill, rad=0):
    draw.rounded_rectangle(tuple(round(x*s) for x in box), radius=rad*s, fill=fill)
# Warm arch, with a dusky landscape inside the window.
mask = Image.new('L',(w,h))
md = ImageDraw.Draw(mask)
def arch(d, x, y, width, bottom, value):
    d.ellipse((x*s,y*s,(x+width)*s,(y+width)*s),fill=value)
    d.rectangle((x*s,(y+width/2)*s,(x+width)*s,bottom*s),fill=value)
arch(draw, 580, 63, 299, 405, '#c58a63')
arch(draw, 591, 74, 277, 394, '#302e32')
arch(md, 599, 82, 261, 386, 255)
view = Image.new('RGB',(w,h),'#564750')
vd = ImageDraw.Draw(view)
for y in range(82*s,387*s):
    t=(y/s-82)/305
    vd.line((598*s,y,861*s,y), fill=tuple(round(a+(b-a)*t) for a,b in zip((47,53,63),(215,141,104))))
vd.ellipse((773*s,130*s,828*s,185*s),fill='#fdf1bf')
vd.ellipse((787*s,123*s,842*s,175*s),fill='#4e4b47')
for x,y in [(680,133),(741,119),(831,161),(648,179),(719,172),(789,201)]:
    vd.ellipse((x*s,y*s,(x+2)*s,(y+2)*s),fill='#ebd1ac')
vd.polygon([(599*s,271*s),(649*s,239*s),(712*s,259*s),(755*s,237*s),(815*s,275*s),(862*s,253*s),(862*s,388*s),(599*s,388*s)],fill='#556452')
vd.polygon([(598*s,321*s),(665*s,278*s),(729*s,311*s),(794*s,279*s),(862*s,331*s),(862*s,388*s),(598*s,388*s)],fill='#354e40')
vd.polygon([(597*s,353*s),(653*s,320*s),(735*s,341*s),(794*s,322*s),(861*s,360*s),(861*s,390*s),(599*s,390*s)],fill='#233c30')
scene.paste(view,(0,0),mask)
draw = ImageDraw.Draw(scene)
rect((723, 89, 733, 388),'#302e32')
rect((599, 234, 860, 244),'#302e32')
rect((558,384,903,405),'#d09369',4)
rect((569,401,891,417),'#6b4d3e',2)
# Cup silhouette and quiet steam on the ledge.
ellipse((798,385,881,403),'#764f42')
ellipse((850,358,878,380),'#efbc91')
ellipse((855,363,872,375),'#394236')
rect((804,352,862,396),'#e2a982',11)
ellipse((804,347,862,360),'#f4c49a')
ellipse((810,350,856,356),'#744d40')
for n in range(2):
    points=[(round((823+10*n+3*sin(i/9+n))*s),round((343-i)*s)) for i in range(30)]
    draw.line(points,fill='#d1a888',width=2*s)
# The left-hand wordmark reads at Play thumbnail scale.
font_dir='/usr/share/fonts/truetype/artifacts/playfair-display'
serif=os.environ.get('STORE_SERIF',font_dir+'/PlayfairDisplay_400Regular.ttf')
font=ImageFont.truetype(serif,93*s)
sans=ImageFont.truetype('DejaVuSans.ttf',14*s)
def type_at(x,y,value,face,fill):
    draw.text((x*s,y*s),value,font=face,fill=fill,anchor='lt')
type_at(115,119,'Тихо',font,'#faecd8')
type_at(115,212,'вдома',font,'#faecd8')
rect((118,329,171,332),'#daaa80',1)
type_at(117,351,'І Н Т Е Р А К Т И В Н А   3 D - К І М Н А Т А',sans,'#d7c7ac')
scene.convert('RGB').resize((1024,500),Image.Resampling.LANCZOS).save(output/'feature-graphic.png',optimize=True)
