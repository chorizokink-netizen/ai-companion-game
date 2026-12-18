"""Generate the original 1.5 s, non-photorealistic test clip shipped with this folder."""
from pathlib import Path
from fractions import Fraction
from math import cos, pi

import av
import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).with_name("stub-avatar.mp4")
FPS = 24


def draw_fixture(index):
    image = Image.new("RGB", (288, 384), "#202d42")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((24, 140, 265, 328), 90, fill="#293d56")
    draw.ellipse((26, 269, 261, 500), fill="#153d48")
    draw.ellipse((55, 74, 232, 252), fill="#292335")
    draw.rounded_rectangle((120, 241, 168, 300), 22, fill="#b77969")
    draw.ellipse((71, 105, 217, 276), fill=(207, 151, 129))
    draw.pieslice((69, 84, 220, 174), start=180, end=360, fill="#292335")
    draw.arc((84, 138, 126, 181), 235, 320, fill="#493749", width=4)
    draw.arc((162, 138, 203, 181), 220, 305, fill="#493749", width=4)
    blink = index in {14, 15}
    pupil = round(2 * cos(2 * pi * index / 36))
    for x in (110, 178):
        draw.ellipse((x - 11, 179 if blink else 174, x + 11, 182 if blink else 187), fill="#f3ddd3")
        if not blink:
            draw.ellipse((x + pupil - 4, 176, x + pupil + 5, 186), fill="#3c354c")
    draw.line((143, 185, 140, 209, 147, 209), fill="#985e56", width=2)
    draw.ellipse((118, 225, 170, 228), fill="#502b35")
    draw.rounded_rectangle((21, 22, 267, 352), 22, outline="#4b627b", width=2)
    return np.asarray(image)


def main():
    with av.open(str(OUT), "w") as video:
        stream = video.add_stream("libx264", rate=FPS, options={"preset": "veryfast", "crf": "23"})
        stream.width, stream.height, stream.pix_fmt = 288, 384, "yuv420p"
        for index in range(36):
            frame = av.VideoFrame.from_ndarray(draw_fixture(index), format="rgb24")
            frame.pts = index
            frame.time_base = Fraction(1, FPS)
            for packet in stream.encode(frame):
                video.mux(packet)
        for packet in stream.encode():
            video.mux(packet)


if __name__ == "__main__":
    main()
