from pathlib import Path
from PIL import Image,ImageDraw
import hashlib,json,argparse
p=argparse.ArgumentParser(description='Compare shipped and candidate Mira room assets, without a portrait or UI.')
p.add_argument('old',type=Path)
p.add_argument('new',type=Path)
p.add_argument('review',type=Path)
args=p.parse_args()
old,new,review=args.old,args.new,args.review
review.mkdir(exist_ok=True,parents=True)
manifest={}
for theme in ('day','evening'):
 for room,stem in (('living','mira-'+theme+'-v3'),('kitchen','mira-kitchen-'+theme)):
  file=stem+'@3x.webp'
  imgs=[Image.open(p/file).convert('RGB') for p in (old,new)]
  sheet=Image.new('RGB',(800,880),(26,27,25));d=ImageDraw.Draw(sheet)
  for i,img in enumerate(imgs):
   x=7+i*400;sheet.paste(img.resize((390,844),Image.Resampling.LANCZOS),(x,30))
   d.text((x,8), ('BEFORE (shipped)' if i==0 else 'AFTER (native render)')+' | '+room+' '+theme,fill='white')
  sheet.save(review/f'background-{room}-{theme}-comparison.webp','WEBP',quality=90,method=6)
  # Center crop of same delivered pixel grid; not a same-feature comparison, since framing changed.
  crop_box=(585,650,1170,1235)
  detail=Image.new('RGB',(1170,617),(26,27,25));di=ImageDraw.Draw(detail)
  for i,img in enumerate(imgs):
   detail.paste(img.crop(crop_box),(i*585,32));di.text((i*585+10,8),['BEFORE','AFTER'][i],fill='white')
  detail.save(review/f'background-{room}-{theme}-detail.webp','WEBP',quality=94,method=6)
  def asset(p,tag):
   path=p/(stem+tag+'.webp');img=Image.open(path)
   return {'bytes':path.stat().st_size,'size':img.size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
  manifest[stem]={m:{tag or 'mobile':asset(p,tag) for tag in ('','@3x')} for m,p in [('before',old),('after',new)]}
(review/'background-assets-audit.json').write_text(json.dumps(manifest,indent=2)+'\n')
