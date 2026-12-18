"""Generate reproducible, audio-identical 720x1280 comparison reels."""
import argparse
import json
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
import sys
from corpus import select

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("repo","out","landmarker"):
        p.add_argument("--"+k,type=Path,required=True)
    p.add_argument("--candidate",required=True,help="Label=folder")
    p.add_argument("--cpu",action="store_true",help="Use libx264 without contending for the shared GPU")
    p.add_argument("--ids",nargs="*",default=["intro-day","rich-mira-persona-01","rich-marko-persona-01"])
    p.add_argument('--all-portraits',action='store_true')
    a=p.parse_args()
    from evaluate import init,face,quality_coords
    env=init(a.repo,a.landmarker)
    base,hd,_,mp=env
    if a.cpu:
        hd.codec_options=lambda mode: ("libx264",{"preset":"fast","profile":"baseline","level":"3.1","crf":"22","threads":"3"})
    av,cv2,np=base.av,base.cv2,base.np
    detector=face(mp,a.landmarker)
    label,folder=a.candidate.split("=",1)
    if not label.isascii() or not all(c.isalnum() or c in '-_ ' for c in label):
        raise ValueError("ASCII label for chart rendering required")
    folder=Path(folder)
    source=a.repo/"public/neural-packs/v4"
    a.out.mkdir(parents=True,exist_ok=True)
    for e in select(a.repo,a.all_portraits):
        if e["id"] not in a.ids:
            continue
        person,k,f=e["portraitId"],e["id"],e["file"]
        old=source/person/f
        new=folder/person/f
        if not new.exists() or hd.packets(old)!=hd.packets(new):
            raise ValueError(f"{person}/{k} was not generated with the same audio")
        coords=quality_coords(old,env,detector)
        def reel():
            with av.open(str(old)) as a1,av.open(str(new)) as a2:
                for i,(before,after) in enumerate(zip(a1.decode(video=0),a2.decode(video=0),strict=True)):
                    rows=[]
                    for fr in (before,after):
                        v=fr.to_ndarray(format="rgb24")
                        c=coords[i]
                        if c is None:
                            c=next((x for x in coords if x is not None),None)
                        nose=c[0]
                        cx,cy=round(nose[0]),round(nose[1]+c[3]*.56)
                        x1,x2=max(0,cx-102),min(720,cx+102)
                        y1,y2=max(0,cy-53),min(1280,cy+53)
                        image=cv2.resize(v,(352,626),interpolation=cv2.INTER_AREA)
                        zoom=cv2.resize(v[y1:y2,x1:x2],(352,183),interpolation=cv2.INTER_CUBIC)
                        rows.append((image,zoom))
                    canvas=np.full((1280,720,3),18,np.uint8)
                    canvas[94:720,4:356],canvas[94:720,364:716]=rows[0][0],rows[1][0]
                    canvas[788:971,4:356],canvas[788:971,364:716]=rows[0][1],rows[1][1]
                    for line,x,y,s in [("Current V4",13,73,.82),(label,373,73,.82),
                        ("Same source audio and timing",12,1032,.7),(person+" / "+k,12,1089,.68)]:
                        cv2.putText(canvas,line,(x,y),cv2.FONT_HERSHEY_SIMPLEX,s,(230,238,245),2,cv2.LINE_AA)
                    yield canvas
        out=a.out/f"{person}-{k}.mp4"
        size,h=hd.encode(out,old,None,reel(),True,"nvenc-tight")
        print(person,k,size,h,flush=True)
if __name__=="__main__":
    main()
