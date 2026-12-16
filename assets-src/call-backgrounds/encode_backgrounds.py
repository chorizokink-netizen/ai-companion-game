"""Pack only the native Blender Cycles pixels for game delivery."""
import argparse
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageCms

p=argparse.ArgumentParser()
p.add_argument('mira_render_dir',type=Path)
p.add_argument('marko_render_dir',type=Path)
p.add_argument('destination',type=Path)
args=p.parse_args()
args.destination.mkdir(parents=True,exist_ok=True)
srgb=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()

for cast,folder in [('mira',args.mira_render_dir),('marko',args.marko_render_dir)]:
    for variant in ('day','evening'):
        preset='dusk' if cast=='marko' and variant=='evening' else variant
        source=Image.open(folder/f'{cast}-{preset}.png').convert('RGB')
        assert source.size==(1170,2532),(cast,preset,source.size)
        for tag,dims in [('@3x',(1170,2532)),('',(390,844))]:
            target=args.destination/f'{cast}-{variant}{tag}.webp'
            picture=source if source.size==dims else source.resize(dims,Image.Resampling.LANCZOS)
            for q in range(90,49,-3 if cast=='mira' else -2):
                packet=BytesIO()
                picture.save(packet,format='WEBP',method=6,quality=q,icc_profile=srgb if cast=='marko' else None)
                if packet.tell()<=250_000:
                    target.write_bytes(packet.getvalue())
                    print(target.name,dims,packet.tell(),q)
                    break
            else:
                raise RuntimeError(f'{target} exceeds 250,000 bytes')
