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
        for tag,dims in [('@3x',(1170,2532)),('',(390,844))]:
            version='' if cast=='marko' and variant=='day' else '-v3'
            target=args.destination/f'{cast}-{variant}{version}{tag}.webp'
            stem=f'{cast}-{preset}'
            if cast=='mira':
                source=folder/(stem+tag+'-finished.png')
            else:
                source=folder/(stem+('-finished' if variant=='evening' else '')+'.png')
            picture=Image.open(source).convert('RGB')
            if cast=='marko':
                assert picture.size==(1170,2532),picture.size
                if picture.size!=dims:
                    picture=picture.resize(dims,Image.Resampling.LANCZOS)
            assert picture.size==dims,picture.size
            for q in range(90,49,-3 if cast=='mira' else -2):
                packet=BytesIO()
                picture.save(packet,format='WEBP',method=6,quality=q,icc_profile=srgb if cast=='marko' else None)
                if packet.tell()<=250_000:
                    target.write_bytes(packet.getvalue())
                    print(target.name,dims,packet.tell(),q)
                    break
            else:
                raise RuntimeError(f'{target} exceeds 250,000 bytes')
