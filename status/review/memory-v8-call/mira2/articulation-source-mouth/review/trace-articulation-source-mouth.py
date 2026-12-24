#!/usr/bin/env python3
import pathlib,cv2 as cv,numpy as np,json,csv
root=pathlib.Path(__file__).parent;src=root/'src';out=root/'articulation-source-mouth';proof=json.loads((out/'proof.json').read_text());cv.setNumThreads(1)
# Independent registration and optical measurements match QA script, streamed instead of caching whole frames.
def trace(path,source):
 c=cv.VideoCapture(str(path));templ=None;rows=[]
 while True:
  ok,f=c.read()
  if not ok:break
  g=cv.cvtColor(f,cv.COLOR_BGR2GRAY)
  if source:
   if templ is None:templ=g[285:415,282:406].copy()
   score=cv.matchTemplate(g[255:445,252:436],templ,cv.TM_CCOEFF_NORMED);_,_,_,(a,b)=cv.minMaxLoc(score);dx=a-30;dy=b-30;region=g[428+dy:486+dy,311+dx:411+dx];skin=np.median(g[417+dy:430+dy,320+dx:402+dx]);m=region<skin*.48
  else:
   if templ is None:templ=g[755:875,500:650].copy()
   score=cv.matchTemplate(g[735:895,480:670],templ,cv.TM_CCOEFF_NORMED);_,_,_,(a,b)=cv.minMaxLoc(score);dx=a-20;dy=b-20;region=g[958+dy:1045+dy,475+dx:682+dx];skin=np.median(g[915+dy:943+dy,485+dx:665+dx]);m=region<skin*.52
  x=m.sum(axis=1);rows.append([int(m.sum()),int((x>x.max()*.33).sum()) if x.max() else 0])
 c.release();return np.array(rows)
def norm(a):return (a-a.min())/max(1e-9,float(np.ptp(a)))
summary=[]
for p in proof:
 phrase=p['id'];N=p['frames'];t=np.arange(N)/30;old=trace(src/f'say-{phrase}.mp4',True);new=trace(out/f'say-{phrase}.mp4',False);ref=np.stack([np.interp(t,np.arange(len(old))/25,old[:,i]) for i in [0,1]],axis=1);rms=np.array(p['rms']);start=p['guards']['firstActiveFrame'];end=p['guards']['lastActiveFrame'];a=ref[start:end+1];b=new[start:end+1];activecorr=[float(np.corrcoef(a[:,i],b[:,i])[0,1]) for i in [0,1]];summary.append(dict(id=phrase,speechActiveAreaCorrelation=activecorr[0],speechActiveHeightCorrelation=activecorr[1]))
 with open(out/f'{phrase}-trace.csv','w') as f:
  w=csv.writer(f);w.writerow(['frame','seconds','donor_dark_area_px_registered','decoded_dark_area_px_registered','donor_dark_height_px','decoded_dark_height_px','exact_aac_rms','active_range']);w.writerows([[i,float(t[i]),int(ref[i,0]),int(new[i,0]),int(ref[i,1]),int(new[i,1]),float(rms[i]),int(start<=i<=end)] for i in range(N)])
 W,H=850,330;pad=45;w=W-2*pad;h=H-2*pad;X=lambda v:pad+v*t[-1]**-1*w;Y=lambda v:H-pad-v*h
 def points(v):return ' '.join(f'{X(tt):.2f},{Y(z):.2f}' for tt,z in zip(t,norm(v)))
 xs=X(t[start]);xe=X(t[end]);lines=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">','<rect width="100%" height="100%" fill="#fafafa"/>',f'<rect x="{pad}" y="{pad}" width="{xs-pad}" height="{h}" fill="#dedede"/><rect x="{xe}" y="{pad}" width="{W-pad-xe}" height="{h}" fill="#dedede"/>',f'<text x="45" y="23" font-family="sans-serif" font-size="14">{phrase} — source/decoded optical proxy, exact AAC energy (normalised)</text>']
 for val in [0,.5,1]:lines.append(f'<path d="M{pad} {Y(val)}H{W-pad}" stroke="#ddd"/><text x="5" y="{Y(val)+4}" font-size="11" fill="#555">{val}</text>')
 for tt in np.arange(0,np.ceil(t[-1]),.5):
  if tt<=t[-1]:lines.append(f'<path d="M{X(tt)} {pad}V{H-pad}" stroke="#ddd"/><text x="{X(tt)-12}" y="{H-pad+16}" font-size="11" fill="#555">{tt:.1f}s</text>')
 for v,co in [(ref[:,0],'#126ab2'),(new[:,0],'#e76823'),(rms,'#559757')]:lines.append(f'<polyline points="{points(v)}" fill="none" stroke="{co}" stroke-width="2"/>')
 lines+=['<text x="45" y="315" font-size="11" fill="#126ab2">Donor dark mouth area</text><text x="220" y="315" font-size="11" fill="#e76823">Decoded dark mouth area</text><text x="410" y="315" font-size="11" fill="#559757">Original AAC energy</text><text x="600" y="315" font-size="11">Grey: speech guards; not phoneme QA</text>','</svg>']
 (out/f'{phrase}-trace.svg').write_text('\n'.join(lines)+'\n')
(out/'active-range-qa.json').write_text(json.dumps(summary,indent=2)+'\n');print(summary)
