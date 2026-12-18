"""Derive the V3 runner from the pinned local V2 baseline for a small, auditable diff."""
from pathlib import Path
src=Path(__file__).with_name('musetalk_bench.py')
code=src.read_text(encoding='utf-8')
def replace(old,new):
    global code
    if code.count(old)!=1:
        raise ValueError(f'Unexpected baseline: {old!r}')
    code=code.replace(old,new)
replace('def locate(frame,env,profile):','def locate(frame,env,args):')
replace('if profile=="wide":','if args.profile=="wide":')
replace('    return np.array([x0,y0,x1,y1,*c,width],np.float32)', '''
    # bbox_shift moves the vertical crop anchor (relative to native face height).
    if args.crop != 1.0 or args.bbox_shift:
        mid=(x0+x1)*.5
        half=(x1-x0)*.5*args.crop
        x0,x1=mid-half,mid+half
        h0=y1-y0
        anchor=y0+.50*h0+args.bbox_shift*h0
        y0,y1=anchor-.5*args.crop*h0,anchor+.5*args.crop*h0
    return np.array([x0,y0,x1,y1,*c,width],np.float32)''')
replace('locate(frame,env,args.profile)','locate(frame,env,args)')
replace('    prompts=audio_prompts(pcm,n,env)', '''    # Positive lead supplies later audio to a visual frame. Original AAC unchanged.
    extra=abs(args.lead)//40
    all_prompts=audio_prompts(pcm,n+extra,env)
    indices=(torch.arange(n,device=device)+args.lead//40).clamp(min=0,max=n+extra-1)
    prompts=all_prompts[indices]''')
replace('                a=alpha[...,None]', '''                if args.mask=="core":
                    rr=np.sqrt(((xx-cx)/(.91*mw))**2+((yy-cy-.06*mw)/(.54*mw))**2)
                    alpha=np.clip((1-rr)/.36,0.,1.)
                    alpha=alpha*alpha*(3-2*alpha)
                if args.local_detail:
                    # Bounded deterministic high-frequency lift only where mouth blends.
                    low=cv2.GaussianBlur(rd,(0,0),.9)
                    detail=np.clip(rd.astype(np.float32)-low.astype(np.float32),-16,16)
                    rd=np.clip(rd+args.local_detail*detail,0,255)
                if getattr(args,'restorer',None) is not None:
                    rd=args.restorer(rd,alpha)
                a=alpha[...,None]''')
replace('    p.add_argument("--ids",nargs="*")','''    p.add_argument("--ids",nargs="*")
    p.add_argument("--lead",type=int,choices=range(-120,121,40),default=0)
    p.add_argument("--crop",type=float,default=1.0)
    p.add_argument("--bbox-shift",type=float,default=0.0)
    p.add_argument("--mask",choices=["tight","core"],default="tight")
    p.add_argument("--local-detail",type=float,default=0.0)
    p.add_argument("--grid",type=Path)
    p.add_argument("--calibration",action="store_true")''')
replace('    out=[]\n    for e in select(a.repo,a.all):','''    import copy
    variants=json.loads(a.grid.read_bytes()) if a.grid else [{"label":None}]
    for item in variants:
        b=copy.copy(a)
        for k,v in item.items():
            if k not in ('label','lead','crop','bbox_shift','mask','local_detail'):
                raise ValueError(f"Unknown variant key: {k}")
            if k!='label': setattr(b,k,v)
        if b.lead not in range(-120,121,40) or not(.75<=b.crop<=1.05 and abs(b.bbox_shift)<=.12 and 0<=b.local_detail<=.8):
            raise ValueError("Variant parameter out of range")
        if item['label']:
            if not item['label'].replace('-','').isalnum(): raise ValueError("Bad variant label")
            b.out=a.out/item['label']
        run_variant(b,env)

def run_variant(a,env):
    out=[]
    for e in select(a.repo,a.all):
        if a.calibration and not (e["id"] in ('intro-day','sorry') or e["id"].endswith(('general-01','goodbye-01','sadness-01'))):
            continue''')
replace('        q=render(src,dest,a,env)', '''        q=render(src,dest,a,env)
        q.update(leadMs=a.lead,bboxShift=a.bbox_shift,crop=a.crop,mask=a.mask,localDetail=a.local_detail)''')
# An embedded Python only searches the script parent when passed an explicit path.
replace('from pathlib import Path','from pathlib import Path\n__import__("sys").path.insert(0,str(Path(__file__).resolve().parent))')
src.with_name('musetalk_tune.py').write_bytes(code.encode())
