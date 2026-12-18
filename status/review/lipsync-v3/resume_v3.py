"""Resume the pinned MuseTalk speech-only run without touching its original outputs."""
import argparse
import ast
import copy
import hashlib
import json
import os
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
import sys
import time

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def read(path):
    return json.loads(path.read_bytes())

def atomic(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp=path.with_suffix(path.suffix+'.tmp')
    tmp.write_bytes((json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode())
    tmp.replace(path)

def receipts(root, path):
    if (root/'render.json').exists():
        data=read(root/'render.json')
        return {(r['portraitId'],r['id']):r for r in data}
    if not path.exists():
        return {}
    raw=path.read_bytes()
    enc='utf-16' if raw[:2] in (b'\xff\xfe',b'\xfe\xff') else 'utf-8-sig'
    out={}
    for line in raw.decode(enc,errors='replace').splitlines():
        bits=line.split(' ',2)
        if len(bits)!=3 or not bits[2].startswith('{'):
            continue
        try:
            val=ast.literal_eval(bits[2])
        except (ValueError,SyntaxError):
            continue
        if isinstance(val,dict) and {'frames','sha256','audioExact','leadMs','crop','bboxShift','mask','localDetail'}.issubset(val):
            out[bits[0],bits[1]]=val
    return out

def reusable(file, source, row, profile, proof, hd):
    if not proof or proof.get('audioExact') is not True or not file.is_file():
        return False
    expected={'leadMs':profile['lead'],'bboxShift':profile.get('bbox_shift',0.0),
              'crop':profile.get('crop',1.0),'mask':profile.get('mask','tight'),
              'localDetail':profile.get('local_detail',0.0),'profile':profile.get('profile','tight')}
    if any(proof.get(k)!=v for k,v in expected.items()) or proof.get('inputSha256',row['sha256'])!=row['sha256']:
        return False
    if proof.get('bytes')!=file.stat().st_size or proof.get('sha256')!=sha(file):
        return False
    try:
        if hd.packets(file)!=hd.packets(source):
            return False
        with hd.av.open(str(file)) as dst,hd.av.open(str(source)) as src:
            v=dst.streams.video[0]
            if (v.codec_context.width,v.codec_context.height,v.average_rate)!=(720,1280,25):
                return False
            n=0
            for i,frame in enumerate(dst.decode(video=0)):
                if frame.pts is None or Fraction(frame.pts)*frame.time_base!=Fraction(i,25):
                    return False
                n+=1
            return n>0 and n==proof.get('frames')==sum(1 for _ in src.decode(video=0))
    except (OSError,ValueError,TypeError,IndexError):
        return False

def link_verified(src, dst, digest):
    if dst.exists():
        if sha(dst)!=digest:
            raise ValueError(f'Cannot overwrite mismatched assembled file {dst}')
        return
    dst.parent.mkdir(parents=True,exist_ok=True)
    tmp=dst.with_suffix('.copying')
    if tmp.exists():
        tmp.unlink()
    try:
        os.link(src,tmp)
    except OSError:
        shutil.copyfile(src,tmp)
    if sha(tmp)!=digest:
        tmp.unlink()
        raise ValueError(f'Hash mismatch after assembly {dst}')
    tmp.replace(dst)

def process(a):
    w=a.work.resolve()
    repo=a.repo.resolve()
    private=a.out.resolve()
    old=(w/'speech-v3-full').resolve()
    if old==private or old in private.parents or repo==private or repo in private.parents:
        raise ValueError('Output must be outside the old render and the repository')
    sys.path[:0]=[str(w),str(repo/'tools')]
    from corpus import select
    import render_neural_pack_hd as hd
    profile0=read(w/'six-v3-config.json')
    if len(profile0)!=1 or profile0[0].get('label') is not None:
        raise ValueError('Expected exactly one frozen finalist')
    profile={'crop':1.0,'bbox_shift':0.0,'mask':'tight','local_detail':0.0,**profile0[0],'profile':'tight'}
    if profile['lead']!=120:
        raise ValueError('Unexpected conditioning offset')
    if read(w/'report-v3/examples-selection.json').get('candidate')!='lead-p120':
        raise ValueError('Unexpected candidate')
    existing=receipts(old,w/'v3-full.log')
    rows=select(repo,True)
    base=repo/'public/neural-packs/v4'
    old_ok=[]
    new_ok=[]
    remaining=[]
    for row in rows:
        k=row['portraitId'],row['id']
        rel=Path(row['portraitId']) / row['file']
        orig=base/rel
        new=private/'new'/rel
        record=new.with_suffix('.json')
        proof=existing.get(k)
        if reusable(old/rel,orig,row,profile,proof,hd):
            old_ok.append((row,rel,old/rel,proof))
        elif record.exists() and reusable(new,orig,row,profile,read(record),hd):
            new_ok.append((row,rel,new,read(record)))
        else:
            remaining.append((row,rel))
    atomic(private/'inventory.json',{'expected':318,'priorVerified':len(old_ok),'resumedVerified':len(new_ok),
                                    'pending':[f"{x['portraitId']}/{x['id']}" for x,_ in remaining],
                                    'prior':[str(rel.as_posix()) for _,rel,_,_ in old_ok]})
    print('INVENTORY',len(old_ok),len(new_ok),len(remaining),flush=True)
    if a.inventory_only:
        return
    if remaining:
        import musetalk_tune as mt
        driver=copy.copy(a)
        driver.repo=repo
        for k,v in profile.items():
            if k!='label':
                setattr(driver,k,v)
        env=mt.init(driver)
        for row,rel in remaining:
            target=private/'new'/rel
            target.parent.mkdir(parents=True,exist_ok=True)
            tmp=target.with_name(target.stem+'.partial.mp4')
            if tmp.exists():
                tmp.unlink()
            result=mt.render(base/rel,tmp,driver,env)
            result.update(inputSha256=row['sha256'],leadMs=profile['lead'],
                          bboxShift=profile.get('bbox_shift',0.0),crop=profile.get('crop',1.0),
                          mask=profile.get('mask','tight'),localDetail=profile.get('local_detail',0.0))
            if not reusable(tmp,base/rel,row,profile,result,hd):
                raise ValueError(f'Failed render verification: {rel}')
            tmp.replace(target)
            atomic(target.with_suffix('.json'),result)
            new_ok.append((row,rel,target,result))
            print('RESUMED',len(new_ok),len(remaining),rel,flush=True)
    joined=private/'verified-input'
    proof=[]
    for row,rel,file,q in old_ok+new_ok:
        link_verified(file,joined/rel,q['sha256'])
        proof.append({**q,'portraitId':row['portraitId'],'id':row['id'],'inputSha256':row['sha256']})
    if len(proof)!=318 or len({(q['portraitId'],q['id']) for q in proof})!=318:
        raise ValueError('Incomplete or duplicate assembled coverage')
    atomic(joined/'render.json',proof)
    packed=private/'packed'
    args=[sys.executable,'-u']
    subprocess.run(args+[str(w/'pack_v3.py'),'--repo',str(repo),'--input',str(joined),'--out',str(packed),'--workers','4'],check=True)
    subprocess.run(args+[str(w/'evaluate_v3.py'),'--repo',str(repo),'--landmarker',str(a.landmarker),'--workers','4',
                        '--all','--out',str(private/'full-scores.json'),'--candidate',f'v3-packed={packed}'],check=True)
    packs=read(packed/'packing.json')
    results=read(private/'full-scores.json')['summary']
    if sum(p['speechClips'] for p in packs)!=318 or len(packs)!=6 or any(p['bytes']>12_000_000 for p in packs):
        raise ValueError('Incomplete or oversized packaging')
    if results['v3-packed']['evaluated']!=318 or results['v3-packed']['events']!=results['current']['events']:
        raise ValueError('Incomplete paired audit')
    atomic(private/'result.json',{'earlierVerified':len(old_ok),'separatelyRendered':len(new_ok),'packs':packs,'audit':results})
    print('RESUME_VERIFIED',private/'result.json',flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('work','repo','musetalk','weights','deps','landmarker','out'):
        p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--batch',type=int,default=6)
    p.add_argument('--inventory-only',action='store_true')
    a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    lock=a.out/'running.lock'
    try:
        f=lock.open('x')
    except FileExistsError:
        raise SystemExit('Existing lock: verify process exit before clearing it')
    try:
        with f:
            f.write(f'{os.getpid()} {time.time()}\n')
        process(a)
    finally:
        lock.unlink(missing_ok=True)

if __name__=='__main__':
    main()
