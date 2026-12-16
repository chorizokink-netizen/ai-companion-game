"""Male mouth shapes on the fitted v19 neutral. Blender-only shape production."""
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils.kdtree import KDTree

W=Path(sys.argv[sys.argv.index('--')+1])
SEAM=Path(sys.argv[sys.argv.index('--')+2]) if len(sys.argv)>sys.argv.index('--')+2 else None
# The measured neutral mouth path can be supplied by the anatomical fitting pass.
# Entries are [absolute x, y] in glTF rest-space metres.
KNOTS=np.array([[0.,1.5591],[.009,1.5591],[.018,1.5584],[.024,1.5576],[.032,1.5576],[.041,1.5576]])
if SEAM:
    data=json.loads(SEAM.read_text())
    if isinstance(data,dict):
        xx=KNOTS[:,0]
        rings=[]
        for label in ('lowerVermilionWetMargin','upperVermilionWetMargin'):
            pts=sorted((abs(a['position'][0]),a['position'][1]) for a in data['oralAnchors'] if a['part']==label)
            uu,vv=np.array(pts).T
            rings.append(np.interp(xx,uu,vv))
        KNOTS[:,1]=np.mean(rings,axis=0)
    else:KNOTS=np.array(data)
SPEECH=('Mouth_Open','Mouth_Wide','Mouth_Round','Smile')
EMOTIONS=('Joy','Thought','Sadness','Surprise','ShySmile')
VEC=np.array([-1.,1.,1.])
def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1);return v*v*(3-2*v)
def ga(t,w):return np.exp(-((t/w)**2))
def unit(a):return a/np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1.e-10)
def read(d,k,n=3,typ='<f4'):
    return np.fromfile(d/(k+'.bin'),dtype=typ).reshape(-1,n)
def save(d,k,a):a.astype('<f4').tofile(d/(k+'.new'))
def knot(u):return np.interp(u,KNOTS[:,0],KNOTS[:,1])
def xyz(p):return np.stack((p[:,0],-p[:,2],p[:,1]),axis=1)

def fields(p,lower=None):
    x,y,z=p.T; u=np.abs(x);sgn=np.sign(x); hy=y-knot(u)
    cheek=(1-step(.039,.057,u))*step(.101,.129,z)
    core=(1-step(.031,.050,u))*step(.114,.141,z)
    skin=cheek*(1-step(.014,.035,np.abs(hy)))
    # Ignore tiny position asymmetries and classify inner lower row using its
    # existing jaw chain. This distinguishes upper/lower at coincident Ys.
    outer=core*(1-step(.0035,.012,np.abs(hy)))
    body=core*ga(hy,.0095)
    dx=np.tanh(x/.006)
    centered=1-step(.012,.036,u)
    corner=ga(u-.026,.0135)*ga(hy,.0115)*step(.108,.144,z)
    if lower is None:lower=1-step(-.006,.002,hy)
    return u,hy,dx,sgn,skin,outer,body,centered,corner,lower

def add(p,name,lower):
    x,y,z=p.T
    u,hy,dx,sgn,skin,outer,body,centered,corner,lower=fields(p,lower)
    d=np.zeros_like(p)
    # Both lips follow the same smooth corners, not a single pinned vertex.
    if name in ('Mouth_Open','Surprise'):
        edge=step(.020,.036,u)
        d[:,0]= -dx*.0023*outer*edge
        d[:,1]=((.0045*(1-lower)-.029*lower)*(1-edge)-.0077*edge)*skin
        d[:,2]=(-.0023-.0074*lower*(1-edge))*skin
        if name=='Surprise':
            d*=.48
            d[:,0]-=.0011*dx*outer
    if name=='Mouth_Wide':
        d[:,0]=.0046*dx*outer*(.42+.58*step(.010,.026,u))
        d[:,1]=-.20*hy*body+.00070*corner
        d[:,2]=-.00275*body
    if name=='Mouth_Round':
        d[:,0]=-.0052*dx*outer*(.54+.46*step(.010,.026,u))
        d[:,1]=(.00315*(1-lower)-.00475*lower)*centered*outer-.00125*corner
        d[:,2]=.0069*body*(.50+.50*centered)
    if name in ('Smile','Joy','ShySmile','Sadness'):
        scale={'Smile':.0092,'Joy':.0102,'ShySmile':.0045,'Sadness':-.0064}[name]
        d[:,1]=scale*corner+(.0010 if name in ('Smile','Joy') else -.00030 if name=='Sadness' else .0004)*body
        d[:,0]=dx*({'Smile':.0043,'Joy':.0048,'ShySmile':.00195,'Sadness':-.0012}[name])*corner
        d[:,2]=(-.00175 if name in ('Smile','Joy') else -.00055 if name=='Sadness' else -.0008)*body
        if name=='Joy':d[:,1]+=.00095*(1-lower*2)*centered*outer
    if name=='Thought':
        # Compress with respect to the same seam (not separate left and right).
        d[:,1]=-.19*hy*body
        d[:,0]=-.0019*dx*outer
        d[:,2]=.00105*body
    if name=='CustomLips':
        # Signed fuller/thinner: anchored slit and ends, roll the vermilion up
        # and outward, never use a global mouth-open or asymmetry weight.
        roll=ga(np.abs(hy)-.005,.0046)*step(.0007,.0025,np.abs(hy))
        lip=(1-step(.019,.032,u))*step(.125,.151,z)*roll
        d[:,1]=.0043*np.tanh(hy/.003)*lip
        d[:,2]=.0047*lip
        d[:,0]=.00135*dx*outer
    return d

def cook(p,old,key,old_open=None):
    # Distinguish the inside of the lower lip without using the UV or x sign.
    lower=step(.004,.015,-old_open[:,1]) if old_open is not None else None
    _,hy,_,_,skin,outer,body,_,_,_=fields(p,lower)
    d=add(p,key,lower)
    if key=='CustomLips':
        return d
    if key=='Mouth_Open':
        # The old jaw hinge and lower chin belong to the still-working
        # auditioned rig. Replace the immediate lip edge but keep them.
        scope=skin*(1-step(.009,.027,np.abs(hy)))
    else:
        scope=skin*(1-step(.014,.032,np.abs(hy)))
    return old*(1-scope[:,None])+d*scope[:,None]

def mapto(source,dest,mask=None):
    src=np.flatnonzero(mask) if mask is not None else range(len(source))
    kd=KDTree(len(src))
    for i in src:kd.insert(source[i],int(i))
    kd.balance()
    mapping=np.full(len(dest),-1,dtype=np.int32)
    for j,c in enumerate(dest):
        _,i,r=kd.find(c)
        if i is not None and r<.000011:mapping[j]=i
    return mapping

def colocation(p,ds):
    # Exact same face sculpt on all five fitted skin cuts, across UV seams.
    _,back=np.unique(np.rint(p*1.e5).astype(np.int32),axis=0,return_inverse=True)
    s=np.zeros((np.max(back)+1,3));tot=np.bincount(back)
    np.add.at(s,back,ds)
    return (s/tot[:,None])[back]

def weld(p):
    _,back=np.unique(np.rint(p*1.e5).astype(np.int32),axis=0,return_inverse=True)
    return back

def norms(p,tri,back):
    t=p[tri]
    ff=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0])
    rows=np.zeros((np.max(back)+1,3),dtype=np.float64)
    for j in range(3):np.add.at(rows,back[tri[:,j]],ff)
    return unit(rows)[back]

def adjusted_normals(n,p,old_d,new_d,start,tri):
    back=weld(p)
    d=norms(p+new_d,tri,back)-norms(p+old_d,tri,back)
    active=np.linalg.norm(d,axis=1)>1.e-7
    out=start.copy()
    out[active]=unit(n[active]+start[active]+d[active])-n[active]
    return out,active

def to_blender_obj(name,p,tri):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(xyz(p).tolist(),[],tri.tolist());mesh.update()
    obj=bpy.data.objects.new(name,mesh);bpy.context.scene.collection.objects.link(obj)
    obj.shape_key_add(name='Basis',from_mix=False)
    return obj

def set_blender_key(ob,p,d,scope,name):
    key=ob.shape_key_add(name=name,from_mix=False)
    key.data.foreach_set('co',xyz(p+d).ravel())
    val=np.zeros_like(p);key.data.foreach_get('co',val.ravel())
    authored=np.stack((val[:,0],val[:,2],-val[:,1]),axis=1)-p
    authored[~scope]=d[~scope] # no cancellation/rounding of unrelated coordinates.
    return authored

def protect(p,tri,old,proposal,values,reference=None):
    if reference is None:reference=old
    moving=np.linalg.norm(proposal-old,axis=1)>2.e-5
    tri=tri[np.any(moving[tri],axis=1)]
    if not len(tri):return proposal
    _,back=np.unique(np.rint(p*1.e5).astype(np.int32),axis=0,return_inverse=True)
    out=proposal.copy()
    def oriented(d,q):
        r=(p+q*d)[tri]
        return np.cross(r[:,1]-r[:,0],r[:,2]-r[:,0])
    base=oriented(old,0.)
    lengths=np.linalg.norm(base,axis=1)
    def score(pose):
        return np.sum(base*pose,axis=1)/(lengths*np.linalg.norm(pose,axis=1)+1.e-14)
    before=[score(oriented(reference,q)) for q in values]
    for _ in range(13):
        affected=np.zeros(len(tri),dtype=bool)
        for q,b in zip(values,before):
            current=score(oriented(out,q))
            affected|=(lengths>8.e-8)&(current<.08)&(current<b-.052)
        if not affected.any():break
        welds=np.unique(back[tri[affected].ravel()])
        mask=np.isin(back,welds)
        out[mask]=reference[mask]+.55*(out[mask]-reference[mask])
    return out


def check_tri(tri,p,before,after,scope,val):
    t=tri[np.any(scope[tri],axis=1)]
    def normal(d):
        r=(p+val*d)[t];return np.cross(r[:,1]-r[:,0],r[:,2]-r[:,0])
    n1,n2,n3=normal(before*0),normal(before),normal(after)
    l1=np.linalg.norm(n1,axis=1);l2=np.linalg.norm(n2,axis=1);l3=np.linalg.norm(n3,axis=1)
    valid=(l1>8e-8)&(l2>5e-8)
    d1=(np.sum(n1*n2,axis=1)/(l1*l2+1e-14))
    d2=(np.sum(n1*n3,axis=1)/(l1*l3+1e-14))
    return {'samples':int(len(t)),'oldDegenerate':int(np.sum((d1<-.15)&valid)),
            'newDegenerate':int(np.sum((d2<-.15)&valid))}

def fix():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    meta=json.loads((W/'manifest.json').read_text())
    BASE={}
    # Read full skin and overlay once. Sparse carriers never extend themselves
    # to new vertices, and transport takes place only where they fit exactly.
    for man in meta[0]['meshes']:
        d=W/meta[0]['key']/man['id'];name=man['name']
        p=read(d,'POSITION')
        n=read(d,'NORMAL')
        tri=read(d,'INDEX',typ='<u4')
        locks={}
        for i,k in enumerate(man['targets']):
            locks[k]=read(d,str(i)+'-POSITION')
        BASE['Beard' if 'Beard' in name else 'Body']=(p,n,tri,locks)
    # Author the male ambient mouth at rest on Blender's actual Smile
    # shape-key control. The original times/mouth and blink samples are
    # not reencoded, except transport of this one scalar channel.
    original_times=np.fromfile(W/'idle-times.bin',dtype='<f4')
    idle_key=None
    audit={}
    for group in meta:
        for mesh in group['meshes']:
            d=W/group['key']/mesh['id'];name=mesh['name'];audit[name]={}
            p=read(d,'POSITION');n=read(d,'NORMAL');tri=read(d,'INDEX',typ='<u4') if (d/'INDEX.bin').exists() else np.empty((0,3),dtype=np.int32)
            if name.startswith('Face'):
                b,n0,tri0,locks=BASE['Beard' if 'Beard' in name else 'Body']
                mapping=mapto(b,p,(b[:,1]>1.45)&(b[:,1]<1.72))
                old_open=np.zeros_like(p)
                found=mapping>=0
                rmap=mapto(p,b)
                rev=rmap>=0
                old_open[found]=locks['Mouth_Open'][mapping[found]]
            else:
                old_open=read(d,str(mesh['targets'].index('Mouth_Open'))+'-POSITION')
            include=EMOTIONS if 'Expressions' in name else ('CustomLips',) if 'Customization' in name else SPEECH
            if not any(k in include for k in mesh['targets']):continue
            ob=to_blender_obj(name,p,tri)
            for i,key in enumerate(mesh['targets']):
                if key not in include:continue
                old=read(d,str(i)+'-POSITION')
                desired=cook(p,old,key,old_open)
                if name.startswith('Face'):
                    whole=np.zeros_like(b);target=np.zeros_like(b)
                    whole[rev]=old[rmap[rev]]
                    target[rev]=desired[rmap[rev]]
                    vals=(-1.,1.) if key=='CustomLips' else (.95,)
                    target=protect(b,tri0,whole,target,vals,np.zeros_like(b) if key=='CustomLips' else None)
                    desired[found]=target[mapping[found]]
                else:
                    vals=(.5,.65,1.) if key=='Mouth_Open' else (.5,1.)
                    desired=protect(p,tri,old,desired,vals)
                altered=np.linalg.norm(desired-old,axis=1)>4e-5
                desired[~altered]=old[~altered]
                desired[altered]=np.round(desired[altered]*32768.)/32768.
                if not altered.any():continue
                state={'deltaVertices':int(altered.sum()),'peakChangeMm':round(float(np.max(np.linalg.norm(desired-old,axis=1))*1000),4)}
                # Avoid local overturned triangles when fields encounter the
                # tiny wet-line quads, keeping the old rig's hinge intact.
                if name.startswith('Face'):
                    whole=np.zeros_like(b);target=np.zeros_like(b)
                    whole[rev]=old[rmap[rev]]
                    target[rev]=desired[rmap[rev]]
                    scope0=np.linalg.norm(whole-target,axis=1)>2.0e-5
                    val=.95 if key in EMOTIONS else 1.
                    check=check_tri(tri0,b,whole,target,scope0,val)
                    if key=='CustomLips':state['minus']=check_tri(tri0,b,whole,target,scope0,-1.)
                else:
                    check=check_tri(tri,p,old,desired,altered,.65 if key=='Mouth_Open' else 1.)
                state.update(check)
                authored=set_blender_key(ob,p,desired,altered,key)
                if name=='Male_Body' and key=='Smile':idle_key=ob.data.shape_keys.key_blocks[key]
                save(d,str(i)+'-POSITION',authored)
                old_norm=d/(str(i)+'-NORMAL.bin')
                if old_norm.exists():
                    d0=read(d,str(i)+'-NORMAL')
                    if name.startswith('Face'):
                        zeros=np.zeros_like(b)
                        dd,_=adjusted_normals(n0,b,whole,target,zeros,tri0)
                        diff=np.zeros_like(p)
                        diff[found]=dd[mapping[found]]
                        x=d0.copy(); active=np.linalg.norm(diff,axis=1)>1e-7
                        x[active]=unit(n[active]+d0[active]+diff[active])-n[active]
                        # normalized int8 carrier has a 1/127 capture scale.
                        x[active]=np.round(x[active]*127.)/127.
                    else:
                        x,active=adjusted_normals(n,p,old,authored,d0,tri)
                        x[active]=np.round(x[active]*256.)/256.
                    save(d,str(i)+'-NORMAL',x)
                audit[name][key]=state
    if idle_key is None:raise RuntimeError('Male Smile shape was not built')
    for seconds in (original_times[0],original_times[-1]):
        idle_key.value=0.
        idle_key.keyframe_insert(data_path='value',frame=round(float(seconds)*30.)+1)
    neutral=[]
    for seconds in original_times:
        bpy.context.scene.frame_set(round(float(seconds)*30.)+1)
        neutral.append(idle_key.value)
    bpy.context.scene.frame_set(1)
    np.array(neutral,dtype='<f4').tofile(W/'idle-smile.new')
    (W/'mouth-audit.json').write_text(json.dumps(audit,indent=2)+'\n')
    bpy.ops.wm.save_as_mainfile(filepath=str(W/'male-mouth-keys-v19.blend'),compress=True)

if __name__=='__main__':fix()
