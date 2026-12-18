"""Ten held-out utterances, four paired mouth crops per utterance at identical PTS."""
import argparse,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import select,sha
from evaluate import init,face,quality_coords,write
p=argparse.ArgumentParser(description=__doc__)
for k in ('repo','landmarker','input','out'): p.add_argument('--'+k,type=Path,required=True)
a=p.parse_args()
env=init(a.repo,a.landmarker)
base,hd,_,mp=env
np,cv2,av=base.np,base.cv2,base.av
det=face(mp,a.landmarker)
rows=[r for r in select(a.repo) if r['id'] not in ('intro-day','sorry')
      and not r['id'].endswith(('general-01','goodbye-01','sadness-01'))]
assert len(rows)==10
tile_w,tile_h=214,138
margin=12
sheet=np.full((136+len(rows)*(tile_h+38),8*tile_w+2*margin,3),20,np.uint8)
font=cv2.FONT_HERSHEY_SIMPLEX
def label(s,x,y,size=.54,color=(235,235,235)):
    cv2.putText(sheet,s,(x,y),font,size,color,1,cv2.LINE_AA)
label('MUSE TALK V3    |    10 held-out utterances x 4 paired frames',margin,42,1.05)
label('Old / candidate side by side, identical frame time and mouth coordinates. Original Piper audio preserved.',margin,72,.72)
index=[]
for j,r in enumerate(rows):
    person,k,f=r['portraitId'],r['id'],r['file']
    old=a.repo/'public/neural-packs/v4'/person/f
    new=a.input/person/f
    assert hd.packets(old)==hd.packets(new) and sha(old)==r['sha256']
    frames=quality_coords(old,env,det); _,audio=base.audio(old)
    s,t=audio['speechStartMs'],audio['speechEndMs']
    ids=[round((s+(t-s)*x)/40) for x in (.12,.36,.60,.84)]
    selected={k:i for i,k in enumerate(ids)}
    y0=136+j*(tile_h+38)
    label(person+'  /  '+k,margin,y0-14,.75)
    for i,frame_idx in enumerate(ids):
        x=margin+2*i*tile_w
        label(f'BEFORE   {frame_idx*40} ms',x+2,y0+16,.50,(200,220,245))
        label(f'AFTER   {frame_idx*40} ms',x+tile_w+2,y0+16,.50,(170,236,190))
    with av.open(str(old)) as m,av.open(str(new)) as n:
        for i,(before,after) in enumerate(zip(m.decode(video=0),n.decode(video=0),strict=True)):
            if i not in selected: continue
            c=frames[i]; c=c if c is not None else next(v for v in frames if v is not None)
            nose,xaxis,yaxis,eye=c
            gx,gy=np.meshgrid(np.linspace(-.60,.60,tile_w-3),np.linspace(.23,.87,tile_h-24))
            px=np.float32(nose[0]+eye*(gx*xaxis[0]+gy*yaxis[0]))
            py=np.float32(nose[1]+eye*(gx*xaxis[1]+gy*yaxis[1]))
            for side,v in enumerate((before,after)):
                rgb=v.to_ndarray(format='rgb24')
                im=cv2.remap(rgb,px,py,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
                x=margin+(2*selected[i]+side)*tile_w
                sheet[y0+20:y0+tile_h-4,x:x+tile_w-3]=im
    index.append(dict(portrait=person,phrase=k,frameMs=[40*i for i in ids],beforeSha256=sha(old),afterSha256=sha(new)))
a.out.mkdir(parents=True,exist_ok=True)
assert cv2.imwrite(str(a.out/'mouth-crops-10x4.png'),cv2.cvtColor(sheet,cv2.COLOR_RGB2BGR))
write(a.out/'mouth-crops-index.json',index)
print('Verified 40 paired mouth crops',flush=True)
