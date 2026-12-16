"""Bake the six hairstyle-specific, Blender-keyed hair contact takes.
blender -b -t 4 --python-exit-code 1 -P assets-src/talkinghead/idle/author_hair_touch.py -- INPUT_DIR OUTPUT_DIR [mira|marko]
INPUT_DIR contains the transport-prepared avatars and four alternative grooms.
"""
import json
import sys
from pathlib import Path
import bpy
from mathutils import Matrix
sys.path.insert(0,str(Path(__file__).parent))
from author_call_contact import CHANNELS,FPS,Rig,audit,fromq,pack_clip,qxy
from hair_touch_surface import ContactSurface

def bake(r,style,pose,capture,dest):
    data={name:[] for name in CHANNELS}
    duration=5.20
    count=round(duration*FPS)
    times=[duration*i/count for i in range(count+1)]
    checked=[];errors=[];previous=None;half=[]
    def measure(t):
        pairs,gap=r.tuck_surface.measure()
        face=audit(r,None,None,'tuck-hair')['faceHandPairs']
        return (t,pairs,face,1000*gap)
    for t in times:
        err,_,_=pose(r,t,style)
        errors.append(err)
        for name in CHANNELS:
            q=r.native_quat(name).normalized()
            if data[name] and q.dot(fromq(data[name][-1]))<0:q.negate()
            data[name].append(qxy(q))
        checked.append(measure(t))
        current={n:r.pb[n].matrix_basis.decompose() for n in CHANNELS}
        if previous is not None:
            for n,(p,q,s) in current.items():
                p0,q0,s0=previous[n]
                r.pb[n].matrix_basis=Matrix.LocRotScale(p0.lerp(p,.5),q0.slerp(q,.5),s0.lerp(s,.5))
            bpy.context.view_layer.update()
            half.append(measure(t-duration/(count*2)))
        previous=current
    data={n:qs for n,qs in data.items() if any(abs(fromq(k).dot(fromq(qs[0])))<.999998 for k in qs[1:])}
    filename=f'{r.tag}-idle-tuck-hair'+('' if style=='default' else '-'+style)+'.glb'
    out=dest/filename
    pack_clip(out,'tuck-hair',data,times)
    if out.stat().st_size>150_000:raise ValueError(f'{filename} exceeds budget')
    t0,h,f,m=min(checked,key=lambda x:abs(x[0]-capture))
    summary={'file':filename,'bytes':out.stat().st_size,'samples':len(checked),
             'interpolatedSamples':len(half),'nominalCaptureSeconds':capture,'nearestCaptureSeconds':round(t0,4),
             'captureHairGapMm':round(m,3),'minimumHairGapMm':round(min(x[3] for x in checked),3),
             'minimumHalfFrameGapMm':round(min(x[3] for x in half),3),
             'maxWristResidualMm':round(1000*max(errors),3),
             'collisionSamples':[list(map(lambda x:round(x,4),row)) for row in sorted(checked+half) if row[1] or row[2]]}
    print(r.tag,style,summary,flush=True)
    return summary

def run(root,dest,tag):
    if tag=='mira':
        from mira_tuck_fix import make_mira_tuck_pose as pose,MIRA_CAPTURE as captures
    else:
        from marko_tuck_fix import make_marko_tuck_pose as pose,MARKO_CAPTURE as captures
    r=Rig(str(root/f'{tag}.glb'),Path(__file__).with_name(f'{tag}-neutral-call.json'),tag)
    r.restore()
    base={n:b.matrix_basis.copy() for n,b in r.pb.items()}
    def reset():
        for n,b in r.pb.items():b.matrix_basis=base[n]
        bpy.context.view_layer.update()
    r.restore=reset
    result={}
    for style,capture in captures.items():
        r.restore()
        r.tuck_surface=ContactSurface(r,None if style=='default' else root/f'{style}.glb')
        result[style]=bake(r,style,pose,capture,dest)
    (dest/f'{tag}-hair-touch-fit.json').write_text(json.dumps(result,indent=2)+'\n')

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    root,dest=map(Path,args[:2])
    dest.mkdir(parents=True,exist_ok=True)
    for tag in args[2:] or ['mira','marko']:run(root,dest,tag)
