"""Build the shareable A/B contact sheet and summarize observed decoded frame timings."""
import argparse,csv,json,statistics
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
NAMES=["mira-1","mira-2","mira-3","marko-1","marko-2","marko-3"]
a=argparse.ArgumentParser()
a.add_argument("temp",type=Path)
opts=a.parse_args();tmp=opts.temp
root=Path(__file__).parent
read=lambda f: json.loads(f.read_text(encoding="utf-8-sig"))
pairs={q:read(tmp/f"{q}-sheet.json") for q in NAMES}
sheet=Image.new("RGB",(1440,3*640+54),"#151922")
draw=ImageDraw.Draw(sheet)
try: font=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",24)
except OSError: font=ImageFont.load_default()
draw.text((18,10),"Neural v7: V6 control / V7 idle · same decoded frame",fill="white",font=font)
for i,q in enumerate(NAMES):
    im=Image.open(tmp/f"{q}.png")
    assert im.size==(720,640)
    extrema=im.crop((0,48,720,640)).convert("L").getextrema()
    assert extrema[1]-extrema[0]>80,(q,"black/missing frame",extrema)
    sheet.paste(im,((i%2)*720,54+(i//2)*640))
sheet.save(root/"before-after.webp","WEBP",quality=88)
rows=[]
details={}
for who in NAMES:
    log=read(tmp/f"bench-chromium-{who}.json")
    assert len(log["events"])==10
    assert [i["kind"] for i in log["events"]]==["listen","reaction","speech","listen","reaction","speech","listen","reaction","speech","listen"]
    details[who]=log
    def stats(items):
        return [round(float(f(items)),1) for f in [min,statistics.median,max]]
    k={j: [e["latencyMs"] for e in log["events"] if e["kind"]==j] for j in ["reaction","speech","listen"]}
    rows.append([who,round(k["listen"][0],1),*stats(k["reaction"]),*stats(k["speech"]),*stats(k["listen"][1:])])
with (root/"latency.csv").open("w",encoding="utf-8",newline="") as f:
    writer=csv.writer(f)
    writer.writerow(["portrait","cold_listen_ms","reaction_min_ms","reaction_median_ms","reaction_max_ms",
      "speech_min_ms","speech_median_ms","speech_max_ms","listen_return_min_ms","listen_return_median_ms","listen_return_max_ms"])
    writer.writerows(rows)
(root/"review-metadata.json").write_text(json.dumps({"timing":details,"sheet":pairs},indent=2)+"\n",encoding="utf-8")
for row in rows:print(*row)
