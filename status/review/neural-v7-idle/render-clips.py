"""Offline two-column v6/v7 color/motion review. Presentation latency is measured separately in Chromium."""
import argparse, fractions, hashlib, json
from pathlib import Path
import av, cv2 as cv, numpy as np
from PIL import Image,ImageDraw,ImageFont
cv.setNumThreads(1)
parser=argparse.ArgumentParser()
parser.add_argument("temp",type=Path);parser.add_argument("pack",type=Path)
opts=parser.parse_args()
root=Path(__file__).parent
assets=root.parent
read=lambda p: json.loads(p.read_text(encoding="utf-8-sig"))
timelines=read(opts.temp/"timeline.json")
anchors=read(root/"anchors.json")
W,H=360,640
R=25
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
uvx=(xx+.5)/W;uvy=(yy+.5)/H
def smooth(lo,hi,x):
    a=np.clip((x-lo)/(hi-lo),0.,1.);return a*a*(3.-2.*a)
def region(x,y,p,r,lo,hi):
    return 1-smooth(lo,hi,np.hypot((x-p[0])/r[0],(y-p[1])/r[1]))
class Warp:
    def __init__(self,a):
        self.a=a
        px,py=a["pivot"];dx=uvx-px;dy=uvy-py
        self.dx=dx*720;self.dy=dy*1280
        self.head=region(uvx,uvy,a["pivot"],a["faceR"],.51,1.3)
        y=uvy-a["chinY"]
        self.sch=smooth(.04,.17,y)*(1-smooth(.26,.41,y))*(1-smooth(.24,.52,abs(dx)))*smooth(.025,.20,abs(dx))*smooth(.015,.07,uvx)*(1-smooth(.93,.985,uvx))*(1-smooth(.96,.995,uvy))
    def apply(self,b,m):
        radians=np.deg2rad(m["rollDeg"]);c=np.cos(radians);s=np.sin(radians)
        ux=uvx+self.head*((c*self.dx-s*self.dy-self.dx+m["headX"])/720.)
        uy=uvy+self.head*((s*self.dx+c*self.dy-self.dy)/1280.)+self.sch*(m["shoulderY"]/1280.)
        if m["gazeX"] or m["gazeY"]:
            a=self.a; r=(a["eyeRX"],a["eyeRY"])
            eye=np.maximum(region(ux,uy,a["left"],r,.22,1),region(ux,uy,a["right"],r,.22,1))
            ux+=eye*(m["gazeX"]/720);uy+=eye*(m["gazeY"]/1280)
        return cv.remap(b,(ux*W-.5).astype(np.float32),(uy*H-.5).astype(np.float32),cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
def load_video(path,limit):
    with av.open(str(path)) as f:
        return [v.reformat(width=W,height=H,format="rgb24").to_ndarray() for _,v in zip(range(limit),f.decode(video=0))]
def pcm_block(path):
    with av.open(str(path)) as f:
        resampler=av.AudioResampler(format="fltp",layout="mono",rate=48000)
        return np.concatenate([a.to_ndarray().reshape(-1) for v in f.decode(audio=0) for a in resampler.resample(v)])
def relight(path):
    gain=np.asarray(Image.open(path).convert("RGB"),np.float32)/255
    assert gain.shape == (H, W*2, 3),gain.shape
    gain=1.28*(256.*gain[:,:W]+gain[:,W:])/257.
    def f(rgb):
        v=rgb.astype(np.float32)/255
        v=np.where(v<.04045,v/12.92,((v+.055)/1.055)**2.4)
        v=np.clip(v*gain,0,1)
        return np.uint8(np.clip(np.round(255*np.where(v<.0031308,12.92*v,1.055*v**(1/2.4)-.055)),0,255))
    return f
def title(who,light):
    im=Image.new("RGB",(720,32),"#151922")
    try: font=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",19)
    except OSError:font=ImageFont.load_default()
    d=ImageDraw.Draw(im)
    for x,label in [(10,"V6"),(370,"V7")]:d.text((x,3),f"{label} / {who} / {light}",fill="white",font=font)
    return np.asarray(im)
output={}
for name,plan in timelines.items():
    who,light=plan["who"],plan["lighting"]
    night=light=="night"; suffix="night-listen" if night else "listen"
    v6=assets/"neural-v6-transitions"
    src=v6/"listening"/f"{who}-{suffix}.mp4"
    states=assets/("neural-v5c" if night else "neural-v4")/"clips"/f'{who}-{"night-" if night else ""}smile.mp4'
    speech=opts.pack/who/"say-hello.mp4"
    voice=load_video(speech,240);react=load_video(states,200)
    assert voice and react,(who,"empty state")
    color=relight(v6/"gain"/f"{who}.png") if night else None
    if color:voice=[color(x) for x in voice]
    cut=plan["cut"];resume_at=cut+1+len(react)+len(voice)
    stop=plan["resume"]+max(0,500-resume_at)
    idle=load_video(src,max(cut+1,stop+1))
    w=Warp(anchors[who]["profiles"][light])
    audio=np.zeros(960000,np.float32); offset=(cut+1+len(react))*1920
    orig=pcm_block(speech);count=min(orig.size,audio.size-offset)
    audio[offset:offset+count]=orig[:count]
    assert np.max(np.abs(audio))>.05
    dst=root/(name+"-20s.mp4")
    with av.open(str(dst),"w",options={"movflags":"+faststart"}) as o:
        vs=o.add_stream("libx264",rate=25, options={"preset":"fast","crf":"22"})
        vs.width=720;vs.height=672;vs.pix_fmt="yuv420p";vs.codec_context.thread_count=2
        aus=o.add_stream("aac",rate=48000);aus.layout="mono";aus.bit_rate=96000
        hdr=title(who,light); merged=np.zeros((672,720,3),np.uint8); merged[:32]=hdr
        for i in range(500):
            if i<=cut: v6=idle[i];v7=w.apply(v6,plan["motion"][i])
            elif i<=cut+len(react):v6=v7=react[i-cut-1]
            elif i<resume_at:v6=v7=voice[i-cut-len(react)-1]
            else:v6=idle[plan["resume"]+i-resume_at];v7=w.apply(v6,plan["motion"][i])
            merged[32:,:360]=v6;merged[32:,360:]=v7
            frame=av.VideoFrame.from_ndarray(merged,format="rgb24")
            frame.pts=i;frame.time_base=fractions.Fraction(1,25)
            for packet in vs.encode(frame):o.mux(packet)
            for p in (1920*i,1920*i+960):
                af=av.AudioFrame.from_ndarray(audio[p:p+960].reshape(1,-1),format="fltp",layout="mono")
                af.sample_rate=48000;af.time_base=fractions.Fraction(1,48000);af.pts=p
                for packet in aus.encode(af):o.mux(packet)
        for stream in (vs,aus):
            for packet in stream.encode(None):o.mux(packet)
    with av.open(str(dst)) as f:
        s=f.streams.video[0];duration=float(s.duration*s.time_base)
        count=sum(1 for _ in f.decode(video=0));assert duration==20. and count==500 and f.streams.audio[0].codec_context.name=="aac"
    output[name]={"file":dst.name,"duration":duration,"frames":count,"daylight":light,"cutFrame":cut,
      "speechFirstFrame":cut+1+len(react),"audioPeak":round(float(np.max(np.abs(audio))),4),
      "sha256":hashlib.sha256(dst.read_bytes()).hexdigest(),"bytes":dst.stat().st_size,"sourceSpeechSha256":hashlib.sha256(speech.read_bytes()).hexdigest()}
    print(name,output[name],flush=True)
(root/"clip-metadata.json").write_text(json.dumps(output,indent=2)+"\n",encoding="utf-8")
