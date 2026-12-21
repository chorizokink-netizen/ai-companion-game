#!/usr/bin/env python3
"""Check all chat media dimensions/counts and provide a per-character index."""
import hashlib,json
from pathlib import Path
from PIL import Image,ImageOps
BASE=Path(__file__).resolve().parent
IDS=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3']
def photos(folder,id,count):
    d=BASE/folder/id
    paths=sorted(x for x in d.iterdir() if x.suffix.lower() in ('.jpg','.jpeg','.png','.webp'))
    assert len(paths)==count,(folder,id,[p.name for p in paths])
    out=[]
    for p in paths:
        with Image.open(p) as im:
            assert ImageOps.exif_transpose(im).size==(1152,1536),(p,im.size)
            im.verify()
        out.append({'file':str(p.relative_to(BASE)), 'sha256':hashlib.sha256(p.read_bytes()).hexdigest()})
    return out
def main():
    idx={}
    for id in IDS:
        stages=photos('selfies',id,6)
        web=photos('web-photos',id,4)
        assert sorted(Path(x['file']).stem for x in web)==['city','coffee','food','landscape'],web
        for f in (f'sheets/{id}-selfies.webp',f'sheets/{id}-idle.webp'):
            assert (BASE/f).is_file(),f
        idx[id]={'selfies':stages,'web_photos':web,'selfie_sheet':f'sheets/{id}-selfies.webp','idle_sheet':f'sheets/{id}-idle.webp','idle_loop':f'loops/{id}-idle.mp4'}
    digest=[p['sha256'] for x in idx.values() for k in ('selfies','web_photos') for p in x[k]]
    assert len(set(digest))==len(digest)==60
    docs=[str(p.relative_to(BASE)) for p in sorted((BASE/'provenance').glob('*')) if p.is_file()]
    assert len(docs)>=4,docs
    out={'sizes':[1152,1536],'selfies':36,'web_photos':24,'provenance':docs,'portraits':idx}
    (BASE/'chat-photos.json').write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n')
    print('36 selfies + 24 redistributable stock references, 60 distinct decodable 1152×1536 files')
if __name__=='__main__':main()
