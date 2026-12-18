"""Generate a contact sheet of six frames from one exact-timed A/B pair."""
import argparse
from pathlib import Path
__import__('sys').path.insert(0,str(Path(__file__).resolve().parent))
from evaluate import init,face,quality_coords

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ("repo","landmarker","old","new","out"):
        p.add_argument("--"+k,type=Path,required=True)
    a=p.parse_args()
    base,hd,_,mp=env=init(a.repo,a.landmarker)
    cv2,np,av=base.cv2,base.np,base.av
    if hd.packets(a.old)!=hd.packets(a.new):
        raise ValueError("Different AAC")
    det=face(mp,a.landmarker)
    coords=quality_coords(a.old,env,det)
    choices={max(0,min(len(coords)-1,round(len(coords)*p))) for p in (.17,.27,.39,.51,.63,.74)}
    rows=[]
    with av.open(str(a.old)) as of,av.open(str(a.new)) as nf:
        for i,(before,after) in enumerate(zip(of.decode(video=0),nf.decode(video=0),strict=True)):
            if i not in choices or not coords[i]:
                continue
            r=np.zeros((153,548,3),np.uint8)
            cv2.putText(r,f"{i*40} ms   current / candidate",(3,19),cv2.FONT_HERSHEY_SIMPLEX,.57,(245,245,245),1,cv2.LINE_AA)
            x,y=map(round,coords[i][0])
            x1,x2=max(0,x-125),min(720,x+125)
            y1,y2=max(0,y-12),min(1280,y+106)
            for k,frame in enumerate((before,after)):
                clip=frame.to_ndarray(format="rgb24")[y1:y2,x1:x2]
                r[28:148,4+274*k:270+274*k]=cv2.resize(clip,(266,120))
            rows.append(r)
    a.out.write_bytes(cv2.imencode(".png",cv2.cvtColor(np.concatenate(rows),cv2.COLOR_RGB2BGR))[1].tobytes())
if __name__=="__main__":
    main()
