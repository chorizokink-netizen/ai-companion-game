"""Lossless review sheets from matched source crops; never read mobile renders."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

PORTRAITS = {f"{p}-{i}": f"{label} {i}" for p,label in
             (("mira","Міра"),("marko","Марко")) for i in range(1,4)}
BG, CARD, TEXT, MUTED, ACCENT = "#111723", "#1a2433", "#f7f9fc", "#a9b5c8", "#86e1cc"

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def validate(rows, base):
    assert set(r["portrait"] for r in rows) == set(PORTRAITS), "must cover all six faces"
    pairs = set()
    for r in rows:
        ident = (r["portrait"], r["clip"], r["frame"])
        assert ident not in pairs, f"duplicate frame: {ident}"
        pairs.add(ident)
        sw, sh = r["source_size"]
        x, y, w, h = r["crop_xywh"]
        assert sw > 540 and sh > 960, f"mobile source: {ident}"
        assert 0 <= x < x+w <= sw and 0 <= y < y+h <= sh
        assert r["pts_ms"] >= 0 and r["phone"]
        left,right = [base / r[side] for side in ("before","after")]
        li,ri = [Image.open(p).convert("RGB") for p in (left,right)]
        assert li.size == ri.size == (w,h), f"pre-scaled or unpaired crop: {ident}"
        a,b = np.asarray(li,dtype=np.int16),np.asarray(ri,dtype=np.int16)
        d = np.abs(a-b)
        assert np.any(d), f"zero pixel A/B delta: {ident}"
        assert d.max() <= r.get("max_delta_limit",32), f"unbounded correction: {ident}"
        if "phone_interval_ms" in r:
            start,end=r["phone_interval_ms"]
            assert start <= r["pts_ms"] < end, f"phone timing mismatch: {ident}"
        r["before_sha256"]=digest(left)
        r["after_sha256"]=digest(right)
        r["changed_pixels"]=int(np.count_nonzero(d.any(axis=-1)))
        r["max_channel_delta"]=int(d.max())
        r["mean_channel_delta"]=round(float(d.mean()),4)
    for p in PORTRAITS:
        selected = [r for r in rows if r["portrait"]==p]
        assert len(selected)>=3 and len(set(r["phone"] for r in selected))>=3, f"not enough phones for {p}"

def font(size,bold=False):
    return ImageFont.truetype("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf",size)

def make_sheet(portrait, rows, base, out, scale):
    crop_width=max(r["crop_xywh"][2] for r in rows)*scale
    crop_height=max(r["crop_xywh"][3] for r in rows)*scale
    gap,side,top,pad=24,28,144,14
    cell_w=max(crop_width+2*pad,280); cell_h=crop_height+2*pad
    row_h=cell_h+61
    width=side*2+cell_w*2+gap
    height=top+row_h*len(rows)+62
    image=Image.new("RGB",(width,height),BG)
    draw=ImageDraw.Draw(image)
    draw.text((side,23),f"{PORTRAITS[portrait]}  /  Ліпсинк V5",font=font(29,True),fill=TEXT)
    draw.text((side,64),"Вирізи з вихідних кадрів · не 540p",font=font(18),fill=MUTED)
    all_released = all(r.get("after_kind") == "decoded_release_source" for r in rows)
    right = "ПІСЛЯ  /  ВХІД ДЛЯ ГРИ" if all_released else "ПІСЛЯ  /  ТЕСТ ОБРОБКИ"
    for i,label in enumerate(("ДО  /  ВХІДНИЙ КАДР",right)):
        draw.text((side+i*(cell_w+gap),110),label,font=font(15,True),fill=ACCENT if i else MUTED)
    for ri,r in enumerate(rows):
        top_y=top+ri*row_h
        for col,key in enumerate(("before","after")):
            x=side+col*(cell_w+gap)
            draw.rounded_rectangle((x,top_y,x+cell_w-1,top_y+cell_h),radius=8,fill=CARD)
            with Image.open(base/r[key]) as raw:
                crop=raw.convert("RGB")
                if scale>1: crop=crop.resize((crop.width*scale,crop.height*scale),Image.Resampling.BICUBIC)
                image.paste(crop,(x+(cell_w-crop.width)//2,top_y+(cell_h-crop.height)//2))
        sw,sh=r["source_size"]
        label=f"/{r['phone']}/ · {r['pts_ms']:.0f} мс · {r.get('feature_uk','рух губ')}"
        draw.text((side,top_y+cell_h+7),label,fill=TEXT,font=font(17,True))
        draw.text((side,top_y+cell_h+32),f"{r['clip']} · {sw}×{sh} · кадр {r['frame']}",fill=MUTED,font=font(15))
    zoom="Показ 1:1." if scale==1 else f"Для перегляду: {scale}× з однаковим масштабом в обох колонках."
    if not all_released:
        zoom += " Не показує оновлення в грі."
    draw.text((side,height-49),zoom,font=font(14),fill=MUTED)
    draw.text((side,height-29),"Перевірні оригінальні PNG-вирізи: 1 піксель файла = 1 піксель кадру.",font=font(13),fill=MUTED)
    image.save(out/f"{portrait}-mouth.webp",format="WEBP",lossless=True,method=6)

if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("pairs",type=Path)
    args.add_argument("--scale",type=int,choices=(1,2),default=2)
    a=args.parse_args()
    base=a.pairs.parent
    rows=json.loads(a.pairs.read_text())
    validate(rows,base)
    out=base/"sheets"
    out.mkdir(exist_ok=True)
    for p in PORTRAITS:
        make_sheet(p,[r for r in rows if r["portrait"]==p],base,out,a.scale)
    a.pairs.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n")
    print(f"{len(PORTRAITS)} sheets, {len(rows)} exact source-resolution review pairs")
