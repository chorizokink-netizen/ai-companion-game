"""Re-encode only spoken files, preserving state bytes and every AAC packet."""
import argparse, concurrent.futures, inspect, json, shutil, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from corpus import load,sha
from evaluate import write

def local_encode(hd, bitrate):
    source=inspect.getsource(hd.encode)
    source=source.replace('target,maxrate,buf = 650_000,810_000,360_000',
                          f'target,maxrate,buf = {bitrate},{int(bitrate*1.10)},{int(bitrate*.60)}')
    if f'target,maxrate,buf = {bitrate},' not in source:
        raise ValueError('Encode recipe no longer matches')
    ns=dict(hd.__dict__)
    ns['codec_options']=lambda mode: ('libx264',{'preset':'medium','profile':'high','level':'3.1',
                                                'threads':'2','aq-mode':'3','aq-strength':'.9'})
    exec(compile(source,'<pack-v3-encoding>','exec'),ns)
    return ns['encode']

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('repo','input','out'): p.add_argument('--'+k,type=Path,required=True)
    p.add_argument('--portrait',action='append')
    p.add_argument('--workers',type=int,default=3)
    p.add_argument('--limit',type=int)
    p.add_argument('--target',type=int,default=12_000_000)
    p.add_argument('--probe',action='store_true')
    a=p.parse_args()
    if a.target!=12_000_000:
        raise ValueError('Expected strict pack budget')
    sys.path.insert(0,str(a.repo/'tools'))
    import render_neural_pack_hd as hd
    from fractions import Fraction
    base=a.repo/'public/neural-packs/v4'
    work=[]
    for src_m in sorted(base.glob('*/manifest.json')):
        person=src_m.parent.name
        if a.portrait and person not in a.portrait: continue
        d=load(src_m)
        chosen=d['phrases'][:a.limit] if a.limit else d['phrases']
        audio_n=sum(sum(len(t[0]) for t in hd.packets(src_m.parent/r['file'])[0]) for r in d['phrases'])
        fixed=sum(e['bytes'] for e in d['assets'].values())+src_m.stat().st_size
        duration=sum(r['durationMs'] for r in d['phrases'])/1000.
        # Reserve time/clip-index overhead, plus a conservative encoder allowance.
        bps=int((a.target-fixed-audio_n-420000)*8/duration*.95/1000)*1000
        print(person, 'target_video_bps',bps, 'timed_speech_s',duration, 'audio_bytes',audio_n,flush=True)
        if bps<200000:
            raise ValueError('Would need overly aggressive compression')
        work.append((person,src_m,d,chosen,audio_n,fixed,bps))
    def process(portrait,row,bps):
        src=base/portrait/row['file']
        vid=a.input/portrait/row['file']
        out=a.out/portrait/row['file']
        out.parent.mkdir(parents=True,exist_ok=True)
        if hd.packets(vid)!=hd.packets(src):
            raise ValueError(f'Input AAC differs: {portrait}/{row["id"]}')
        def frames():
            with hd.av.open(str(vid)) as inp:
                for i,v in enumerate(inp.decode(video=0)):
                    assert Fraction(v.pts)*v.time_base == Fraction(i,25)
                    yield v.to_ndarray(format='rgb24')
        size,digest=local_encode(hd,bps)(out,src,None,frames(),True,'nvenc-tight')
        with hd.av.open(str(out)) as v,hd.av.open(str(src)) as old:
            assert sum(1 for _ in v.decode(video=0))==sum(1 for _ in old.decode(video=0))
        return {**row,'bytes':size,'sha256':digest}
    reports=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as pool:
        for person,src_m,d,chosen,an,fixed,bps in work:
            for i in range(4):
                pending=[pool.submit(process,person,r,bps) for r in chosen]
                d1={**d,'phrases':[x.result() for x in pending]}
                full=a.out/person/'manifest.json'
                write(full,d1)
                sz=full.stat().st_size+sum(e['bytes'] for e in list(d1['assets'].values())+d1['phrases'])
                if a.probe or sz<=a.target: break
                bps=int(bps*.88)
            if not (a.probe or (len(chosen)==len(d['phrases']) and sz<=a.target)):
                raise ValueError(f'{person}: budget {sz} or coverage not met')
            if not a.probe:
                for r in d['assets'].values():
                    dest=a.out/person/r['file']
                    if not dest.exists(): shutil.copyfile(src_m.parent/r['file'],dest)
                    assert dest.stat().st_size==r['bytes'] and sha(dest)==r['sha256']
            q=dict(portrait=person,bytes=sz,speechClips=len(chosen),targetVideoBps=bps,exactAac=True,probe=a.probe)
            reports.append(q)
            print(json.dumps(q),flush=True)
    write(a.out/'packing.json',reports)
if __name__=='__main__': main()
