"""Pack exact 1170x2532 Blender masters (and 390x844 Lanczos copies) for Mira.

Example:
 python encode_mira_phone_clear.py /tmp/living /tmp/kitchen public/backgrounds
"""
from io import BytesIO
from pathlib import Path
import argparse
from PIL import Image, ImageCms

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('living',type=Path)
p.add_argument('kitchen',type=Path)
p.add_argument('destination',type=Path)
p.add_argument('--mode',choices=('day','evening'))
args=p.parse_args()
args.destination.mkdir(parents=True,exist_ok=True)
srgb=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()

for theme in ([args.mode] if args.mode else ['day','evening']):
    for folder,source,target in (
      (args.living,'mira-'+theme+'@3x.png','mira-'+theme+'-v3'),
      (args.kitchen,'mira-kitchen-'+theme+'.png','mira-kitchen-'+theme)):
        master=Image.open(folder/source).convert('RGB')
        assert master.size==(1170,2532)
        for tag,pic in (('',master.resize((390,844),Image.Resampling.LANCZOS)),('@3x',master)):
            for q in range(90,49,-2):
                packet=BytesIO()
                pic.save(packet,format='WEBP',method=6,quality=q,icc_profile=srgb)
                if packet.tell()<=250_000:
                    path=args.destination/(target+tag+'.webp')
                    path.write_bytes(packet.getvalue())
                    print(path,pic.size,packet.tell(),q)
                    break
            else:
                raise RuntimeError(f'{target}{tag} exceeds 250,000 bytes')
