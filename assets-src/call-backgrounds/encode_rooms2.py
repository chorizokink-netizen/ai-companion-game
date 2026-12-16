"""Pack Blender's room PNG masters as budgeted sRGB WebP pairs.

Usage: python encode_rooms2.py PNG_DIRECTORY public/backgrounds
       python encode_rooms2.py PNG_DIRECTORY public/backgrounds marko-loggia
"""
import argparse
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageCms

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('source',type=Path)
p.add_argument('destination',type=Path)
p.add_argument('rooms',nargs='*',metavar='ROOM',
               help='mira-kitchen and/or marko-loggia (defaults to both)')
p.add_argument('--mode',choices=('day','evening'),help='pack just one preset')
args=p.parse_args()
args.destination.mkdir(parents=True,exist_ok=True)
srgb=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()

for room in args.rooms or ('mira-kitchen','marko-loggia'):
    if room not in ('mira-kitchen','marko-loggia'):
        p.error(f'unknown room: {room}')
    for mode in ([args.mode] if args.mode else ['day','evening']):
        key=f'{room}-{mode}'
        with Image.open(args.source/f'{key}.png') as source:
            if source.size!=(1170,2532):
                raise ValueError(f'{key}: expected 1170×2532 Blender master, got {source.size}')
            master=source.convert('RGB')
        for tag,picture in (
            ('',master.resize((390,844),Image.Resampling.LANCZOS)),
            ('@3x',master),
        ):
            target=args.destination/f'{key}{tag}.webp'
            for q in range(90,49,-2):
                stream=BytesIO()
                picture.save(stream,'WEBP',method=6,quality=q,icc_profile=srgb)
                if stream.tell()<=250_000:
                    target.write_bytes(stream.getvalue())
                    print(target.name,picture.size,stream.tell(),q)
                    break
            else:
                raise RuntimeError(f'{target} exceeds 250,000 bytes')
